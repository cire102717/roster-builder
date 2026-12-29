# A narrow provider-agnostic model runner seam supports cross-model verification comparisons

ADR-0007 and ADR-0013 built the Brief generator and question check directly around Anthropic's SDK (`claude_api.py`, `connector_asking.py`) and compared no other models. In v5 (#286), a central question is whether a deterministic runtime verifier inside the agent harness allows a faster, cheaper model — or a model from a second provider — to match or beat an unverified frontier model on numeric fidelity, refusal accuracy, latency, and dollar cost.

So v5 introduces a small `ModelRunner` interface in `pipeline/` at the model-call seam: one method taking normalized messages, tool declarations, system instructions, and output limits, and returning a normalized turn (`text`, `tool_calls`, `stop_reason`, `usage`, `latency_ms`, `model_echo`). Two real adapters will satisfy the interface:

1. **Anthropic adapter:** covers Claude Opus, Sonnet, and Haiku tiers through the existing pinned `anthropic` SDK.
2. **OpenAI adapter:** calls the OpenAI Responses API over direct HTTPS using the already-installed `httpx2` client, adding zero new runtime dependencies.

Both adapters preserve the security and cost controls established across `claude_api.py`, `cli.py`, `connector_asking.py`, and `generate.py`: API keys are entered at a hidden interactive prompt on each local run, relevant provider environment variables (`ANTHROPIC_*`, `OPENAI_*`) are refused so no key sits in the environment, redirects and ambient proxy or certificate overrides (`trust_env=False`) are disabled, live calls are refused in CI, and every turn is gated upfront by worst-case cost against the run's dollar cap.

## Considered options

- **Compare Claude tiers only (Opus vs. Sonnet vs. Haiku) without a second provider:** simpler and requires no protocol translation, but leaves the harness seam single-adapter and cannot answer cross-provider portability or cost questions.
- **Add a pinned `openai` SDK or a multi-provider gateway library such as LiteLLM:** introduces extra dependencies and lockfile churn when direct HTTPS over the already-installed `httpx2` client is small, auditable, and reuses the exact hardened transport settings already in place.
- **Keep Anthropic-only in `connector_asking.py` and write a separate script for OpenAI:** duplicates turn loops, cost caps, retry rules, and trace recording, making side-by-side model comparisons unreliable.

## Consequences

- **Updates ADR-0007:** Brief generation remains on its designated Claude model (`claude-sonnet-5-6`) unless changed explicitly; adding `ModelRunner` does not alter how Briefs are produced or checked.
- **Updates ADR-0013:** `eval-connector` will be able to run model comparisons across both Anthropic and OpenAI models, rather than calling the Claude API alone. Only the designated default model approves a club's connector release unless updated explicitly; comparison runs across other models are recorded side by side without weakening the release gate.
- **Two real adapters prove the seam:** `AgentHarness`, `eval-connector`, and `generate-plans` will depend only on `ModelRunner`, never on Anthropic- or OpenAI-specific response objects.
- **Provider pricing and model echo checks stay explicit:** each supported model's token pricing is recorded with its read date, and every response is checked against the requested model identifier so billed usage and published model comparisons cannot silently attribute one model's output to another.
- **Zero CI model calls:** CI will test both adapters against recorded HTTP and wire fixtures and replay saved `Trace` files through the runtime verifier with no API keys.
