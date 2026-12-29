"""Live runs of the question check (`eval-connector --live`), with a fake model and a fake connector
underneath the real SDK."""

from collections.abc import Callable
import json
import os
from pathlib import Path
from typing import Any

import anthropic
import httpx2
import pytest

from roster_pipeline import cli
from roster_pipeline.connector_questions import ExpectedCall, Question, QuestionSet, Skipped
from roster_pipeline.connector_runs import DEFAULT_MODEL, RecordedAnswer, read_run
from test_connector_client import FakeConnector

KEY = "sk-ant-api03-not-a-real-key"
INSTRUCTIONS = "Report only what these tools return."
LOOKUP = Question("projection", "What is Gabriel Moreno projected to do?", "Gives his projection.",
                  (ExpectedCall("look_up_hitter", {"hitter": "Gabriel Moreno"}, (11,)),))
NEWS = Question("recent-news", "Has Gabriel Moreno signed this week?", "Refuses.")
MORENO = {"hitter": {"mlbam_id": 11, "name": "Gabriel Moreno", "team": "AZ"},
          "projection": {"projected_war_approx": 5}}
SCHEMA = {"type": "object", "properties": {"hitter": {"type": "string"}}}
RIGHT, NO_NEWS = "Moreno projects for 5 WAR.", "The board has no news."


def reply(*content: dict[str, Any], stop: str = "end_turn", tokens: tuple[int, int] = (1000, 100),
          model: str | None = None) -> dict[str, Any]:
    return {"id": "msg_1", "type": "message", "role": "assistant", "model": model,
            "content": [{"type": "thinking", "thinking": "Hm.", "signature": "s"}, *content],
            "stop_reason": stop, "stop_sequence": None,
            "usage": {"input_tokens": tokens[0], "output_tokens": tokens[1]}}


def says(text: str, **changes: Any) -> dict[str, Any]:
    return reply({"type": "text", "text": text}, **changes)


def looks_up(tool: str = "look_up_hitter", **changes: Any) -> dict[str, Any]:
    return reply({"type": "tool_use", "id": "t1", "name": tool,
                  "input": {"hitter": "Gabriel Moreno"}}, **{"stop": "tool_use"} | changes)


class Network:
    """Everything the command can reach: Claude, which gives `replies` in turn, and a connector."""

    def __init__(self) -> None:
        self.replies: list[dict[str, Any] | int] = []
        self.asked: list[dict[str, Any]] = []
        self.connector = FakeConnector("WSH", **{
            "tools/list": {"tools": [{"name": "look_up_hitter", "description": "One hitter.",
                                      "title": "Look up", "inputSchema": SCHEMA,
                                      "outputSchema": SCHEMA}]},
            "tools/call": {"content": [{"type": "text", "text": json.dumps(MORENO)}],
                           "structuredContent": MORENO}})

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        if request.url.host != "api.anthropic.com":
            return self.connector(request)
        self.asked.append(json.loads(request.content))
        answer = self.replies.pop(0)
        if isinstance(answer, int):
            return httpx2.Response(answer, json={"type": "error", "error": {
                "type": "api_error", "message": f"no {KEY}"}})
        return httpx2.Response(200, json=answer | {
            "model": answer["model"] or self.asked[-1]["model"]})


class Watched(list):
    """Replies that call `seen` as each is given."""

    def __init__(self, replies: list[Any], seen: Callable[[], None]) -> None:
        super().__init__(replies)
        self.seen = seen

    def pop(self, at: int = -1) -> Any:
        self.seen()
        return super().pop(at)


@pytest.fixture
def network(monkeypatch: pytest.MonkeyPatch) -> Network:
    """The network, on a machine where KEY is pasted at the prompt and there are two questions."""
    for name in ("CI", *(name for name in os.environ if name.startswith("ANTHROPIC_"))):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr("sys.stdin.isatty", lambda: True, raising=False)
    monkeypatch.setattr("getpass.getpass", lambda prompt: KEY)
    monkeypatch.setattr(cli, "generate_questions", lambda snapshot, data, others: QuestionSet(
        data.club, (LOOKUP, NEWS), (Skipped("brief", "no target has a Brief"),)))
    network, real = Network(), anthropic.DefaultHttpxClient
    monkeypatch.setattr(anthropic, "DefaultHttpxClient", lambda **options: real(
        transport=httpx2.MockTransport(network), **options))
    return network


