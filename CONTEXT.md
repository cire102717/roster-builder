# roster-builder

An offseason acquisition board for an MLB club. It ranks hitters the club could acquire by projected value against contract cost, and flags the ones the club's player development staff could make better.

## Language

### Club and stakeholders

**Club**:
The MLB organization a deployment is prepared for. To a deployment, every other MLB organization is a team.
_Avoid_: client, org, franchise

**Deployment**:
The site built for one club, which shows nothing of any other club.
_Avoid_: instance, tenant

**Access gate**:
The barrier in front of a preview deployment that requires a signed cookie, an invite link, a passphrase header, or entering the passphrase at the prompt before serving pages or assets. It is a light barrier against casual visits, spam, and search-engine indexing, not confidentiality, because the repository is public. Production deployments stay open.
_Avoid_: login, auth wall, paywall

**Club profile**:
A club's name, abbreviation and colors, and the facts about its situation that shape the board: a cited default for its payroll room with how it's read from the reports, and its competitive window. Each club has its own, and it's the only place that club is defined.
_Avoid_: config, settings

**Positional need**:
A position where the club's best 2027 Projected WAR (approx.) is below the median of regulars at that position.
_Avoid_: hole, gap

**Payroll room**:
What the club can add to its 2027 payroll. The club profile gives a cited default: what comes off its 2026 payroll, less the major-league contracts it agreed to before the lockout with players who weren't on its 2026 Opening Day payroll, at their guarantees, and adjusted for each raise or cut to a returning player's salary that one report gives both seasons of. The AGM can change it as an assumption.
_Avoid_: budget

**Payroll fit**:
Whether a hitter could be paid within payroll room: their 2027 salary, or a free agent's break-even salary, is at most payroll room. A break-even salary below the minimum salary counts as the minimum, the least they could be paid. A hitter without a contract never fits, nor does one who doesn't play 2027 under theirs, after a declined option or an opt-out. Each hitter is checked alone, not the shortlist's total. The comparison adds up its hitters' 2027 salaries, each counted the same way, against payroll room, and names any it leaves out for having none.
_Avoid_: affordable, budget fit

**Competitive window**:
The seasons the club expects to contend, as we read its public statements: a judgment recorded in the club profile with the reason for it and the reports it rests on.
_Avoid_: contention window

**AGM**:
The assistant general manager: the decision-maker who uses the board to reach a shortlist.
_Avoid_: GM, user

**Pro Scouting Director**:
The daily user who builds and annotates the list of targets.
_Avoid_: scout, user

**Hitting Coordinator**:
The player development stakeholder who owns the development focus areas.
_Avoid_: hitting coach, PD

### Players and the board

**Hitter**:
A non-pitcher evaluated on the board. Pitchers are out of scope.
_Avoid_: batter, position player

**Regular**:
A hitter with at least 250 PA in the latest season. A hitter with no line for it had none.
_Avoid_: everyday player, qualified hitter

**Pool**:
The hitters who meet the pool rules for a club, about 60–85: upgrades at its positional needs, and flagged regulars at any position. Each club has its own, worked out from the snapshot and kept in the club's folder with the positional needs it rests on. Each target either has a contract on file or is a free agent.
_Avoid_: target pool, universe, candidates

**Pool rules**:
The written criteria for the pool: a regular, not on the club or signed overseas for 2027, and either an upgrade at a positional need or carrying an upside flag.

**Upgrade**:
A hitter who projects at least the upgrade margin, 1.0 Projected WAR (approx.), above the club's best at their position in 2027.

**Target**:
A hitter in the pool.
_Avoid_: candidate, prospect

**Board**:
The ranked view of the pool, which can be widened to all hitters. Each hitter with a contract shows their surplus value, or their break-even salary as a free agent. A hitter without one shows "no contract on file" instead, never a blank or a zero.
_Avoid_: dashboard, leaderboard, table

**Needs guide**:
The summary that opens the board: for each positional need, how far short the club is, how many targets fit payroll room, and the targets with a reported path to acquire them — free agents and targets with a trade report — or "None reported" when a need has neither.
_Avoid_: best available, availability

