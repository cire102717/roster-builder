"""The question check's client (`connector_client.py`), talking to a fake connector."""

from collections.abc import Callable
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from threading import Thread
from typing import Any

import httpx2
import pytest

from fake_club import FAKE_CLUB, SECOND_CLUB
from roster_pipeline.connector_client import ConnectorClient, ConnectorError, ToolResult

LOCAL = "http://localhost:3000"


class FakeConnector:
    """Answers as a club's connector does: each reply is one server-sent event."""

    def __init__(self, abbreviation: str = FAKE_CLUB.abbreviation, **results: Any) -> None:
        self.results = {"initialize": {
            "protocolVersion": "2025-06-18", "capabilities": {},
            "serverInfo": {"name": f"roster-builder-{abbreviation.lower()}", "version": "1.0.0"},
            "instructions": "Report only what these tools return."}} | results
        self.requests: list[httpx2.Request] = []

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        asked = json.loads(request.content)
        reply = {"result": self.results[asked["method"]], "jsonrpc": "2.0", "id": asked["id"]}
        return httpx2.Response(200, headers={"content-type": "text/event-stream"},
                               text=f"event: message\ndata: {json.dumps(reply)}\n\n")


def connect(answer: Callable[[httpx2.Request], httpx2.Response],
            url: str = LOCAL) -> ConnectorClient:
    return ConnectorClient(url, FAKE_CLUB, transport=httpx2.MockTransport(answer))


def test_it_reads_the_instructions_of_the_clubs_connector():
    connector = FakeConnector()

    assert connect(connector).instructions == "Report only what these tools return."
    assert [(r.method, str(r.url)) for r in connector.requests] == [("POST", f"{LOCAL}/mcp")]


def test_it_stops_if_the_connector_is_another_clubs():
    with pytest.raises(ConnectorError) as stopped:
        connect(FakeConnector(SECOND_CLUB.abbreviation))

    assert FAKE_CLUB.name in str(stopped.value)
    assert f"roster-builder-{SECOND_CLUB.abbreviation.lower()}" in str(stopped.value)


@pytest.mark.parametrize("url", [LOCAL, "https://some-preview.vercel.app",
                                 "https://some-preview.vercel.app/"])
def test_it_connects_to_this_machine_and_to_vercel(url):
    connector = FakeConnector()

    connect(connector, url)

    assert str(connector.requests[0].url) == f"{url.rstrip('/')}/mcp"


@pytest.mark.parametrize("url", [
    "https://example.com", "https://vercel.app.example.com", "https://notvercel.app",
    "https://localhost.example.com", "https://localhost@example.com",
    "https://example.com/.vercel.app", "https://example.com#.vercel.app", "http://192.168.1.4:3000",
    "localhost:3000", "http://", "http://localhost:port"])
def test_it_refuses_any_other_address(url):
    connector = FakeConnector()

    with pytest.raises(ConnectorError, match="localhost"):
        connect(connector, url)

    assert connector.requests == []


@pytest.mark.parametrize("location", ["https://example.com/mcp",
                                      # Allowed, but nobody has checked whose it is.
                                      "https://another-club.vercel.app/mcp"])
def test_it_follows_no_redirect(location):
    asked = []

    def redirect(request: httpx2.Request) -> httpx2.Response:
        asked.append(request.url.host)
        return httpx2.Response(307, headers={"location": location})

    with pytest.raises(ConnectorError, match=location):
        connect(redirect)

    assert asked == ["localhost"]


def test_it_sends_nothing_through_a_proxy(monkeypatch):
    proxied = []

    class Proxy(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            proxied.append(self.path)
            self.send_error(502)

        def log_message(self, *_: Any) -> None:
            pass

    with HTTPServer(("localhost", 0), Proxy) as proxy:
        Thread(target=proxy.serve_forever, daemon=True).start()
        for name in ("NO_PROXY", "no_proxy", "http_proxy"):
            monkeypatch.delenv(name, raising=False)
        monkeypatch.setenv("HTTP_PROXY", f"http://localhost:{proxy.server_port}")
        # Nothing listens on port 1.
        with pytest.raises(ConnectorError, match="No answer"):
            ConnectorClient("http://localhost:1", FAKE_CLUB)
        proxy.shutdown()

    assert proxied == []


def test_it_lists_the_tools():
    tools = [{"name": "find_hitters", "description": "Lists the hitters.", "inputSchema": {}}]

    assert connect(FakeConnector(**{"tools/list": {"tools": tools}})).list_tools() == tools


def test_it_calls_a_tool():
    connector = FakeConnector(**{"tools/call": {
        "content": [{"type": "text", "text": '{"matched": 2}'}],
        "structuredContent": {"matched": 2}}})

    result = connect(connector).call_tool("find_hitters", {"position": "C"})

    assert result == ToolResult(text='{"matched": 2}', data={"matched": 2}, is_error=False)
    assert json.loads(connector.requests[-1].content)["params"] == {
        "name": "find_hitters", "arguments": {"position": "C"}}


def test_a_tools_error_is_a_result():
    connector = FakeConnector(**{"tools/call": {
        "content": [{"type": "text", "text": "No such hitter."}], "isError": True}})

    result = connect(connector).call_tool("look_up_hitter", {"hitter": "Nobody"})

    assert result == ToolResult(text="No such hitter.", data=None, is_error=True)


def refuse_connection(request: httpx2.Request) -> httpx2.Response:
    raise httpx2.ConnectError("Connection refused")


@pytest.mark.parametrize("answer, said", [
    (lambda _: httpx2.Response(404, text="Not found"), "404"),
    (lambda _: httpx2.Response(200, text="<html>A page</html>"), "MCP"),
    (lambda _: httpx2.Response(200, text='data: {"jsonrpc": "2.0", "id": 1, "error": '
                                         '{"code": -32602, "message": "Tool nope not found"}}'),
     "Tool nope not found"),
    (lambda _: httpx2.Response(200, text="data: {"), "MCP"),
    (lambda _: httpx2.Response(200, text='data: {"jsonrpc": "2.0", "id": 1}'), "MCP"),
    (FakeConnector(initialize={}), "calls itself None"),
    (FakeConnector(initialize={"serverInfo": {
        "name": f"roster-builder-{FAKE_CLUB.abbreviation.lower()}"}}), "no instructions"),
    (refuse_connection, "Connection refused")])
def test_it_says_why_a_request_got_no_result(answer, said):
    with pytest.raises(ConnectorError, match=said) as stopped:
        connect(answer)

    assert f"{LOCAL}/mcp" in str(stopped.value)