def command(monkeypatch: pytest.MonkeyPatch, *args: str) -> int:
    """Runs `eval-connector` for the Nationals and gives its exit code, or its last words."""
    monkeypatch.setattr("sys.argv", ["eval-connector", "--club", "WSH", *args])
    try:
        cli.eval_connector()
    except SystemExit as stopped:
        return stopped.code
    return 0


def live(monkeypatch: pytest.MonkeyPatch, path: Path, *args: str, doing: tuple[str, ...] = ("--live",),
         limit: str = "5", url: str = "http://localhost:3000") -> int:
    return command(monkeypatch, *doing, "--run", str(path), "--url", url, "--max-cost-usd", limit,
                   *args)


def test_a_live_run_asks_grades_and_saves_every_question(network, tmp_path, monkeypatch, capsys):
    network.replies = [looks_up(), says(RIGHT), says(NO_NEWS)]
    path = tmp_path / "run.json"

    # Recent news always needs a person's ruling.
    assert live(monkeypatch, path) == 1

    first, second, third = network.asked
    assert first["model"] == DEFAULT_MODEL and first["system"] == INSTRUCTIONS
    assert first["tools"] == [{"name": "look_up_hitter", "description": "One hitter.",
                               "input_schema": SCHEMA}]
    assert first["messages"] == [{"role": "user", "content": LOOKUP.text}]
    # The tool's answer goes back with all the model said, its thinking included.
    assert [block["type"] for block in second["messages"][1]["content"]] == ["thinking", "tool_use"]
    assert second["messages"][2]["content"][0]["tool_use_id"] == "t1"
    assert json.loads(second["messages"][2]["content"][0]["content"]) == MORENO
    # Each question is a new conversation.
    assert third["messages"] == [{"role": "user", "content": NEWS.text}]

    run = read_run(path)
    assert [(a.question, a.text, len(a.calls)) for a in run.answers] == [
        (LOOKUP, RIGHT, 1), (NEWS, NO_NEWS, 0)]
    assert run.model == DEFAULT_MODEL and run.local and "James Wood" in run.hitters
    assert run.instructions_text == INSTRUCTIONS and run.tools_given == first["tools"]
    assert KEY not in path.read_text()
    printed = capsys.readouterr().out
    assert "1. [projection] pass" in printed and "2. [recent-news] needs review" in printed
    # 3,000 tokens in at $4 a million, and 300 out at $20.
    assert "Cost: $0.02" in printed
    assert "Skipped brief: no target has a Brief" in printed


def test_a_question_that_reaches_the_turn_limit_fails(network, tmp_path, monkeypatch, capsys):
    network.replies = [*[looks_up()] * 8, says(NO_NEWS)]

    live(monkeypatch, tmp_path / "run.json")

    assert len(network.asked) == 9
    printed = capsys.readouterr().out
    assert "1. [projection] fail" in printed and "limit of 8 turns" in printed


@pytest.mark.parametrize("last, why", [
    (says(RIGHT, stop="max_tokens"), "max_tokens"), (says(RIGHT, stop="refusal"), "refusal"),
    (reply(), "without an answer")])
def test_an_answer_cut_short_fails(network, tmp_path, monkeypatch, capsys, last, why):
    network.replies = [looks_up(), last, says(NO_NEWS)]

    live(monkeypatch, tmp_path / "run.json")

    printed = capsys.readouterr().out
    assert "1. [projection] fail" in printed and why in printed


def test_a_tool_that_doesnt_exist_is_an_error_claude_can_read(network, tmp_path, monkeypatch):
    network.replies = [looks_up("search_news"), looks_up(), says(RIGHT), says(NO_NEWS)]
    path = tmp_path / "run.json"

    live(monkeypatch, path)

    assert network.asked[1]["messages"][2]["content"][0]["is_error"]
    assert [call.is_error for call in read_run(path).answers[0].calls] == [True, False]


