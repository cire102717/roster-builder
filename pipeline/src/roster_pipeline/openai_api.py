"""OpenAI, called through the Responses API over direct HTTPS using the already-installed
`httpx2` client (ADR-0015). Used only from a person's machine.

Mirrors `claude_api.py`'s safeguards: the key is typed at a hidden prompt for each run, never
stored in files or environment variables; `OPENAI_*` environment variables are refused; redirects
and ambient proxy/certificate overrides (`trust_env=False`) are disabled; and retries happen only
when OpenAI turns a request away before running the model."""

from collections.abc import Callable
import getpass
import json
import os
import re
import sys
import time
from typing import Any
import warnings

import anthropic
import httpx2

from roster_pipeline.brief_client import ModelUnavailable

BASE_URL = "https://api.openai.com"
RESPONSES_URL = f"{BASE_URL}/v1/responses"

# Rate limited or temporarily unavailable: turned away before the model ran.
BUSY = {429, 503}
# How long to wait before each new try after one of those.
WAITS_SECONDS = (5, 20, 60)
# How long one request may take.
TIMEOUT_SECONDS = 300


class OpenAiApiClient:
    """Calls OpenAI's Responses API directly over `httpx2` with redirects and env settings off."""

    def __init__(
        self,
        http: httpx2.Client,
        *,
        api_key: str,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._http = http
        self._api_key = api_key
        self._sleep = sleep

    @classmethod
    def from_key(cls, key: str) -> "OpenAiApiClient":
        return cls(
            anthropic.DefaultHttpxClient(
                timeout=TIMEOUT_SECONDS,
                follow_redirects=False,
                trust_env=False,
            ),
            api_key=key,
        )

    def send(self, request: dict[str, Any]) -> dict[str, Any]:
        """OpenAI's validated Responses API reply, waiting and retrying only on busy status codes.
        Any other error stops the run: the request may have been billed, so it isn't sent twice."""
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
        }
        for wait in (*WAITS_SECONDS, None):
            try:
                response = self._http.post(RESPONSES_URL, headers=headers, json=request)
            except httpx2.HTTPError as error:
                raise ModelUnavailable(_describe(error)) from None
            if response.has_redirect_location or 300 <= response.status_code < 400:
                raise ModelUnavailable("OpenAI redirected the request, which isn't followed.")
            if response.status_code in BUSY and wait is not None:
                self._sleep(wait)
                continue
            if response.status_code != 200:
                raise ModelUnavailable(_http_error(response))
            try:
                payload = response.json()
            except ValueError:
                raise ModelUnavailable(
                    "The reply wasn't valid JSON, and may have been billed."
                ) from None
            return _checked(payload, request["model"])
        raise AssertionError("unreachable: the last try returns or raises")


def _checked(reply: object, model: str) -> dict[str, Any]:
    """`reply`, if it's a whole Responses API payload from `model`."""
    if not isinstance(reply, dict):
        raise ModelUnavailable("The reply wasn't an OpenAI response, and may have been billed.")
    status = reply.get("status")
    if status == "failed":
        error = reply.get("error")
        detail = error.get("message") if isinstance(error, dict) else None
        msg = f"OpenAI response failed: {detail}" if isinstance(detail, str) else "OpenAI response failed."
        raise ModelUnavailable(_redact(msg))
    returned_model = reply.get("model")
    output = reply.get("output")
    usage = reply.get("usage")
    if (
        not isinstance(reply.get("id"), str)
        or status not in ("completed", "incomplete")
        or not isinstance(returned_model, str)
        or not isinstance(output, list)
        or not isinstance(usage, dict)
        or not _non_negative_int(usage.get("input_tokens"))
        or not _non_negative_int(usage.get("output_tokens"))
    ):
        raise ModelUnavailable("The reply wasn't a whole OpenAI response, and may have been billed.")
    if not re.fullmatch(rf"{re.escape(model)}(-\d{{4}}-\d{{2}}-\d{{2}})?", returned_model):
        raise ModelUnavailable(
            _redact(f"The reply came from {returned_model!r}, not {model}, and may have been billed.")
        )
    for item in output:
        if not isinstance(item, dict):
            raise ModelUnavailable("An OpenAI output item wasn't an object, and may have been billed.")
    return reply


def _non_negative_int(value: object) -> bool:
    return type(value) is int and value >= 0


def parse_tool_arguments(item: dict[str, Any]) -> dict[str, Any]:
    """Parses and validates one completed OpenAI `function_call` item's JSON arguments object."""
    if not isinstance(item.get("call_id"), str) or not isinstance(item.get("name"), str):
        raise ModelUnavailable("A tool call in OpenAI's reply was incomplete, and may have been billed.")
    raw = item.get("arguments")
    if not isinstance(raw, str):
        raise ModelUnavailable("A tool call's arguments weren't a JSON string, and may have been billed.")
    try:
        parsed = json.loads(raw)
    except ValueError:
        raise ModelUnavailable("A tool call's arguments weren't valid JSON, and may have been billed.") from None
    if not isinstance(parsed, dict):
        raise ModelUnavailable("A tool call's arguments weren't a JSON object, and may have been billed.")
    return parsed


def _redact(text: str) -> str:
    """Removes any OpenAI or Anthropic secret key before text reaches a terminal or log."""
    return re.sub(r"sk-[\w-]+", "<key>", text)


def _describe(error: Exception) -> str:
    return _redact(f"{type(error).__name__}: {error}")


def _http_error(response: httpx2.Response) -> str:
    detail = ""
    try:
        body = response.json()
        if isinstance(body, dict) and isinstance(body.get("error"), dict):
            message = body["error"].get("message")
            if isinstance(message, str):
                detail = f": {message}"
    except ValueError:
        pass
    return _redact(f"OpenAI answered {response.status_code}{detail}")


def connect() -> OpenAiApiClient:
    """A client using an OpenAI API key typed at a hidden prompt."""
    if os.environ.get("CI"):
        raise ModelUnavailable("Live model calls never run in CI.")
    if found := sorted(name for name in os.environ if name.startswith("OPENAI_")):
        raise ModelUnavailable(
            f"Unset {', '.join(found)} first. The key is typed in for each run, "
            "and these settings could change where it goes or what is logged."
        )
    if not sys.stdin.isatty():
        raise ModelUnavailable("Run this in a terminal window: it asks for your API key.")
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            key = getpass.getpass("OpenAI API key (hidden as you paste it): ").strip()
        except getpass.GetPassWarning:
            raise ModelUnavailable("This terminal can't hide the key as you paste it.") from None
    # Reject admin keys and Anthropic keys (sk-ant-) before anything is sent.
    if not re.fullmatch(r"sk-(?!admin|ant-)[\w-]+", key, re.ASCII):
        raise ModelUnavailable(
            "That isn't an OpenAI API key. One starts with sk- (such as sk-proj-), "
            "and an admin or Claude key won't do."
        )
    return OpenAiApiClient.from_key(key)
