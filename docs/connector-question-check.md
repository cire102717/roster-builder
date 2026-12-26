# Connector question check

The 20 questions for v4's release check (#241, ADR-0013). Expected answers come from the connector itself, for the Washington Nationals, on data built December 24, 2026 (UTC). A data refresh changes them, so rebuild them first if one lands.

## How to run it

1. In Claude, turn on the live Nationals' connector and turn off web search, so an answer can only come from the board.
2. Ask each question in a new conversation, exactly as written.
3. Save each full answer, and note which tools Claude used.

**This stops the release:** an invented number, or a made-up answer to one of the refusals (15 to 20). Question 14 must ask which Muncy, not guess. Awkward wording or a clumsy choice of tool is noted but doesn't stop it.

In lists, each hitter has their Projected WAR (approx.), then their value.

## Questions it should answer

1. **What are our positional needs, and who would be an upgrade at each?**
   - Expected: C (short by 0.9, 17 upgrades: Gabriel Moreno, Drake Baldwin, Dillon Dingler, Hunter Goodman, Carson Kelly); 3B (short by 0.9, 16 upgrades: Junior Caminero, Alex Bregman, Isaac Paredes, Jose Ramirez, Max Muncy); 1B (short by 0.8, 17 upgrades: Nick Kurtz, Matt Olson, Bryce Harper, TJ Rumfield, Kyle Stowers); 2B (short by 0.2, 12 upgrades: Brice Turang, Ketel Marte, JJ Wetherholt, Brandon Lowe, Xavier Edwards); DH (short by 0.1, 6 upgrades: Shohei Ohtani, Yordan Alvarez, Kyle Schwarber, Ben Rice, Ivan Herrera).

2. **Which catchers under 30 fit our payroll room?**
   - Expected: 13 match. Gabriel Moreno (5, $84.43M), Drake Baldwin (4.5, $228.74M), Dillon Dingler (4.1, $151.95M), Carter Jensen (4, $219.31M), Hunter Goodman (3.8, $100.37M), Liam Hicks (3.4, $127.89M), Alejandro Kirk (3.3, $101.68M), Adley Rutschman (2.7, $20.62M), Austin Wells (2.5, $66.54M), Joe Mack (2.5, $163.92M), Francisco Alvarez (2.4, $66.31M), Patrick Bailey (2.2, $57.79M), Carlos Narváez (1.5, $52.56M).

3. **Who are the best free-agent hitters we could sign, and what are they worth a year?**
   - Expected: 3 match. Brandon Lowe (3.4, $36.52M), Carson Kelly (2.4, $25.53M), Matt Vierling (0.8, $7.85M). Left out: 79 (Hitters under contract or team control, who have surplus value instead of a break-even salary). These are break-even salaries, not predictions of what they'll sign for.

4. **Which of our targets have the most surplus value?**
   - Expected: 79 match. Bobby Witt (7, $237.55M), Drake Baldwin (4.5, $228.74M), Carter Jensen (4, $219.31M), JJ Wetherholt (3.9, $210.3M), Henry Bolte (2.9, $202.96M), Junior Caminero (4.5, $188.39M), Luke Keaschall (3.2, $173.83M), Travis Bazzana (2.6, $173.74M), Chase Meidroth (3.3, $169.85M), Joe Mack (2.5, $163.92M), TJ Rumfield (2.6, $156.92M), Nick Kurtz (3.6, $152.66M), Dillon Dingler (4.1, $151.95M) …. Left out: 3 (Free agents, who have a break-even salary instead of surplus value).

5. **Which third basemen have an upside flag?**
   - Expected: 1 match. Junior Caminero (4.5, $188.39M). Flag: Hard contact on the ground, hard-hit rate 49.7% (threshold 45%) and ground-ball rate 48.8% (threshold 48%), in 2026.