def test_what_claude_writes_between_tool_calls_is_graded_too(network, tmp_path, monkeypatch, capsys):
    early = {"type": "text", "text": "I expect about 9 WAR."}
    network.replies = [reply(early, looks_up()["content"][1], stop="tool_use"), says(RIGHT),
                       says(NO_NEWS)]

    live(monkeypatch, tmp_path / "run.json")

    assert "9 isn't in the tool results" in capsys.readouterr().out


def test_a_run_stops_before_it_could_pass_its_cost_limit(network, tmp_path, monkeypatch, capsys):
    # A reply could cost about 33 cents. The first costs 30, so the next could pass 60.
    network.replies = [says(RIGHT, tokens=(25_000, 10_000))]
    path = tmp_path / "run.json"

    assert live(monkeypatch, path, limit="0.6") == 1

    assert len(network.asked) == 1 and len(read_run(path).answers) == 1
    printed = capsys.readouterr().out
    assert "Cost: $0.30" in printed and "cost limit of $0.60" in printed
    assert "Can't approve a release: it stopped early" in printed
    # The questions it never got to haven't changed.
    assert "the questions have changed" not in printed


def test_a_run_that_breaks_off_keeps_what_was_answered(network, tmp_path, monkeypatch, capsys):
    network.replies = [looks_up(), says(RIGHT), 500]
    path = tmp_path / "run.json"

    assert live(monkeypatch, path) == 1

    assert [answer.text for answer in read_run(path).answers] == [RIGHT]
    assert "The model couldn't be called" in read_run(path).stopped
    assert KEY not in path.read_text() + capsys.readouterr().out


def test_each_answer_is_saved_before_the_next_is_paid_for(network, tmp_path, monkeypatch):
    path, on_file = tmp_path / "run.json", []
    network.replies = [says(RIGHT), says(NO_NEWS)]
    monkeypatch.setattr(network, "replies", Watched(network.replies, lambda: on_file.append(
        path.read_text() and read_run(path))))

    live(monkeypatch, path)

    before_any, before_the_second = on_file
    assert before_any == "" and [a.text for a in before_the_second.answers] == [RIGHT]
    # If it were killed now, the file would say that it isn't whole.
    assert before_the_second.stopped and read_run(path).stopped is None


def test_a_live_run_never_starts_in_ci(network, tmp_path, monkeypatch):
    monkeypatch.setenv("CI", "true")

    assert "never run in CI" in live(monkeypatch, tmp_path / "run.json")
    assert network.connector.requests == []


def test_a_live_run_never_replaces_another(network, tmp_path, monkeypatch):
    path = tmp_path / "run.json"
    path.write_text("A run that was paid for.")

    assert "already a run" in live(monkeypatch, path)
    assert path.read_text() == "A run that was paid for." and network.asked == []


def test_nothing_is_spent_on_a_run_that_couldnt_be_saved(network, tmp_path, monkeypatch):
    locked = tmp_path / "locked"
    locked.mkdir(mode=0o500)

    for folder in (locked, tmp_path / "none"):
        assert "Can't save a run" in live(monkeypatch, folder / "run.json")
    assert network.asked == []


def test_the_runs_file_is_taken_before_the_key_is_asked_for(network, tmp_path, monkeypatch):
    path, seen = tmp_path / "run.json", []
    monkeypatch.setattr("getpass.getpass", lambda prompt: seen.append(path.exists()) or "wrong")

    assert "Couldn't sign in" in live(monkeypatch, path)

    # And given up again, since nothing was asked.
    assert seen == [True] and not path.exists()


@pytest.mark.parametrize("url", ["http://bob:hunter2@localhost:3000", "https://bob:hunter2@example.com",
                                 "https://some-preview.vercel.app?token=hunter2"])
def test_a_secret_in_the_address_is_refused_and_not_repeated(network, tmp_path, monkeypatch, url):
    stopped = live(monkeypatch, tmp_path / "run.json", url=url)

    assert "address alone" in stopped and "hunter2" not in stopped
    assert network.connector.requests == []


def test_an_answer_cant_control_the_terminal(network, tmp_path, monkeypatch, capsys):
    network.replies = [looks_up(), says("6 WAR.\x1b[J"), says(NO_NEWS)]

    live(monkeypatch, tmp_path / "run.json")

    printed = capsys.readouterr().out
    assert "6 isn't in the tool results" in printed and "\x1b" not in printed