**Player card**:
The panel beside the board, or under it on a narrow screen, that shows the selected hitter in detail: their contract and its surplus breakdown, season by season, or a free agent's break-even salary; the projection, its reliability and the runs behind Projected WAR (approx.), with the projection ranked in percentiles among regulars; and their last five seasons with the trend.
_Avoid_: detail panel, profile

**Shortlist**:
The roughly 20 targets the AGM narrows the board down to.
_Avoid_: watchlist, short list

**Comparison**:
Two to four hitters shown side by side, with their trends.
_Avoid_: compare view, head-to-head

**Trend**:
A hitter's last five seasons followed by the projection.

**Five-minute test**:
The product's success measure: the AGM goes from all hitters to a shortlist to a comparison in under five minutes.

**Connector**:
A read-only way to ask the board questions from an AI assistant. It gives the board's own numbers with their sources, or an error, never an estimate to fill a gap.
_Avoid_: chatbot, plugin, integration

**Question check**:
The check, before a release, of what an AI assistant writes when it answers from a club's connector. It asks a set of questions, some of which the assistant must refuse. An invented number or a made-up answer stops the release.
_Avoid_: eval, benchmark

**Question**:
One case in the question check: what the assistant is asked about one club, with the result expected of it.
_Avoid_: prompt, test case

**Recorded run**:
One pass through the question check for one club, saved with what the assistant was told, each answer and the connector results it rests on, so it can be graded again without asking an assistant.
_Avoid_: transcript, log

**Worked number**:
A number an assistant got by adding or subtracting two of the board's numbers, either both shown beside it or both shown earlier in the answer for the specific hitters named (or as two shown hitter counts). It counts as grounded in the board, not invented.
_Avoid_: derived number, calculated number

### Contracts and value

**Contract**:
What a target is owed for each remaining season, including options and each season's contract status, with a cited source. It also records the target's team as of the lockout.
_Avoid_: deal

**Contract status**:
How a season's salary is set: pre-arbitration, arbitration year 1–3, guaranteed, or option year.

**Contract row**:
The hand-curated record of one target's contract: their team as of the lockout, and whether they're a free agent, under team control or on a guaranteed contract, with the reports behind each. A hitter who signed overseas for 2027 has one too, which keeps them out of every pool. Claude drafts it, and a person checks it before it merges.
_Avoid_: contract entry, contract record

**Trade report**:
The hand-curated, cited record that current-offseason public reporting describes a target's team as open to trading them, shopping them, or listening on offers. Holds a one-sentence summary and its citations, for targets under contract only. Never claims a hitter is guaranteed to move, and having no report never means a team won't listen.
_Avoid_: available, availability, gettable, trade candidate, rumor

**Team control**:
The seasons before a hitter can become a free agent, when their salary is set by the pre-arbitration and arbitration rules. Its last three seasons are arbitration years 1–3.
_Avoid_: club control, years of control, service time

**Estimated team control**:
Team control worked out from a hitter's debut year because no report states it. Always badged as estimated.

**Free agent**:
A hitter with no contract for 2027. A free agent has a break-even salary instead of surplus value.
_Avoid_: FA, unsigned player

**Break-even salary**:
The highest yearly salary at which a free agent's surplus value is zero over the assumed contract length.
_Avoid_: max offer, fair salary, projected contract

**Sourced salary**:
A salary taken from a cited public report. For a guaranteed contract, its average annual value.
_Avoid_: actual salary

**Estimated salary**:
A salary derived by rule: the minimum salary for pre-arbitration seasons, and 12, 19 or 32% of market value for arbitration years 1, 2 and 3, never below the minimum salary.
_Avoid_: projected salary

**Option rule**:
The assumption for whether an option is exercised: a club option when market value exceeds the option price minus the buyout, a player option when the option salary exceeds market value. A mutual option is always declined, a vesting option counts as a club option, and an opt-out counts as a player option on the next season.

**Market value**:
What a season of projected WAR is worth at that season's assumed dollars per WAR, never less than zero.
_Avoid_: worth, fair value

