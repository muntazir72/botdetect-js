# Changelog

## 2.0.0 — 2026-12-20

### Bug Fixes (from v1.0)
- **Fixed critical false positive in `webdriver`**: Removed broken `Object.prototype.hasOwnProperty.call(Navigator.prototype, 'webdriver')` check that triggered on 100% of real modern browsers.
- **Fixed `IframeContext` singleton bug**: Resetting singleton on `destroy()` so repeated `collect()`/`analyze()` calls never fail on a detached iframe.
- **Fixed `playwrightOrientation` hang**: Safely guarded deprecated `navigator.webkitTemporaryStorage.queryUsageAndQuota` with modern `navigator.storage.estimate()`.
- **Wired orphaned `idleDetector`**: Properly registered and weighted in the collector.
- **Hardened `inconsistentPermissions`**: Handled missing `Notification` API and rejected permission queries gracefully.

### New Features
- **Weighted Risk-Scoring Engine (`Detector`)**: Replaced binary OR matching with 0–100 score, `human` / `suspicious` / `bot` verdicts, confidence levels, category scores, and combo bonuses.
- **6 New Modern Detection Signals**:
  - `cdpRuntimeLeak` (Chrome DevTools Protocol `Runtime.enable` leak)
  - `headlessUserAgent` (UA & Client Hints `userAgentData` brand checks)
  - `webglSoftwareRenderer` (SwiftShader / llvmpipe / VirtualBox / VMware detection)
  - `windowGeometry` (impossible outer/inner/screen dimensions)
  - `navigatorConsistency` (`languages`, `hardwareConcurrency`, `pdfViewerEnabled` coherence)
  - `stealthOverrides` (patched `Object.getOwnPropertyDescriptor`, `navigator.languages`, `navigator.plugins`)
- **Behavioral Entropy Tracker**: Passive, privacy-preserving mouse linearity, velocity variance, click-without-move, and keystroke jitter scoring.
- **Built-in SHA-256 Proof-of-Work**: Client Web Crypto helper + Node 18 `server/verify.mjs` verifier.
- **Zero-Dependency Distribution**: Works immediately via `<script>` tag or Node `require`/`import` with zero `npm install` overhead.
- **Interactive Live Demo (`demo/index.html`)**: Real-time visual scanner dashboard with JSON export and PoW preview.
- **Automated Tests & GitHub Actions CI**: Native `node:test` suite covering scoring, regression fixes, behavioral anomalies, and PoW verification.
