# Contributing to botdetect-js

Contributions that improve detection accuracy, reduce false positives, or add new research-backed signals are very welcome!

## Adding a New Detection Signal

1. Open `dist/botdetect.js` (and keep `src/` aligned for TypeScript users).
2. Add an entry to `SIGNAL_DEFINITIONS` with:
   - `id`: unique camelCase identifier
   - `category`: `'automation' | 'cdp' | 'stealth' | 'graphics' | 'environment' | 'behavior' | 'trap'`
   - `severity`: `'low' | 'medium' | 'high' | 'critical'`
   - `weight`: numeric score contribution (be conservative for noisy heuristics!)
   - `description`: concise explanation of what is measured
   - `run`: `async () => ({ detected: boolean, evidence?: string })`
3. Add a unit test in `tests/detector.test.mjs`.
4. Run `npm test` to confirm all tests pass.

## Guidelines

- **Avoid false positives on real humans** (especially mobile/touch, Firefox privacy mode, Safari, and Linux overlay scrollbars).
- **Never collect raw PII or keystrokes** — behavioral checks must use aggregate timing/geometry only.
- **Keep zero runtime dependencies**.
