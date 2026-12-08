# Briefs cite facts and fail closed

The Brief is the product's only LLM output, and one invented number put in front of the AGM would cost the whole board its credibility. So the app builds a sheet of facts with IDs, the model returns structured claims that cite fact IDs, and a deterministic validator checks that every number in the prose matches a fact it cites. A failing Brief gets one retry and is then blocked, never shown. Output is rendered as plain text. The model is Claude Sonnet 5.5 on Amazon Bedrock, called through the Converse API without LangChain. For a single grounded, structured call, a framework adds dependencies and hides the parts worth showing.

## Considered options

- **Grounding by prompt only**: nothing enforces it.
- **A template the LLM fills with connecting prose only**: safe, but the result adds little.
- **LangChain on top of Bedrock**, or **the Anthropic API directly**: the first adds a layer with no benefit here. The second is simpler but gives up the AWS integration.

## Consequences

- A Brief takes only a player ID, so each snapshot has a finite set of possible Briefs. A cache that never evicts, keyed by player plus prompt and schema versions, and a daily cap on new Briefs put a fixed ceiling on cost.
- Only production can reach Bedrock, through an OIDC role with no AWS keys. The Brief therefore ships behind a flag until it's verified there.
- CI uses recorded model responses only, never live calls. An offline evaluation over about 15 hitters runs before every prompt change.
