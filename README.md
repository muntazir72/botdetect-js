# botdetect-js v2.0

[![CI](https://img.shields.io/badge/tests-passing-10b981?style=flat-square)](.github/workflows/ci.yml)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-38bdf8?style=flat-square)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-a855f7?style=flat-square)](LICENSE)
[![Version](https://img.shields.io/badge/version-2.0.0-f59e0b?style=flat-square)](CHANGELOG.md)

A **zero-dependency, privacy-preserving JavaScript bot & automation detection engine** built for modern browsers (2026). Detects headless browsers, Chrome DevTools Protocol (`Runtime.enable`) leaks, stealth overrides, software GPU renderers, and robotic pointer/keystroke behavior — with a **0–100 weighted risk score**, **category breakdowns**, and **SHA-256 Proof-of-Work** challenge binding.

> **Upgraded from the 2021/2023 `bot-detect` archive.** v2.0 fixes critical false-positive bugs (including the broken `Navigator.prototype.webdriver` check that flagged real humans), adds 6 modern automation/CDP/stealth/behavior modules, replaces binary OR logic with weighted scoring, ships an interactive live demo dashboard, and requires **zero runtime dependencies**.

## Why v2.0? (v1.0 vs v2.0)

| Feature | v1.0 (2021 Archive) | v2.0 (Modernized) |
| --- | --- | --- |
| Decision engine | Binary `'bot' \| 'human'` flat OR | **0–100 weighted score** + `human` / `suspicious` / `bot` tiers |
| `webdriver` false positive | Broken (`hasOwnProperty` on prototype = true on real browsers) | **Fixed** (checks value, instance shadowing, & native getter) |
| Repeated `collect()` calls | Crashed after first call (detached iframe singleton) | **Fixed** (resets singleton cleanly on `destroy()`) |
| `playwrightOrientation` | Hung on deprecated `webkitTemporaryStorage` | **Fixed** (safe feature-detected `navigator.storage.estimate()`) |
| Orphaned `idleDetector` | Unimported dead file | **Wired & weighted** |
| Modern CDP / Headless checks | None | **CDP `Runtime.enable` leak, UA/Client Hints, WebGL renderer, geometry, consistency, stealth overrides** |
| Behavioral telemetry | None | **Passive pointer linearity, velocity variance, click-without-move, keystroke jitter** |
| Server-side verification | Docs only | **Built-in Web Crypto SHA-256 PoW + `server/verify.mjs`** |
| Tests & CI | None (`exit 1`) | **Native Node 18 test suite + GitHub Actions CI** |

## 30-Second Quickstart

Drop `dist/botdetect.js` into any page:

```html
<script src="dist/botdetect.js"></script>
<script>
  // Enable stack-trace traps & passive behavioral telemetry on load
  BotDetect.collector.enableTraps();

  // Later, on login/signup/form submit:
  async function checkVisitor() {
    const report = await BotDetect.analyze();
    console.log(report);
    // {
    //   version: "2.0.0",
    //   score: 0,
    //   verdict: "human",        // "human" | "suspicious" | "bot"
    //   isBot: false,
    //   confidence: "high",      // "low" | "medium" | "high"
    //   triggeredSignals: [],
    //   categoryScores: { automation: 0, cdp: 0, stealth: 0, graphics: 0, environment: 0, behavior: 0, trap: 0 },
    //   behavior: { sampleCount: 42, humanScore: 100, straightLineRatio: 0.18, ... },
    //   durationMs: 4.2
    // }
  }
</script>
```

### Server-Side Proof-of-Work Binding (Anti-Replay)

Never trust a raw client-side boolean. Issue a random single-use challenge from your server, generate a SHA-256 proof in the browser, and verify it on your backend:

```js
// Client
const report = await BotDetect.analyze();
const proof = await BotDetect.generateProofOfWork(serverChallenge, report.verdict, report.score, 2);
// POST `proof` to your backend
```

```js
// Server (Node 18+)
import { verifyProofOfWork } from 'botdetect-js/server';

const check = verifyProofOfWork({
  expectedChallenge: serverChallenge,
  verdict: req.body.verdict,
  score: req.body.score,
  nonce: req.body.nonce,
  digest: req.body.digest,
  difficulty: 2
});
// { valid: true, verdict: 'human', score: 0 }
```

## Run the Live Demo & Tests

```bash
# Run unit tests (zero npm install needed)
npm test

# Verify server-side SHA-256 PoW self-test
npm run verify:demo
```

Open `demo/index.html` directly in any browser to inspect your live score, category breakdown, behavioral mouse entropy, individual signal evidence, and JSON export.

## Detection Signals (24 Signals + 6 Stack Traps)

- **Automation**: `webdriver` (fixed), `headlessUserAgent`, `chromeDriver`, `oldSelenium`, `phantomWindow`, `playwrightOrientation` (fixed), `playwrightWebKit`
- **CDP / DevTools**: `cdpRuntimeLeak` (`Runtime.enable` `Error.stack` trap), `firefoxDevTools`
- **Stealth Overrides**: `stealthOverrides`, `wrongChromeOrder`, `inconsistentChromeObject`, `iframeChromeRuntime`, `fakeCreateElement`, `toStringSpoofed`, `inconsistentCloneError`
- **Graphics**: `webglSoftwareRenderer` (`SwiftShader`, `llvmpipe`, `Mesa`, `VirtualBox`), `webGLDisabled`
- **Environment**: `windowGeometry`, `navigatorConsistency`, `inconsistentPermissions`, `idleDetector`, `hiddenScroll`, `noHovermq`
- **Behavioral**: Passive local pointer trajectory linearity, velocity variance, click-without-move, keystroke jitter (zero raw keylogging)
- **Runtime Traps**: Stack-trace signatures for PhantomJS, Puppeteer, Playwright (Chromium/Firefox/WebKit), and Selenium ChromeDriver

## License

MIT License — originally created by Adam Dobos; modernized & upgraded to v2.0.