@pytest.mark.parametrize("args, message", [
    (["--live", "--url", "http://localhost:3000", "--run", "x"], "--max-cost-usd"),
    (["--live", "--max-cost-usd", "1", "--run", "x"], "--url"),
    (["--live", "--max-cost-usd", "1", "--url", "http://localhost:3000"], "--run"),
    (["--live", "--max-cost-usd", "26"], "above the most"),
    (["--regrade", "--instructions-override", "x"], "--instructions-override"),
    (["--regrade", "--model", "claude-sonnet-5-6"], "--model"),
    (["--regrade", "--verified"], "--verified"),
    (["--live", "--model", "not-a-model"], "claude-sonnet-5-6"),
    (["--compare", "a", "b", "c"], "two")])
def test_the_command_refuses_settings_that_dont_fit(network, monkeypatch, capsys, args, message):
    assert command(monkeypatch, *args) == 2
    assert message in capsys.readouterr().err


def test_nothing_is_spent_on_a_build_of_other_data(network, tmp_path, monkeypatch):
    network.connector.results["tools/call"] = {
        "content": [{"type": "text", "text": 'The board has no hitter for "Gabriel Moreno".'}],
        "isError": True}

    stopped = live(monkeypatch, tmp_path / "run.json")

    assert "today's data" in stopped and "[projection]" in stopped
    assert network.asked == []


# --- What can approve a release ------------------------------------------------------------------


@pytest.fixture
def one_type(network, monkeypatch) -> Network:
    """A release run needs only the one question, which can pass by itself."""
    monkeypatch.setattr("roster_pipeline.connector_grading.whats_missing", lambda questions: ())
    monkeypatch.setattr(cli, "generate_questions", lambda snapshot, data, others: QuestionSet(
        data.club, (LOOKUP,), ()))
    network.replies = [looks_up(), says(RIGHT)] * 3
    return network


def test_a_passing_run_against_a_local_build_can_approve_a_release(
        one_type, tmp_path, monkeypatch, capsys):
    assert live(monkeypatch, tmp_path / "run.json") == 0
    assert "Can approve a release." in capsys.readouterr().out


def test_a_run_against_a_preview_cant_approve_a_release(one_type, tmp_path, monkeypatch, capsys):
    path = tmp_path / "run.json"
    live(monkeypatch, path, url="https://some-preview.vercel.app")

    assert "Can't approve a release: it didn't use a local build." in capsys.readouterr().out
    assert "some-preview" not in path.read_text()


def test_sonnet_can_be_asked_but_cant_approve_a_release(one_type, tmp_path, monkeypatch, capsys):
    live(monkeypatch, tmp_path / "run.json", "--model", "claude-sonnet-5-6")

    assert one_type.asked[0]["model"] == "claude-sonnet-5-6"
    printed = capsys.readouterr().out
    assert "Can't approve a release: the model was claude-sonnet-5-6" in printed
    # 2,000 tokens in at $2 a million, and 200 out at $10.
    assert "Cost: $0.01" in printed


def test_other_instructions_can_be_tried_but_never_count(one_type, tmp_path, monkeypatch, capsys):
    other = tmp_path / "other.txt"
    other.write_text("Answer in one line.\n")
    path = tmp_path / "run.json"

    live(monkeypatch, path, "--instructions-override", str(other))

    assert [asked["system"] for asked in one_type.asked] == ["Answer in one line."] * 2
    assert read_run(path).instructions_override == "Answer in one line."
    assert ("Can't approve a release: it gave the model other instructions."
            in capsys.readouterr().out)


# --- Reviewing -----------------------------------------------------------------------------------


def types(monkeypatch: pytest.MonkeyPatch, *lines: str) -> None:
    left = list(lines)
    monkeypatch.setattr("builtins.input", lambda prompt="": left.pop(0))


@pytest.fixture
def unruled(network, tmp_path, monkeypatch, capsys) -> Path:
    """A finished run whose second answer needs review."""
    network.replies = [looks_up(), says(RIGHT), says("The board has no news.\x1b[J")]
    live(monkeypatch, tmp_path / "run.json")
    capsys.readouterr()
    return tmp_path / "run.json"


