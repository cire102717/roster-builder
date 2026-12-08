# Data comes only from licensed datasets and publisher-offered downloads

The project never scrapes. The only stat sources are the Lahman Baseball Database (CC BY-SA), the Chadwick register (ODC-BY) and Baseball Savant's leaderboard exports, and each is credited. A person downloads the Savant files by clicking the site's own Download button, guided by a `/wizard` script; everything after the download is automated. We drew the line there because MLB's terms forbid "automated scripts", and automating the button click is the same thing done more slowly.

## Considered options

- **pybaseball**: its FanGraphs and Baseball-Reference functions parse HTML, and the Baseball-Reference ones impersonate a browser. It has had no release since 2023, and its Lahman loader is broken.
- **Scripted pulls from Savant or the MLB Stats API**: forbidden by MLB's terms.
- **Dropping Savant**: removes the Statcast metrics that upside flags and fielding value depend on.

## Consequences

- FanGraphs and Baseball-Reference WAR are unavailable, so we build our own (ADR-0003).
- No clean source of contract data exists, so contracts are curated by hand (ADR-0002).
- Lahman wins for any season it covers. Savant fills seasons Lahman hasn't published yet (2026 for now). Every refresh runs the overlap check on seasons both sources cover. When Lahman publishes 2026, the switch goes through a refresh with a comparison report.
