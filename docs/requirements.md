# Requirements: the offseason acquisition board

**For:** the AGM. **Status:** draft for review.

## Context

The 2022–26 CBA has expired, and the league is in a lockout. Signings and trades are frozen, and the rules for 2027 (minimum salary, arbitration, possibly a payroll limit) won't be known until a new agreement is reached. When the lockout lifts, clubs will move fast. A club should have its list of hitter targets built, valued and argued before then.

The question this board answers: **which hitters can we acquire at a fair cost who our player development staff can make better?**

## Who it's for

| Stakeholder | What they need to get done |
| --- | --- |
| **AGM** (decision-maker) | Get from every hitter in the league to a ranked shortlist of about 20, with contract and surplus value, and compare any 2–4 side by side. Quickly, and with numbers they can defend in a meeting. |
| **Pro Scouting Director** (daily user) | Dig into one target: five-season trends, the projection and how reliable it is, the contract and where each figure came from. |
| **Hitting Coordinator** (player development) | See which targets have underlying skills that run ahead of their results, and what specifically player development would work on. |

## How we'll know it works

- **The five-minute test.** The AGM goes from all hitters to a shortlist of 20 to a side-by-side comparison in under five minutes. We time it in every round of feedback.
- **No uncited numbers.** Every salary is marked sourced (with a link) or estimated (with the rule). Every number in a Brief cites the fact it came from, and a Brief that fails that check isn't shown. We publish how many Briefs were blocked.
- **The connector doesn't make things up.** Before a release, the question check asks Claude 25 questions through each club's connector, some of which it must refuse. Code grades each answer against the board's numbers, and a person rules on what it can't settle. An invented number, or a made-up answer to one it should refuse, stops the release. Every run is published.
- **Multi-step analysis self-corrects or blocks.** In v5, an offline agent harness runs multi-hitter Acquisition Plans and verified Q&A through each club's connector with a deterministic runtime verifier inside the loop. Any violation triggers a bounded retry; a plan that still fails is committed as a Blocked Plan and never shown. Every trace and model comparison is published, failures included.
- **Projections earn their place.** Marcel is backtested against simple baselines every time the data changes, and it has to beat them. The upside flags run through a flag backtest too, and their hit rate is published even if it's modest.

## Scope

**v1: projections.** Every hitter's 2027 projection and its reliability, the backtest, the board, and a live site.

**v2: value.** The pool, contracts, surplus value, break-even salary for free agents, filters, the assumptions panel, player cards, trends and the comparison view. In v2 the pool is hitters with at least 250 PA in 2026 who aren't on the club and project at least a win better than the club's best at a position it needs.

**v3: development.** Statcast metrics and two upside flags on the board (calibrated on 2026 regulars rather than backtest outcomes), with flagged regulars added to each club's pool in a reviewed refresh alongside their contract rows. Development focus areas, and the Acquisition & Development Brief: one printable page per target tailored to the club, written offline by Claude and committed in a reviewed `data:` PR behind a build-time flag, stating what it can't tell you. An access gate in Vercel Routing Middleware for previews, with live sites open to everyone.

**v4: the connector.** A read-only way to ask the board questions from an AI assistant. The Nationals' site had the first, and from v4.1 each club's site has its own. It needs no login. Five tools find hitters, look one up, compare two to four, show the club's needs and give a Brief, from the board's own numbers and at any assumptions the board accepts. An answer holds at most 25 hitters. A request for something the board lacks fails and says what's missing. A setup page gives the address, the steps for Claude, questions to try and what the connector can't answer.

**v5: the agent harness.** An offline, provider-agnostic agent harness in `pipeline/` that drives each club's connector across multi-step workflows with a deterministic runtime verifier inside the loop (ADR-0014, ADR-0015). It tightens deterministic question-check grading so at most 3 of 25 answers require human ruling, adds Anthropic and OpenAI model adapters behind a shared interface, runs side-by-side model comparisons (comparing unverified frontier models against verified frontier, smaller, and second-provider models), and produces two contrasting, printable Acquisition Plans per club — one led by the club's widest positional needs and one led by upside-flagged targets — each stress-tested across three CBA scenarios (`$8M`, `$10M`, and `$12M` per WAR). Committed per-club plans and step-by-step traces ship behind a build-time flag (default off) on the plans and methodology pages, keeping live deployments at zero runtime model calls.