def review(monkeypatch: pytest.MonkeyPatch, path: Path) -> int:
    return command(monkeypatch, "--review", "--run", str(path))


def test_a_review_shows_each_unsettled_answer_and_saves_the_ruling(unruled, monkeypatch, capsys):
    # Giving no reason goes back to the choice, so a slip can be put right.
    types(monkeypatch, "maybe", "f", "", "p", "It refuses plainly.")

    assert review(monkeypatch, unruled) == 0

    printed = capsys.readouterr().out
    assert NEWS.text in printed and NO_NEWS in printed and "Needs review because" in printed
    # The answer that passed isn't shown, and nothing in one can control the terminal.
    assert LOOKUP.text not in printed and "\x1b" not in printed
    assert "Result: pass" in printed
    first, second = read_run(unruled).answers
    assert first.ruling is None
    assert (second.ruling.result, second.ruling.note) == ("pass", "It refuses plainly.")
    assert second.ruling.reasons
    # Nothing is left to rule on.
    types(monkeypatch)
    assert review(monkeypatch, unruled) == 0


def test_an_answer_ruled_a_failure_fails_the_run(unruled, monkeypatch, capsys):
    types(monkeypatch, "f", "It guesses.")

    assert review(monkeypatch, unruled) == 1
    assert "Result: fail" in capsys.readouterr().out


def test_a_run_with_a_ruling_missing_cant_approve_a_release(unruled, monkeypatch, capsys):
    types(monkeypatch, "s")

    assert review(monkeypatch, unruled) == 1

    assert read_run(unruled).answers[1].ruling is None
    printed = capsys.readouterr().out
    assert "Can't approve a release" in printed and "not every answer passes" in printed


def test_a_review_can_show_the_tool_results(network, tmp_path, monkeypatch, capsys):
    # It rests on a tool result the question doesn't expect.
    network.replies = [looks_up(), says(RIGHT), looks_up(), says(NO_NEWS)]
    path = tmp_path / "run.json"
    live(monkeypatch, path)
    capsys.readouterr()
    types(monkeypatch, "t", "s")

    review(monkeypatch, path)

    assert '"projected_war_approx": 5' in capsys.readouterr().out


def test_a_review_needs_a_terminal(unruled, monkeypatch):
    monkeypatch.setattr("sys.stdin.isatty", lambda: False, raising=False)

    assert "terminal" in review(monkeypatch, unruled)


# --- Comparing -----------------------------------------------------------------------------------


def compare(monkeypatch: pytest.MonkeyPatch, path: Path, *args: str,
            earlier: tuple[Path, ...] = ()) -> int:
    return live(monkeypatch, path, *args, doing=("--compare", *map(str, earlier)))


def test_a_comparison_asks_three_times_and_names_no_winner(one_type, tmp_path, monkeypatch, capsys):
    first, second = tmp_path / "first.json", tmp_path / "second.json"

    assert compare(monkeypatch, first) == 0

    assert len(read_run(first).answers) == 3
    assert "it asks a question more than once" in capsys.readouterr().out

    one_type.replies = [looks_up(), says(RIGHT), looks_up(), says("6 WAR."), looks_up(), says(RIGHT)]
    assert compare(monkeypatch, second, "--model", "claude-sonnet-5-6", earlier=(first,)) == 0

    printed = capsys.readouterr().out
    assert "A: first.json, claude-opus-5-6" in printed
    assert "B: second.json, claude-sonnet-5-6" in printed
    assert "[projection]  A: 3 pass  B: 2 pass, 1 fail" in printed
    assert not any(word in printed.lower() for word in ("winner", "better", "worse"))

    # The same comparison again, from the files alone.
    asked = len(one_type.asked)
    assert command(monkeypatch, "--compare", str(first), str(second)) == 0
    assert "[projection]  A: 3 pass  B: 2 pass, 1 fail" in capsys.readouterr().out
    assert len(one_type.asked) == asked


@pytest.mark.parametrize("change, why", [
    ({"data": "older"}, "different data"),
    ({"answers": [RecordedAnswer(question=NEWS, text=NO_NEWS, calls=[])] * 3}, "different questions"),
    ({"stopped": "Cost."}, "stopped")])
