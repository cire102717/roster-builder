"""What Briefs cost, and the limit on what a live run may spend."""

from dataclasses import dataclass
import json

from roster_pipeline.brief_client import MAX_ATTEMPTS
from roster_pipeline.brief_prompt import (
    MAX_FEEDBACK_BYTES,
    MAX_OUTPUT_TOKENS,
    SYSTEM_PROMPT,
    TOOL_SCHEMA,
    user_message,
)
from roster_pipeline.facts import FactSheet

# No run may be given a higher limit than this, so a slip of the keyboard can't cost hundreds. It
# covers the largest club's Briefs at their dearest.
MAX_RUN_USD = 25.0
# Tokens the API can add around the prompt and the tool, in the worst-case cost.
OVERHEAD_TOKENS = 2_000
# A typical attempt, for the dry run's estimate only: bytes to an input token, and output tokens.
TYPICAL_BYTES_PER_TOKEN = 3.5
TYPICAL_OUTPUT_TOKENS = 3_000


@dataclass(frozen=True)
class Prices:
    """A model's prices, in dollars per million tokens."""

    input: float
    output: float

    def cost(self, input_tokens: int, output_tokens: int) -> float:
        """What this many tokens cost, in dollars."""
        return (input_tokens * self.input + output_tokens * self.output) / 1_000_000

    def worst_case(self, fact_sheet: FactSheet) -> float:
        """More than one Brief can cost: every attempt used, every byte sent a token of its own,
        and every reply as long as allowed."""
        sent = _prompt_bytes(fact_sheet) + MAX_FEEDBACK_BYTES + OVERHEAD_TOKENS
        return MAX_ATTEMPTS * self.cost(sent, MAX_OUTPUT_TOKENS)

    def typical(self, fact_sheet: FactSheet) -> float:
        """Roughly what a Brief that passes first time costs."""
        return self.cost(round(_prompt_bytes(fact_sheet) / TYPICAL_BYTES_PER_TOKEN),
                         TYPICAL_OUTPUT_TOKENS)


def _prompt_bytes(fact_sheet: FactSheet) -> int:
    return len((SYSTEM_PROMPT + json.dumps(TOOL_SCHEMA) + user_message(fact_sheet)).encode())


class Budget:
    """What a run may spend. Nothing is started unless its worst case fits in what's left."""

    def __init__(self, max_usd: float, prices: Prices) -> None:
        self.max_usd = max_usd
        self.prices = prices
        self.spent = 0.0

    def allows(self, fact_sheet: FactSheet) -> bool:
        return self.covers(self.prices.worst_case(fact_sheet))

    def covers(self, usd: float) -> bool:
        return self.spent + usd <= self.max_usd

    def record(self, input_tokens: int, output_tokens: int) -> None:
        self.spent += self.prices.cost(input_tokens, output_tokens)

    def stop_message(self, fact_sheet: FactSheet) -> str:
        return (f"The next Brief could cost up to ${self.prices.worst_case(fact_sheet):.2f}, "
                f"which could pass the cost limit of ${self.max_usd:.2f}.")