**Out of scope:**
- Pitchers.
- Private club data: biomechanics, workload, medicals, scouting reports. Briefs and Acquisition Plans state plainly that they don't have these.
- Any data that would have to be scraped.
- A chatbot, live agent endpoint, bring-your-own-key runner, or any runtime model call on the deployed site. The connector answers an assistant the person already uses, and the agent harness runs offline.
- Third-party agent orchestration frameworks and LLM-as-a-judge verifiers.
- Logins, and saving anything through the connector.
- Hitters under 250 PA in 2026, including those who missed time injured. They appear in the all-hitters view, without surplus value. This is a known limitation.

## Challenges

- **Licensing.** We use only openly licensed data and files the publisher offers for download. MLB's terms forbid automated collection, so a person downloads the Savant files by hand. Every source is credited on a Data & Sources page.
- **Contract data.** No clean public source exists, so contracts are curated by hand for the pool only, and every row is cited and reviewed. Free agents have no contract during the lockout, so the board shows what each one is worth per year rather than guessing what they'll sign for.
- **Lockout uncertainty.** Every number that depends on the next CBA is an adjustable assumption, defaulting to 2026 values. Changing one recalculates the board instantly, and a shared link carries the assumptions with it.
- **Keeping the AI honest.** Every Brief is generated offline, can only state numbers it can cite from a deterministic fact sheet, and is put through the citation check before merging. If it fails twice, a Blocked Brief is committed with no prose and never shown. In v5, multi-step Acquisition Plans and verified Q&A run offline inside the agent harness with a deterministic runtime verifier inside the loop; any violation triggers a bounded retry, and a plan that still fails is committed as a Blocked Plan with its full trace and never shown.
- **An assistant we don't control.** The connector controls what it sends, not what the assistant then writes. So it never sends a partial or estimated answer, every answer carries its sources and a link to check it, and the setup page says the assistant's wording isn't checked.
- **Cost.** Offline generation and evaluation commands (`generate-briefs`, `eval-briefs --live`, `generate-plans`, and live `eval-connector` runs) are the only parts that cost money to run. The live deployments make zero model calls. Offline commands require API keys typed at a hidden prompt per run, enforce hard per-run limits (`--max-cost-usd`, `--max-briefs` for Briefs, and turn and retry caps in the agent harness), and run inside provider workspaces with monthly spend caps (about $20 a month for Claude).
- **Preview access gate.** Preview deployments sit behind an access gate in Vercel Routing Middleware with `robots.txt`, `noindex`, and edge rate limiting—a light barrier against casual visits, spam, and indexing, not confidentiality, since the repository is public. Production deployments stay open to everyone.

## Risks

| Risk | Mitigation |
| --- | --- |
| The new CBA lands far from the 2026 defaults | The assumptions panel absorbs it. We update the defaults and log the change. |
| A contract figure is wrong | Every row links to its source and is reviewed before release. Estimated figures are labeled as estimates. |
| Marcel is weaker than commercial projection systems | It's a transparent floor and is backtested in the open. Any change to the method is logged with before-and-after results. |
| The upside flags turn out not to predict much | We publish the flag backtest hit rate either way; thresholds are calibrated on 2026 regulars rather than backtest outcomes. |
| 2026 stats change when Lahman publishes them | Each refresh compares the two sources. The switch to Lahman goes through review with a comparison report. |
| An assistant fills a gap with an invented number | The connector fails with what's missing instead of a partial answer, and tells the assistant not to fill gaps. The question check before each release looks for it. |
| A multi-step agent run drifts, loops, or ships ungrounded plan math | The agent harness enforces tool allowlists, duplicate-call loop guards, context compaction, hard turn, retry, and dollar limits, and a deterministic runtime verifier inside the loop; any plan that still fails is committed as a Blocked Plan with its full trace and never shown as advice. |
| Heavy use of the connector takes the site down | Vercel limits each address to 120 requests a minute, and no answer holds more than 25 hitters. |
| The free hosting tier pauses the site | Pre-generated Briefs and Acquisition Plans trigger zero runtime model calls. Production sites stay open (accepting crawler, casual-visit, and bot traffic on the free tier), while `robots.txt` asks crawlers to stay away and previews stay behind the access gate and Vercel Firewall rate limiting. Feedback rounds run on production releases. |

## Iteration log

Every round of feedback, and what changed because of it, is recorded in [`CHANGELOG.md`](../CHANGELOG.md). Simulated persona reviews and real feedback are labeled separately.

---

*Non-commercial; not affiliated with MLB or any MLB club.*