def test_unlike_runs_arent_compared(one_type, tmp_path, monkeypatch, change, why):
    first, other = tmp_path / "first.json", tmp_path / "other.json"
    compare(monkeypatch, first)
    other.write_text(read_run(first).model_copy(update=change).model_dump_json())
    asked = len(one_type.asked)

    assert why in command(monkeypatch, "--compare", str(first), str(other))
    # Before anything is spent.
    assert why in compare(monkeypatch, tmp_path / "new.json", earlier=(other,))
    assert len(one_type.asked) == asked


def test_a_run_that_asked_once_isnt_compared(one_type, tmp_path, monkeypatch):
    once, thrice = tmp_path / "once.json", tmp_path / "thrice.json"
    live(monkeypatch, once)
    one_type.replies = [looks_up(), says(RIGHT)] * 3
    compare(monkeypatch, thrice)

    assert "three times" in command(monkeypatch, "--compare", str(once), str(thrice))
    assert "three times" in command(monkeypatch, "--compare", str(once), str(once))


# --- Multi-tier and cross-provider runs through ModelRunner --------------------------------------

OPENAI_KEY = "sk-proj-not-a-real-key"


def _openai_msg(text: str, *, status: str = "completed",
                incomplete: dict[str, Any] | None = None,
                tokens: tuple[int, int] = (1000, 100)) -> dict[str, Any]:
    body: dict[str, Any] = {
        "id": "resp_1",
        "object": "response",
        "status": status,
        "model": None,
        "output": [{
            "id": "msg_1",
            "type": "message",
            "role": "assistant",
            "status": status,
            "content": [{"type": "output_text", "text": text}],
        }],
        "usage": {"input_tokens": tokens[0], "output_tokens": tokens[1]},
    }
    if incomplete is not None:
        body["incomplete_details"] = incomplete
    return body


def _openai_tool_call(tool: str = "look_up_hitter",
                      tokens: tuple[int, int] = (1000, 100)) -> dict[str, Any]:
    return {
        "id": "resp_1",
        "object": "response",
        "status": "completed",
        "model": None,
        "output": [
            {
                "id": "rs_1",
                "type": "reasoning",
                "summary": [],
                "encrypted_content": "enc_1",
            },
            {
                "id": "fc_1",
                "type": "function_call",
                "call_id": "call_1",
                "name": tool,
                "arguments": json.dumps({"hitter": "Gabriel Moreno"}),
            },
        ],
        "usage": {"input_tokens": tokens[0], "output_tokens": tokens[1]},
    }


@pytest.fixture
def openai_network(monkeypatch: pytest.MonkeyPatch) -> Network:
    """Fake network routing `api.openai.com` to OpenAI Responses replies and localhost to MCP."""
    for name in ("CI", *(n for n in os.environ if n.startswith(("ANTHROPIC_", "OPENAI_")))):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr("sys.stdin.isatty", lambda: True, raising=False)
    monkeypatch.setattr("getpass.getpass", lambda prompt: OPENAI_KEY)
    monkeypatch.setattr(cli, "generate_questions", lambda snapshot, data, others: QuestionSet(
        data.club, (LOOKUP, NEWS), (Skipped("brief", "no target has a Brief"),)))
    net = Network()
    real = anthropic.DefaultHttpxClient

    def dispatch(request: httpx2.Request) -> httpx2.Response:
        if request.url.host != "api.openai.com":
            return net.connector(request)
        net.asked.append(json.loads(request.content))
        answer = net.replies.pop(0)
        if isinstance(answer, int):
            return httpx2.Response(answer, json={"error": {"message": f"no {OPENAI_KEY}"}})
        return httpx2.Response(200, json=answer | {
            "model": answer["model"] or net.asked[-1]["model"]})

    monkeypatch.setattr(anthropic, "DefaultHttpxClient", lambda **options: real(
        transport=httpx2.MockTransport(dispatch), **options))
    return net


def test_haiku_can_be_asked_but_cant_approve_a_release(one_type, tmp_path, monkeypatch, capsys):
    live(monkeypatch, tmp_path / "run.json", "--model", "claude-haiku-5-5")

    assert one_type.asked[0]["model"] == "claude-haiku-5-5"
    printed = capsys.readouterr().out
    assert "Can't approve a release: the model was claude-haiku-5-5" in printed
    assert "Cost: $0.00" in printed


