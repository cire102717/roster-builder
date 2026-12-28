"""The question check's client for a club's connector: MCP over `POST /mcp` (ADR-0013)."""

from collections.abc import Mapping
from dataclasses import dataclass
import json
from typing import Any

import anthropic
# Comes with anthropic, whose HTTP client is built on it.
import httpx2

from roster_pipeline.models import ClubProfile

PROTOCOL_VERSION = "2025-06-18"
TIMEOUT_SECONDS = 30


class ConnectorError(Exception):
    """The connector can't be used. The message says why."""


@dataclass(frozen=True)
class ToolResult:
    """What a tool gave back."""

    # What the assistant reads: the answer as JSON, or the error's message.
    text: str
    # The same answer as data. None for an error.
    data: dict[str, Any] | None
    is_error: bool


class ConnectorClient:
    """A connection to the connector of `club`, on the site at `url`. The connector keeps nothing
    between requests, so there is no session to hold or close."""

    def __init__(self, url: str, club: ClubProfile,
                 transport: httpx2.BaseTransport | None = None) -> None:
        self._url = f"{url.rstrip('/')}/mcp"
        _refuse_other_addresses(self._url)
        self.is_local = httpx2.URL(self._url).host == "localhost"
        given = {} if transport is None else {"transport": transport}
        # A redirect or a proxy set on this machine would send requests to an unchecked address.
        self._http = anthropic.DefaultHttpxClient(
            timeout=TIMEOUT_SECONDS, follow_redirects=False, trust_env=False, **given)
        server = self._request("initialize", {
            "protocolVersion": PROTOCOL_VERSION, "capabilities": {},
            "clientInfo": {"name": "question-check", "version": "1.0.0"}})
        name = server.get("serverInfo", {}).get("name")
        if name != f"roster-builder-{club.abbreviation.lower()}":
            raise ConnectorError(f"The connector at {self._url} isn't the one for the "
                                 f"{club.name}. It calls itself {name!r}.")
        if "instructions" not in server:
            raise ConnectorError(f"The connector at {self._url} gives no instructions.")
        self.instructions: str = server["instructions"]

    def list_tools(self) -> list[dict[str, Any]]:
        """The tools as the connector describes them to an assistant."""
        return self._request("tools/list", {})["tools"]

    def call_tool(self, name: str, arguments: Mapping[str, Any]) -> ToolResult:
        """What the tool gives back. A tool that refuses is a result, not a `ConnectorError`."""
        result = self._request("tools/call", {"name": name, "arguments": dict(arguments)})
        return ToolResult("".join(part["text"] for part in result["content"]),
                          result.get("structuredContent"), result.get("isError", False))

    def _request(self, method: str, params: dict[str, Any]) -> dict[str, Any]:
        try:
            response = self._http.post(
                self._url, headers={"Accept": "application/json, text/event-stream"},
                json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
        except httpx2.HTTPError as error:
            raise ConnectorError(f"No answer from {self._url}: {error}") from error
        if response.has_redirect_location:
            raise ConnectorError(f"{self._url} redirects to {response.headers['location']}, which "
                                 "the question check doesn't follow.")
        if response.status_code != 200:
            raise ConnectorError(f"{self._url} answered {response.status_code}. Is the site's "
                                 "connector on?")
        reply = _read_event(response.text)
        if "error" in reply:
            raise ConnectorError(f"{self._url} refused {method}: {reply['error']['message']}")
        if "result" not in reply:
            raise ConnectorError(f"{self._url} didn't answer as an MCP server does.")
        return reply["result"]


def _read_event(text: str) -> dict[str, Any]:
    """The reply in the one server-sent event that answers a request. Empty if there's none."""
    data = next((line.removeprefix("data:") for line in text.splitlines()
                 if line.startswith("data:")), "{}")
    try:
        return json.loads(data)
    except json.JSONDecodeError:
        return {}


def _refuse_other_addresses(address: str) -> None:
    without_secrets = True
    try:
        url = httpx2.URL(address)
        without_secrets = not (url.userinfo or url.query)
        allowed = url.scheme in ("http", "https") and (
            url.host == "localhost" or url.host.endswith(".vercel.app"))
    except httpx2.InvalidURL:
        allowed = False
    if not without_secrets:
        # Errors repeat the address, and a recorded run keeps them.
        raise ConnectorError("Give the site's address alone, such as http://localhost:3000, "
                             "without a sign-in or a query.")
    if not allowed:
        raise ConnectorError(f"Won't connect to {address}. The question check connects only to "
                             "http://localhost or a *.vercel.app site.")