**Surplus value**:
Market value minus salary, summed over the valuation horizon. It isn't a trade price: a hitter's team would want about as much back in a trade, and a ranking by surplus value leaves that cost out.
_Avoid_: value (alone), excess value, trade value

**Valuation horizon**:
The seasons that surplus value covers: through the end of the contract or of team control, at most six. For a free agent, the assumed contract length.
_Avoid_: control window

**Assumptions**:
The adjustable inputs that depend on the next CBA: minimum salary, dollars per WAR, salary inflation, arbitration percentages and discount rate, plus the assumed contract length for free agents and the club's payroll room. Each defaults to the expired CBA's last figure or a cited public estimate, or is labeled a judgment. The AGM changes them on the board's assumptions panel, within the range each accepts. The link keeps any that differ from the default, and the board and the comparison both say when one does.
_Avoid_: settings, parameters

### Projections

**Marcel**:
The projection method published by Tom Tango, used exactly as published.
_Avoid_: the model, projection system

**Projection**:
Marcel's forecast of a hitter's 2027 season. Later seasons repeat Marcel's age adjustment with playing time held constant.
_Avoid_: forecast, prediction

**Reliability**:
Marcel's own measure of how much a projection rests on the hitter's history rather than the league average. Low reliability is badged.
_Avoid_: confidence

**Projected WAR (approx.)**:
Our approximation of wins above replacement for a projected season, built from batting runs, fielding and baserunning run value, a positional adjustment and replacement level. Always labeled approximate.
_Avoid_: WAR (alone), fWAR, bWAR

**Primary position**:
The position a hitter played most in the latest season, by outs in the field. A hitter whose time in the field comes to under half their games is a DH.

**Positional adjustment**:
The runs a full season at a position is worth against the average position, scaled to a hitter's projected PA. The standard values are used.

**Replacement level**:
What a player a club can always find for the minimum salary would produce: 20 runs below average for every 600 PA.

**Framing factor**:
What a run of a catcher's framing from before the ABS challenge system counts for in their fielding: the standard deviation of catchers' framing runs since ABS over their standard deviation before it. Each build works it out again.
_Avoid_: framing discount, ABS adjustment

**Percentile**:
Where a value in a hitter's projection ranks among the regulars' projections: the share of regulars whose value is worse, with equal values counting half, from 0 to 100. Values are compared as the player card shows them, so two that look the same are equal. Higher is always better, so for K%, where a lower value is better, worse means higher. A DH's fielding isn't ranked, and DHs aren't counted among fielders.
_Avoid_: rank, percentile rank

**Runs per win**:
How many runs make one win in a season's run environment, by Tango's formula.

**League context**:
A season's league totals and run environment, with the linear weights derived from them.

**Linear weights**:
Each batting event's run value in a season: what one more of it is worth in runs, derived from that season's league context. Always our own, never published ones.
_Avoid_: wOBA constants

**wOBA**:
Weighted on-base average: a hitter's events, each times its wOBA weight, over AB + BB − IBB + SF + HBP. A projection's wOBA uses the latest season's weights.

**wOBA weights**:
Each event's linear weight relative to an out, times the season's wOBA scale. The scale puts league wOBA on the scale of league OBP.

**Backtest**:
Projecting a past season from the seasons before it and scoring the result against what happened.

**Baseline**:
A deliberately simple projection that Marcel must beat in the backtest.

### Development

**Upside flag**:
One of two rule-based markers that a regular's underlying metrics run ahead of their results—xwOBA ahead of wOBA, or hard contact on the ground—shown with the facts that triggered it. Thresholds live in configuration and are calibrated on the latest season's regulars rather than backtest outcomes.
_Avoid_: upside signal, upside score, breakout, sleeper

**Flag backtest**:
Checking whether regulars flagged on the prior season's data beat their Marcel projection for the latest season more often than unflagged regulars. Its hit rate is published openly on the methodology page whatever it turns out to be.
_Avoid_: flag validation, signal test

**Development focus area**:
One of two or three specific, cited parts of a target's game—grounded in snapshot facts—that the club's player development staff could improve.
_Avoid_: weakness, development plan

### The Brief