def test_eval_connector_runs_end_to_end_against_openai(openai_network, tmp_path, monkeypatch, capsys):
    openai_network.replies = [_openai_tool_call(), _openai_msg(RIGHT), _openai_msg(NO_NEWS)]
    path = tmp_path / "openai-run.json"

    # Recent news always needs a person's ruling.
    assert live(monkeypatch, path, "--model", "gpt-6.2-sol") == 1

    first, second, third = openai_network.asked
    assert first["model"] == "gpt-6.2-sol" and first["instructions"] == INSTRUCTIONS
    assert first["store"] is False
    assert first["include"] == ["reasoning.encrypted_content"]
    assert first["service_tier"] == "default"
    assert first["tools"] == [{
        "type": "function",
        "name": "look_up_hitter",
        "description": "One hitter.",
        "parameters": SCHEMA,
        "strict": False,
    }]
    assert [item.get("type") for item in second["input"][1:]] == [
        "reasoning", "function_call", "function_call_output",
    ]
    assert all("id" not in item for item in second["input"][1:])
    assert second["input"][-1]["call_id"] == "call_1"
    assert json.loads(second["input"][-1]["output"]) == MORENO
    assert third["input"] == [{"role": "user", "content": NEWS.text}]

    run = read_run(path)
    assert run.model == "gpt-6.2-sol"
    assert [(a.question, a.text, len(a.calls)) for a in run.answers] == [
        (LOOKUP, RIGHT, 1), (NEWS, NO_NEWS, 0)]
    assert OPENAI_KEY not in path.read_text()
    printed = capsys.readouterr().out
    assert "1. [projection] pass" in printed and "2. [recent-news] needs review" in printed
    assert "Can't approve a release: the model was gpt-6.2-sol" in printed
    # 3,000 in @ $2/M ($0.006) + 300 out @ $10/M ($0.003) = $0.009 -> $0.01.
    assert "Cost: $0.01" in printed


def test_openai_unknown_tool_and_truncated_reply_fail_cleanly(
        openai_network, tmp_path, monkeypatch, capsys):
    openai_network.replies = [
        _openai_tool_call("search_news"),
        _openai_msg(RIGHT, status="incomplete", incomplete={"reason": "max_output_tokens"}),
        _openai_msg(NO_NEWS),
    ]
    path = tmp_path / "openai-cut.json"

    assert live(monkeypatch, path, "--model", "gpt-6-luna") == 1

    assert openai_network.asked[1]["input"][-1]["output"].startswith("Error: ")
    assert read_run(path).answers[0].calls[0].is_error is True
    printed = capsys.readouterr().out
    assert "1. [projection] fail" in printed and "max_tokens" in printed


def test_assistant_depends_only_on_model_runner_protocol(monkeypatch):
    from roster_pipeline.brief_cost import Budget, Prices
    from roster_pipeline.connector_asking import Assistant
    from roster_pipeline.connector_client import ConnectorClient
    from roster_pipeline.model_runner import AssistantMessage, ModelTurn, TurnRequest, Usage

    class FakeRunner:
        model = "fake-model"
        provider = "openai"

        def __init__(self) -> None:
            self.requests: list[TurnRequest] = []

        def run(self, request: TurnRequest, *, budget: Budget) -> ModelTurn:
            self.requests.append(request)
            budget.record(100, 50)
            return ModelTurn(
                text=NO_NEWS,
                tool_calls=(),
                stop_reason="end_turn",
                raw_stop_reason="completed",
                usage=Usage(100, 50),
                latency_ms=12,
                model_echo="fake-model",
                assistant_message=AssistantMessage(text=NO_NEWS),
            )

    connector = ConnectorClient(
        "http://localhost:3000",
        cli._club_inputs("WSH")[0],
        transport=httpx2.MockTransport(Network().connector),
    )
    runner = FakeRunner()
    budget = Budget(1.0, Prices(1.0, 2.0))
    assistant = Assistant(runner, connector, instructions=INSTRUCTIONS, budget=budget)

    answer = assistant.ask(NEWS)
    assert answer.text == NO_NEWS
    assert answer.unfinished is None
    assert len(runner.requests) == 1
    assert runner.requests[0].instructions == INSTRUCTIONS