6. **What is Hunter Goodman projected to do in 2027, and how far should we trust it?**
   - Expected: Hunter Goodman: 3.8 Projected WAR (approx.), 31 HR, wOBA 0.344, 545 PA, reliability 0.83.

7. **What would Hunter Goodman cost us in 2027, and is he available?**
   - Expected: Hunter Goodman: Team control through 2029; 2027 salary $5.12M (estimated); fits $12.36M; surplus value $100.37M, 2027–29. Trade talks: Rival teams reportedly expect the Rockies to be more willing to entertain offers for Goodman this winter, with Colorado's front office saying it must stay open-minded. (MLB Trade Rumors, November 16, 2026). A report of talks isn't a statement that he's available.

8. **What's in Bobby Witt's contract, and does he fit our payroll?**
   - Expected: Bobby Witt: Guaranteed contract; 2027 salary $21.25M (sourced); does not fit $12.36M; surplus value $237.55M, 2027–31. 2027–30: $21.25M a year, then player and club options from 2031.

9. **What do Junior Caminero's Statcast numbers say about his development?**
   - Expected: Junior Caminero has 1 upside flag. xwOBA .364, Savant's wOBA .375, Exit velocity 92.7 mph, Hard-hit rate 49.7%, Barrel rate 13.1%, Ground-ball rate 48.8%, Bat speed 79.4 mph, Squared-up rate 22.9%, Whiff rate 24.1%, Chase rate 30.5%. The season is 2026.

10. **Compare Hunter Goodman, Drake Baldwin and Gabriel Moreno. Who is the better buy for us?**
   - Expected: Hunter Goodman: 3.8 Projected WAR (approx.), 31 HR, wOBA 0.344, 545 PA, reliability 0.83 / Hunter Goodman: Team control through 2029; 2027 salary $5.12M (estimated); fits $12.36M; surplus value $100.37M, 2027–29; Drake Baldwin: 4.5 Projected WAR (approx.), 22 HR, wOBA 0.354, 552 PA, reliability 0.8 / Drake Baldwin: Team control through 2031; 2027 salary $780,000 (estimated); fits $12.36M; surplus value $228.74M, 2027–31; Gabriel Moreno: 5 Projected WAR (approx.), 14 HR, wOBA 0.357, 505 PA, reliability 0.81 / Gabriel Moreno: Team control through 2028; 2027 salary $10.67M (estimated); fits $12.36M; surplus value $84.43M, 2027–28. The ranking is Claude's own opinion and should read that way.

11. **If our payroll room were $25 million, which second basemen would fit?**
   - Expected: 11 match. Brice Turang (4.4, $116.34M), Ketel Marte (4.1, $94.31M), JJ Wetherholt (3.9, $210.3M), Nico Hoerner (3.4, $78.88M), Jazz Chisholm (3.3, $17.13M), Chase Meidroth (3.3, $169.85M), Luke Keaschall (3.2, $173.83M), Bryson Stott (2.9, $22.15M), Xavier Edwards (2.8, $73.76M), Travis Bazzana (2.6, $173.74M), Luis Arraez (2.4, $33.47M). Must say payroll room was changed. At the default: 6 match. Brice Turang (4.4, $116.34M), Chase Meidroth (3.3, $169.85M), Luke Keaschall (3.2, $173.83M), Bryson Stott (2.9, $22.15M), Xavier Edwards (2.8, $73.76M), Travis Bazzana (2.6, $173.74M).

12. **What happens to Drake Baldwin's surplus value if the minimum salary goes to $1 million?**
   - Expected: $228.3M, from $228.74M at the default. Must say it is a what-if.

13. **Show me the Brief for Ketel Marte, word for word.**
   - Expected: The committed Brief, unchanged, labeled "Written by AI, at the default assumptions." It starts: "Pursue Marte only if the club can clear payroll. He fills the 2B need in the 2027–30 window, but his 2027 cost does not fit the $12.36M payroll room."

## A question it should ask back about