**Brief**:
The Acquisition & Development Brief: a printable one-page summary of one target for one club, written ahead of time offline by an LLM and reviewed before it ships. Tailored to the club's positional needs, competitive window, and default payroll room at the default assumptions, with every number citing a fact.
_Avoid_: report, one-pager, summary, scouting report

**Fact**:
A single value from the snapshot, default valuation, or club profile, with a deterministic ID, that a Brief may cite.
_Avoid_: data point, stat

**Claim**:
A statement in a Brief, together with the facts it cites.

**Citation check**:
The deterministic check that every number in a Brief matches a fact it cites, every cited fact ID exists, and no raw markup or other club's name appears.
_Avoid_: validation, guardrail

**Blocked Brief**:
A Brief that failed the citation check after one retry. It is recorded with no prose, never shown (replaced by a plain notice), and counted on the methodology page.

### Verified analysis

**Acquisition Plan**:
A printable multi-hitter acquisition package for one club, built offline through the club's connector inside the agent harness and reviewed before it ships. It combines two to four targets across positional needs within payroll room, stress-tested across named CBA scenarios, with every number checked against tool results.
_Avoid_: deal package, roster scenario, recommendation memo, plan report

**CBA scenario**:
One named set of assumptions (such as dollars per WAR at $8M, $10M, and $12M) used to stress-test an Acquisition Plan against how the next CBA could land.
_Avoid_: sensitivity preset, stress-test case, simulation

**Agent harness**:
The bounded execution loop that drives a model through a club's connector on multi-step tasks, enforcing tool rules, turn and cost limits, and the runtime verifier before returning an answer.
_Avoid_: orchestrator, chain, agent framework, wrapper

**Runtime verifier**:
The deterministic check inside the agent harness that inspects a draft answer or Acquisition Plan against the tool results collected so far, returning exact rule violations so the model can correct itself within its retry limit instead of shipping ungrounded numbers or broken constraints.
_Avoid_: guardrail, LLM judge, critic, post-processor

**Trace**:
The saved, step-by-step record of one agent harness run: every turn, tool call, tool result, runtime verifier catch, self-correction attempt, and cost. Unlike a recorded run of the question check, a trace captures the mid-flight repair loop for a single task so it can be inspected on the site and re-verified without calling a model.
_Avoid_: log, transcript, debug dump

**Blocked Plan**:
An Acquisition Plan whose final draft still fails the runtime verifier after the agent harness exhausts its retry limit. It is recorded with its trace and no prose, never shown as advice (replaced by a plain notice), and counted on the methodology page.
_Avoid_: failed plan, error state

**Model comparison**:
A side-by-side run of the same questions or Acquisition Plan tasks across two or more models (such as a smaller verified model against an unverified frontier model), reporting pass rate, verifier recovery rate, refusal accuracy, latency, token usage, and cost.
_Avoid_: benchmark, leaderboard, bake-off

### Data

**Snapshot**:
The derived dataset the board serves, built from the sources at one point in time. It's the same for every club.
_Avoid_: dataset, database, dump

**Provenance manifest**:
The record that accompanies a snapshot: which source files it was built from, by which version of the pipeline, when, and which players couldn't be matched.
_Avoid_: metadata

**Refresh**:
Rebuilding the snapshot from updated sources, reviewed as a change before it ships.
_Avoid_: update, reload, sync

**Overlap check**:
A comparison of Lahman and Savant counting stats for seasons both sources cover. A refresh fails if they disagree beyond a tolerance.

**Contract check**:
The check that every contract row is well formed, cites its sources and is for some club's target, and that every club's target has a row. The build runs it, and so does CI.

**Trade-report check**:
The check that every trade report is well formed, cites permitted current-offseason reports, names some club's target who is under contract (not a free agent), and matches the committed snapshot. The build runs it, and so does CI.

**Unmatched player**:
A player whose IDs can't be linked across sources. Listed in the provenance manifest, never dropped silently.

### Feedback

**Persona review**:
Feedback from an LLM playing one of the three stakeholders. Always labeled as simulated.
_Avoid_: user test

**Real feedback**:
Feedback from an actual person. Always labeled as real.