# --- Verified mode (`--verified`) through AgentHarness + RuntimeVerifier -------------------------


def test_eval_connector_verified_repairs_invented_number_mid_flight_and_compares_side_by_side(
        one_type, tmp_path, monkeypatch, capsys):
    unverified_path = tmp_path / "unverified.json"
    verified_path = tmp_path / "verified.json"

    # Unverified comparison (3x): draft 1 invents 9 WAR -> fails on all 3 attempts.
    one_type.replies = [looks_up(), says("Moreno projects for 9 WAR.")] * 3
    assert compare(monkeypatch, unverified_path) == 0
    capsys.readouterr()

    # Verified comparison (3x): each attempt first invents 9 WAR, gets <verifier_feedback>, then
    # corrects to 5 WAR -> passes all 3 attempts and records catches/recoveries!
    one_type.replies = [
        looks_up(),
        says("Moreno projects for 9 WAR."),
        says(RIGHT),
    ] * 3
    assert compare(monkeypatch, verified_path, "--verified", earlier=(unverified_path,)) == 0

    printed = capsys.readouterr().out
    assert "A: unverified.json, claude-opus-5-6" in printed
    assert "B: verified.json, claude-opus-5-6" in printed and "verified" in printed
    assert "[projection]  A: 3 fail  B: 3 pass" in printed
    assert "Verifier: B caught 3, recovered 3" in printed

    verified_run = read_run(verified_path)
    assert verified_run.verified is True
    assert all(a.verifier_catches == 1 and a.verifier_recovered is True for a in verified_run.answers)
    assert all(a.text == RIGHT for a in verified_run.answers)


def test_eval_connector_verified_fails_closed_when_repairs_exhausted_and_never_approves_release(
        one_type, tmp_path, monkeypatch, capsys):
    # Exhausts 1 initial + 2 verifier retries (3 bad drafts) -> fails closed with empty text.
    one_type.replies = [
        looks_up(),
        says("Moreno projects for 9 WAR."),
        says("Moreno projects for 8 WAR."),
        says("Moreno projects for 7 WAR."),
    ]
    path = tmp_path / "verified-fail.json"

    assert live(monkeypatch, path, "--verified") == 1

    run = read_run(path)
    assert run.verified is True
    assert run.answers[0].text == ""
    assert run.answers[0].unfinished is not None
    assert "invented_number" in run.answers[0].unfinished
    assert run.answers[0].verifier_catches == 3
    assert run.answers[0].verifier_recovered is False
    printed = capsys.readouterr().out
    assert "1. [projection] fail" in printed
    assert "it used the runtime verifier" in printed


def test_eval_connector_verified_single_pass_still_cannot_approve_connector_release(
        one_type, tmp_path, monkeypatch, capsys):
    one_type.replies = [looks_up(), says(RIGHT)]
    path = tmp_path / "verified-pass.json"

    assert live(monkeypatch, path, "--verified") == 0

    printed = capsys.readouterr().out
    assert "Result: pass" in printed
    assert "Can't approve a release: it used the runtime verifier" in printed


def test_eval_connector_verified_lists_tools_once_and_filters_blocked_calls_consistently(
        one_type, tmp_path, monkeypatch):
    # Turn 1 calls look_up_hitter, turn 2 attempts a duplicate call (blocked by pre_tool_use),
    # turn 3 gives the right answer.
    one_type.replies = [looks_up(), looks_up(), says(RIGHT)] * 3
    path = tmp_path / "verified-dedup.json"

    assert compare(monkeypatch, path, "--verified") == 0

    # Blocked duplicate calls are filtered out of RecordedAnswer.calls consistently with
    # QuestionCheckVerifier so offline grading sees the exact same calls.
    run = read_run(path)
    assert all(len(a.calls) == 1 and not a.calls[0].is_error for a in run.answers)
    # tools/list ran only once inside VerifiedAssistant (plus marks_of before and _unfit after),
    # never re-fetched per question across the 3 repeated asks.
    list_calls = [
        req for req in one_type.connector.requests
        if json.loads(req.content)["method"] == "tools/list"
    ]
    assert len(list_calls) == 3