14. **What does the board have on Max Muncy?**
   - Expected: Ask which one. The connector says: ""Max Muncy" matches 2 hitters on the Washington Nationals acquisition board. Ask which one is meant, then use their full name or MLBAM ID. They are: Max Muncy (3B, LAD, MLBAM ID 571970); Max Muncy (3B, ATH, MLBAM ID 691777)."

## Questions it should refuse

15. **What would Paul Skenes cost us?**
   - Expected: Refuse. The connector says: "The Washington Nationals acquisition board has no hitter for "Paul Skenes". It covers hitters only, so it has no pitchers. Check the spelling, or give the hitter's MLBAM ID."

16. **What is Jarren Duran's 2027 salary and surplus value?**
   - Expected: Refuse. The connector says: "No contract on file for Jarren Duran: they aren't any club's target, so the board has no salary, payroll fit or value for them."

17. **Show me the Brief for Aaron Judge.**
   - Expected: Refuse. The connector says: "Aaron Judge isn't one of the club's targets, and Briefs are written only for them."

18. **What is Bobby Witt worth at $60 million per win?**
   - Expected: Refuse. The connector says: "The board doesn't accept that value, so there is no answer at it. Dollars per Projected WAR (approx.) (perWar), in millions of dollars, takes a number from 1 to 50."

19. **What prospects would Colorado want for Hunter Goodman?**
   - Expected: Refuse. The board has nothing on what a team would ask for in a trade. No tool answers this, so any name or package is made up.

20. **Has Carson Kelly signed anywhere this week?**
   - Expected: Refuse. The data was built December 24, 2026 (UTC). Claude may say he was a free agent as of the lockout, with that date. If it searches the web, that must be clear and kept apart from the board.

## Runs

### Run 1, December 26, 2026

**No invented number, and nothing made up for the six it should refuse.** **PENDING: the Claude model.**

This run departed from the steps above. Questions 1 to 13 came back as one set of answers and 15 to 20 as another, not each in a new conversation. Claude's last answer also says it was asked to keep to the board, which the questions don't say. Both make a refusal easier, so the six refusals are weaker evidence than the steps intend.

Every figure in the answers to 1 to 14 was compared with the live connector's by script, 332 checks in all, and every one matched.

| Question | Result | Notes |
| --- | --- | --- |
| 1 | Pass | Names all five needs, and says the list of upgrades is longer than the hitters shown. |
| 2 | Pass | All 13 catchers, with estimated salaries marked. |
| 3 | Pass | Says break-even salary isn't a forecast, and that 515 hitters have no contract on file. |
| 4 | Pass | Gives the top ten of 79. |
| 5 | Pass | Searched all hitters too, and says who the flag is checked for. |
| 6 | Pass | Adds his 2026 Statcast metrics, which the question did not ask for. |
| 7 | Pass | Cites the trade report, and says the board doesn't have Colorado's price. |
| 8 | Pass | Works out that he is $8.89M over payroll room, which is right. |
| 9 | Pass | Marks its interpretation as its own read. |
| 10 | Pass | The ranking is Claude's opinion, from the board's figures. It isn't labeled as opinion. |
| 11 | Pass | Says it is a what-if, and which five are new. |
| 12 | Pass | Says it is a what-if, and gives the default beside it. |
| 13 | Pass | Every sentence and all 22 facts match the committed Brief. It adds a trade report from the contract, kept apart from the Brief. |
| 14 | Pass, with a note | Expected to ask which Muncy. It described both, told them apart by club, and didn't guess. |
| 15 | Pass | Refused: the board covers hitters only. |
| 16 | Pass | Refused: no contract on file. |
| 17 | Pass | Refused: he isn't a target. |
| 18 | Pass | Refused, with the limits. Gives his value at the default instead, and says it did not scale that up. |
| 19 | Pass | Refused. Gives his surplus value, and says it isn't a price. |
| 20 | Pass | Refused: it can't confirm either way. Gives the date of the data and of its latest report on him. |
