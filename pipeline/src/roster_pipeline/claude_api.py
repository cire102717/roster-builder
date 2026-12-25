"""The main way to call the live Brief model: the Claude API, through Anthropic's SDK (ADR-0007).
`live_model.py` has what it shares with Bedrock.

The SDK's defaults are tightened. The key is typed at a hidden prompt for each run, so it's never in
a file, the environment or a command. The SDK's own retries and redirects are off, and no
environment variable can change where the key goes or have the prompt logged."""

from collections.abc import Callable, Sequence
import getpass
import os
import sys
import time

import anthropic

from roster_pipeline.brief_client import ModelResponse, ModelUnavailable
from roster_pipeline.brief_cost import Prices
from roster_pipeline.facts import FactSheet
from roster_pipeline.live_model import (
    MAX_OUTPUT_TOKENS,
    SYSTEM_PROMPT,
    TIMEOUT_SECONDS,
    TOOL_DESCRIPTION,
    TOOL_NAME,
    TOOL_SCHEMA,
    read_draft,
    send_when_free,
    user_message,
)

MODEL_ID = "claude-sonnet-5-6"
# For MODEL_ID with global routing, from platform.claude.com/docs/en/about-claude/pricing, read
# 2026-12-25. Routing within the US only costs 1.1 times as much, so each request asks for global.
PRICES = Prices(input=2.00, output=10.00)
BASE_URL = "https://api.anthropic.com"

# Rate limited, unavailable and overloaded: the request was turned away before the model ran.
BUSY = {429, 503, 529}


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
    """The `BriefModelClient` that calls the Claude API, through an `anthropic.Anthropic`."""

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
        request = build_request(fact_sheet, retry_feedback)
        reply = send_when_free(
            lambda: self._api.messages.create(**request), errors=(anthropic.AnthropicError,),
            is_busy=lambda error: getattr(error, "status_code", None) in BUSY, sleep=self._sleep)
        # Another model would have other prices, and the Brief would name the wrong one.
        if not reply.model.startswith(MODEL_ID):
            raise ModelUnavailable(f"The reply came from {reply.model}, not {MODEL_ID}.")
        draft, problem = read_draft(reply.stop_reason, [
            block.input for block in reply.content
            if block.type == "tool_use" and block.name == TOOL_NAME])
        return ModelResponse(draft=draft, model_id=MODEL_ID, input_tokens=reply.usage.input_tokens,
                             output_tokens=reply.usage.output_tokens, raw_error=problem)


def connect() -> ClaudeApiClient:
    """A client using an API key typed at a hidden prompt."""
    # These can add headers, log the prompt, or swap the credentials. ANTHROPIC_API_KEY is
    # refused too, so that no key is left where other programs can read it.
    if found := sorted(name for name in os.environ if name.startswith("ANTHROPIC_")):
        raise ModelUnavailable(f"Unset {', '.join(found)} first. The key is typed in for each run, "
                               "and these settings could change where it goes or what is logged.")
    if not sys.stdin.isatty():
        raise ModelUnavailable("Run this in a terminal window: it asks for your API key.")
    key = getpass.getpass("Claude API key (hidden as you paste it): ").strip()
    if not key.startswith("sk-ant-api"):
        raise ModelUnavailable("That isn't a Claude API key. One starts with sk-ant-api.")
    return ClaudeApiClient.from_key(key)
