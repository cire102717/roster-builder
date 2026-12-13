# Requirements: the offseason acquisition board

**For:** the AGM. **Status:** draft for review.

## Context

The 2022–26 CBA has expired, and the league is in a lockout. Signings and trades are frozen, and the rules for 2027 (minimum salary, arbitration, possibly a payroll limit) won't be known until a new agreement is reached. When the lockout lifts, clubs will move fast. The Nationals should have their list of hitter targets built, valued and argued before then.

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
- **Projections earn their place.** Marcel is backtested against simple baselines every time the data changes, and it has to beat them. The upside flags are backtested too, and their hit rate is published even if it's modest.

## Scope

**v1: projections.** Every hitter's 2027 projection and its reliability, the backtest, the board, and a live site.

**v2: value.** The pool, contracts, surplus value, break-even salary for free agents, filters, the assumptions panel, player cards, trends and the comparison view. In v2 the pool is hitters with at least 250 PA in 2026 who aren't on the club and project at least a win better than the club's best at a position it needs.

**v3: development.** Upside flags on the board, with flagged hitters added to the pool in a reviewed data refresh. Development focus areas, and the Acquisition & Development Brief: one printable page per target that also states what it can't tell you.

**Out of scope:**
- Pitchers.
- Private club data: biomechanics, workload, medicals, scouting reports. The Brief states plainly that it doesn't have these.
- Any data that would have to be scraped.
- Hitters under 250 PA in 2026, including those who missed time injured. They appear in the all-hitters view, without surplus value. This is a known limitation.

## Challenges

- **Licensing.** We use only openly licensed data and files the publisher offers for download. MLB's terms forbid automated collection, so a person downloads the Savant files by hand. Every source is credited on a Data & Sources page.
- **Contract data.** No clean public source exists, so contracts are curated by hand for the pool only, and every row is cited and reviewed. Free agents have no contract during the lockout, so the board shows what each one is worth per year rather than guessing what they'll sign for.
- **Lockout uncertainty.** Every number that depends on the next CBA is an adjustable assumption, defaulting to 2026 values. Changing one recalculates the board instantly, and a shared link carries the assumptions with it.
- **Keeping the AI honest.** The Brief can only state numbers it can cite, and it's checked before anyone sees it. If it fails twice, it's blocked rather than shown.
- **Cost.** The Brief is the only part that costs money to run. Its total cost has a fixed ceiling and a hard monthly cap.

## Risks

| Risk | Mitigation |
| --- | --- |
| The new CBA lands far from the 2026 defaults | The assumptions panel absorbs it. We update the defaults and log the change. |
| A contract figure is wrong | Every row links to its source and is reviewed before release. Estimated figures are labeled as estimates. |
| Marcel is weaker than commercial projection systems | It's a transparent floor and is backtested in the open. Any change to the method is logged with before-and-after results. |
| The upside flags turn out not to predict much | We publish the hit rate either way and tune the thresholds in the open. |
| 2026 stats change when Lahman publishes them | Each refresh compares the two sources. The switch to Lahman goes through review with a comparison report. |
| The free hosting tier pauses the site | The Brief's daily cap keeps usage within limits. Feedback rounds run on production releases. |

## Iteration log

Every round of feedback, and what changed because of it, is recorded in [`CHANGELOG.md`](../CHANGELOG.md). Simulated persona reviews and real feedback are labeled separately.

---

*Non-commercial; not affiliated with MLB or the Washington Nationals.*
