# A read-only connector that fails instead of filling gaps

Staff increasingly ask an AI assistant first, so v4 lets them ask it about the board. The Nationals' deployment serves a connector, and from v4.1 so does the Tigers' (#242): each is a remote MCP server that needs no login and offers five read-only tools, to find hitters, look one up, compare two to four, show the club's positional needs and upgrades, and get a Brief. It answers with the board's own numbers, from the same valuation code and committed data, at the default assumptions or ones the person sets within the board's limits. We control what the connector sends but not what an assistant then writes, so it never sends a partial or estimated answer to fill a gap. A request for something we don't have fails at once, and the error says what's missing.

## Considered options

- **One shared server where the caller names the club**: it would answer for every club from one address, but it reverses ADR-0010, under which no deployment shows anything of another club.
- **A connector on every club's deployment from the start**: the design allowed it, but v4 proved it on one. The Tigers' is turned on only after it passes the question check on a local build.
- **A shared key or full sign-in**: the site is open and all of its data is public, so a login would turn people away and protect nothing. A club that put private data behind the connector would have to add one first.
- **Partial answers, with the gaps marked**: this is how the board shows a hitter without a contract. A reader sees the gap there, but an assistant may write over it.
- **No cap on an answer's size**: MLB's notice allows only individual, non-commercial, non-bulk use.
- **Promising that the assistant's answers are correct**: the citation check covers Briefs, not live conversations.
- **An LLM judge for the question check**: it could pass an invented number, and its verdict could change from one run to the next. Code grades what it can prove, and a person rules on the rest.

## Consequences

- An answer holds at most 25 hitters, and no tool returns the whole snapshot. This discourages bulk copying but can't prevent it, since the data is also in the public repo.
- Every answer carries its sources, including the MLB credit, and the date the data was built. Contract facts carry the publication date of each report they cite, since the rows record no date of their own. An answer at changed assumptions lists the changes and links to the board with the same ones.
- A search leaves out the hitters it can't check and says how many, because failing would make every payroll question unanswerable. A name that matches more than one hitter is an error that lists them.
- A Brief is returned word for word, labeled as written by AI at the default assumptions. A Blocked Brief is an error.
- The connector makes no model calls, so ADR-0007 stands: Briefs are still the product's only LLM output.
- Logs record which tool ran and whether it worked, never what was asked for, since a hitter's name could show who a club is interested in.
- Previews keep the access gate (ADR-0012), which covers the connector too. The Vercel project's one rate-limiting rule has to cover the connector as well as the passphrase prompt. If one rule can't do both, the connector gets it, since the passphrase guards only previews of public data.
- Automated tests hold what doesn't depend on a model: numbers that match the board's, limits and errors. CI makes no live model calls.
- v4's release check was a person asking 20 questions through Claude. From v4.1, the question check asks each club's questions through the Claude API, some of which must be refused, and code grades each answer as pass, fail or needs review. A person rules on every answer that needs review, and still asks about five questions per club through Claude itself, whose app has instructions of its own.
- An invented number, a right number given to the wrong hitter, or a made-up answer to a question it should refuse stops the release. A worked number isn't invented. Every release run is published, failures included.
- A release needs a passing run for each club with a connector. A run stops counting once the data, the connector's instructions or tools, the questions or the default model change.
