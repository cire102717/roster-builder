"""The second way to call the live Brief model: Claude through Amazon Bedrock's Converse API and a
local AWS profile (ADR-0007). `live_model.py` has what it shares with the Claude API."""

from collections.abc import Callable, Sequence
import os
import time

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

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
    describe,
    read_draft,
    send_when_free,
    user_message,
)

# The US inference profile, called from REGION. scripts/connect-bedrock.sh reads both lines.
MODEL_ID = "us.anthropic.claude-sonnet-5-6"
REGION = "us-east-1"
# For MODEL_ID in REGION, standard tier, from AWS's public price list
# (pricing.us-east-1.amazonaws.com, AmazonBedrockFoundationModels), read 2026-12-25.
PRICES = Prices(input=2.20, output=11.00)

# Errors that mean the request was turned away before the model ran.
BUSY = {"ThrottlingException", "ServiceUnavailableException", "ModelNotReadyException"}


def build_request(fact_sheet: FactSheet, retry_feedback: Sequence[str] | None = None) -> dict:
    """The Converse request for one attempt at `fact_sheet`'s Brief."""
    return {
        "modelId": MODEL_ID,
        "system": [{"text": SYSTEM_PROMPT}],
        "messages": [{"role": "user",
                      "content": [{"text": user_message(fact_sheet, retry_feedback)}]}],
        "inferenceConfig": {"maxTokens": MAX_OUTPUT_TOKENS},
        "toolConfig": {
            "tools": [{"toolSpec": {"name": TOOL_NAME, "description": TOOL_DESCRIPTION,
                                    "strict": True, "inputSchema": {"json": TOOL_SCHEMA}}}],
            "toolChoice": {"auto": {}},
        },
    }


class BedrockConverseClient:
    """The `BriefModelClient` that calls Bedrock, through a boto3 `bedrock-runtime` client."""

    model_id = MODEL_ID

    def __init__(self, runtime, *, sleep: Callable[[float], None] = time.sleep) -> None:
        self._runtime = runtime
        self._sleep = sleep

    def generate(self, fact_sheet: FactSheet, *,
                 retry_feedback: Sequence[str] | None = None) -> ModelResponse:
        request = build_request(fact_sheet, retry_feedback)
        reply = send_when_free(
            lambda: self._runtime.converse(**request), errors=(ClientError, BotoCoreError),
            is_busy=lambda error: (isinstance(error, ClientError)
                                   and error.response["Error"]["Code"] in BUSY),
            sleep=self._sleep)
        calls = [block["toolUse"] for block in reply["output"]["message"]["content"]
                 if "toolUse" in block]
        draft, problem = read_draft(reply["stopReason"], [call["input"] for call in calls
                                                          if call["name"] == TOOL_NAME])
        usage = reply["usage"]
        return ModelResponse(draft=draft, model_id=MODEL_ID, input_tokens=usage["inputTokens"],
                             output_tokens=usage["outputTokens"], raw_error=problem)


def connect() -> BedrockConverseClient:
    """A client signed in with the local AWS profile that AWS_PROFILE names."""
    profile = os.environ.get("AWS_PROFILE")
    if not profile:
        raise ModelUnavailable("Set AWS_PROFILE to your local AWS profile. "
                               "scripts/connect-bedrock.sh sets one up.")
    if os.environ.get("AWS_BEARER_TOKEN_BEDROCK"):
        raise ModelUnavailable("AWS_BEARER_TOKEN_BEDROCK is set, and would be used instead of "
                               "the profile. Unset it.")
    try:
        session = boto3.Session(profile_name=profile, region_name=REGION)
        # One try for each request: a retry after a timeout could be billed twice unseen.
        return BedrockConverseClient(session.client("bedrock-runtime", config=Config(
            read_timeout=TIMEOUT_SECONDS, retries={"total_max_attempts": 1})))
    except BotoCoreError as error:
        raise ModelUnavailable(describe(error)) from None
