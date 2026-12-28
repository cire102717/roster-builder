"""Claude, called through the Claude API with Anthropic's SDK: the live Brief model (ADR-0007), and
the model the question check asks (ADR-0013). Used only from a person's machine.

The SDK's defaults are tightened. The key is typed at a hidden prompt for each run, so it's never in
a file, the environment or a command. The SDK's own retries and redirects are off, and no
environment variable can change where the key goes or have the prompt logged."""

from collections.abc import Callable, Sequence
import getpass
import os
import re
import sys
import time
import warnings

import anthropic
from pydantic import ValidationError

from roster_pipeline.brief_client import ModelResponse, ModelUnavailable
from roster_pipeline.brief_cost import Prices
from roster_pipeline.brief_prompt import (
    MAX_OUTPUT_TOKENS,
    SYSTEM_PROMPT,
    TOOL_DESCRIPTION,
    TOOL_NAME,
    TOOL_SCHEMA,
    user_message,
)
from roster_pipeline.citation_check import BriefDraft
from roster_pipeline.facts import FactSheet

MODEL_ID = "claude-sonnet-5-6"
# For MODEL_ID with global routing, from platform.claude.com/docs/en/about-claude/pricing, read
# 2026-12-25. Routing within the US only costs 1.1 times as much, so each request asks for global.
PRICES = Prices(input=2.00, output=10.00)
BASE_URL = "https://api.anthropic.com"

# Rate limited, unavailable and overloaded: the request was turned away before the model ran.
BUSY = {429, 503, 529}
# How long to wait before each new try after one of those.
WAITS_SECONDS = (5, 20, 60)
# How long one request may take.
TIMEOUT_SECONDS = 300


def build_request(fact_sheet: FactSheet, retry_feedback: Sequence[str] | None = None) -> dict:
    """The Messages request for one attempt at `fact_sheet`'s Brief."""
    return {
        "model": MODEL_ID,
        "system": SYSTEM_PROMPT,
        "messages": [{"role": "user", "content": user_message(fact_sheet, retry_feedback)}],
        "max_tokens": MAX_OUTPUT_TOKENS,
        "inference_geo": "global",
        # The one tool only hands back the Brief. The model can't browse, run code or act.
        "tools": [{"name": TOOL_NAME, "description": TOOL_DESCRIPTION, "strict": True,
                   "input_schema": TOOL_SCHEMA}],
        "tool_choice": {"type": "auto", "disable_parallel_tool_use": True},
    }


class ClaudeApiClient:
    """Calls the Claude API, through an `anthropic.Anthropic`. It's a `BriefModelClient`."""

    model_id = MODEL_ID

    def __init__(self, api: anthropic.Anthropic, *,
                 sleep: Callable[[float], None] = time.sleep) -> None:
        self._api = api
        self._sleep = sleep

    @classmethod
    def from_key(cls, key: str) -> "ClaudeApiClient":
        return cls(anthropic.Anthropic(
            api_key=key, base_url=BASE_URL, max_retries=0, timeout=TIMEOUT_SECONDS,
            # trust_env=False also ignores proxy and certificate settings in the environment.
            http_client=anthropic.DefaultHttpxClient(follow_redirects=False, trust_env=False)))

    def generate(self, fact_sheet: FactSheet, *,
                 retry_feedback: Sequence[str] | None = None) -> ModelResponse:
        reply = self.send(build_request(fact_sheet, retry_feedback))
        draft, problem = _read_draft(reply)
        return ModelResponse(draft=draft, model_id=MODEL_ID, input_tokens=reply.usage.input_tokens,
                             output_tokens=reply.usage.output_tokens, raw_error=problem)

    def send(self, request: dict) -> anthropic.types.Message:
        """Anthropic's reply, waiting and trying again only while it turns requests away before the
        model runs, which costs nothing. Any other error stops the run: the request may have been
        billed, so it isn't sent twice."""
        for wait in (*WAITS_SECONDS, None):
            try:
                return _checked(self._api.messages.create(**request), request["model"])
            # A ValueError is a reply that isn't JSON.
            except (anthropic.AnthropicError, ValueError) as error:
                if wait is None or getattr(error, "status_code", None) not in BUSY:
                    raise ModelUnavailable(_describe(error)) from None
                self._sleep(wait)
        raise AssertionError("unreachable: the last try returns or raises")


def _checked(reply: object, model: str) -> anthropic.types.Message:
    """`reply`, if it's a whole message from `model`. The SDK doesn't check either."""
    try:
        anthropic.types.Message.model_validate(reply.model_dump(warnings=False))
    except (AttributeError, ValidationError):
        raise ModelUnavailable("The reply wasn't a message, and may have been billed.") from None
    # Another model would have other prices, and what's saved would name the wrong one.
    if not re.fullmatch(rf"{re.escape(model)}(-\d{{8}})?", reply.model):
        raise ModelUnavailable(f"The reply came from {reply.model!r}, not {model}, and may have "
                               "been billed.")
    return reply


def _read_draft(reply: anthropic.types.Message) -> tuple[BriefDraft | None, str | None]:
    """The Brief a reply submitted, or None and why there isn't a usable one."""
    if reply.stop_reason != "tool_use":
        return None, f"stopped with {reply.stop_reason}"
    submitted = [block.input for block in reply.content
                 if block.type == "tool_use" and block.name == TOOL_NAME]
    if len(submitted) != 1:
        return None, f"submitted {len(submitted)} Briefs"
    try:
        return BriefDraft.model_validate(submitted[0]), None
    except ValidationError:
        return None, "submitted a Brief of the wrong shape"


def _describe(error: Exception) -> str:
    """An error for the terminal, without any key in it, in case it's pasted into a PR."""
    return re.sub(r"sk-ant-[\w-]+", "<key>", f"{type(error).__name__}: {error}")


def connect() -> ClaudeApiClient:
    """A client using an API key typed at a hidden prompt."""
    # These can add headers, log the prompt, or swap the credentials. ANTHROPIC_API_KEY is
    # refused too, so that no key is left where other programs can read it.
    if found := sorted(name for name in os.environ if name.startswith("ANTHROPIC_")):
        raise ModelUnavailable(f"Unset {', '.join(found)} first. The key is typed in for each run, "
                               "and these settings could change where it goes or what is logged.")
    if not sys.stdin.isatty():
        raise ModelUnavailable("Run this in a terminal window: it asks for your API key.")
    with warnings.catch_warnings():
        # getpass only warns when it can't hide what's typed, then shows it.
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            key = getpass.getpass("Claude API key (hidden as you paste it): ").strip()
        except getpass.GetPassWarning:
            raise ModelUnavailable("This terminal can't hide the key as you paste it.") from None
    # An admin key could change the whole organization, so it's refused. _describe hides any key
    # of this form.
    if not re.fullmatch(r"sk-ant-(?!admin)[\w-]+", key, re.ASCII):
        raise ModelUnavailable("That isn't a Claude API key. One starts with sk-ant-, and an admin "
                               "key won't do.")
    return ClaudeApiClient.from_key(key)
