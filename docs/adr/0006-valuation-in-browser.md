# Surplus value is computed in the browser, from assumptions stored in the URL

The pipeline stops at projected WAR for each future season plus the contract facts. A pure TypeScript valuation module turns those into market value and surplus value. Inputs that depend on the next CBA (minimum salary, dollars per WAR, inflation, arbitration percentages and the discount rate) are unknown during the lockout. So they have to be adjustable, and changing one has to recalculate the board instantly. Assumptions live in the URL as typed search params, so a shared link reproduces the exact board.

## Considered options

- **Compute the dollar figures in the Python pipeline**: every assumption change would then need a refresh.

## Consequences

- Valuation logic lives in TypeScript, not Python, and is built test-first.
- The default assumptions are documented and justified on the methodology page.
- Free agents' break-even salary is computed the same way (ADR-0008).
