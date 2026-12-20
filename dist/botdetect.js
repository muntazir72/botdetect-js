/*!
 * botdetect-js v2.0.0
 * Zero-dependency browser bot, headless automation, CDP leak & stealth detector
 * License: MIT
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BotDetect = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const VERSION = '2.0.0';
  const NATIVE_REGEX = /\(\)\s*{\s+\[native code\]\s+}\s*$/;

  const DEFAULT_CATEGORIES = [
    'automation',
    'cdp',
    'stealth',
    'graphics',
    'environment',
    'behavior',
    'trap'
  ];

  const TRAP_SIGNATURES = {
    errorTrapPhantomJS: {
      tokens: ['phantomjs'],
      weight: 60,
      description: 'PhantomJS frame detected in DOM/eval stack trace'
    },
    errorTrapPuppeteer: {
      tokens: ['puppeteer', '__puppeteer_evaluation_script__'],
      anyToken: true,
      weight: 65,
      description: 'Puppeteer evaluation script detected in stack trace'
    },
    errorTrapPlaywrightChrome: {
      tokens: ['t.default.evaluate', '__playwright_evaluation_script__', 'utilityScript.evaluate'],
      anyToken: true,
      weight: 65,
      description: 'Playwright Chromium evaluation frame in stack trace'
    },
    errorTrapPlaywrightFirefox: {
      tokens: ['juggler'],
      weight: 65,
      description: 'Playwright Firefox Juggler frame in stack trace'
    },
    errorTrapPlaywrightWebKit: {
      tokens: ['evaluate@', 'callFunctionOn@'],
      weight: 60,
      description: 'Playwright WebKit evaluation frame in stack trace'
    },
    errorTrapSeleniumChrome: {
      tokens: ['callFunction', 'apply.css selector'],
      weight: 65,
      description: 'Selenium ChromeDriver frame in stack trace'
    }
  };

  const DEFAULT_COMBO_BONUSES = [
    {
      signals: ['firefoxDevTools', 'hiddenScroll', 'noHovermq'],
      bonus: 45,
      reason: 'Classic headless Firefox signature trio'
    },
    {
      signals: ['firefoxDevTools', 'webGLDisabled'],
      bonus: 35,
      reason: 'Headless Firefox without WebGL acceleration'
    },
    {
      signals: ['cdpRuntimeLeak', 'webglSoftwareRenderer'],
      bonus: 25,
      reason: 'Active CDP attachment combined with software GPU rendering'
    },
    {
      signals: ['webdriver', 'windowGeometry'],
      bonus: 20,
      reason: 'WebDriver flag paired with headless viewport geometry'
    }
  ];

  function isNative(str) {
    return typeof str === 'string' && NATIVE_REGEX.test(str);
  }

  function safeToString(fn) {
    try {
      return Function.prototype.toString.call(fn);
    } catch (_) {
      return '';
    }
  }

  function isChromium() {
    if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
    return (
      ('webkitPersistentStorage' in navigator ? 1 : 0) +
        ('webkitTemporaryStorage' in navigator ? 1 : 0) +
        ((navigator.vendor || '').indexOf('Google') === 0 ? 1 : 0) +
        ('webkitResolveLocalFileSystemURL' in window ? 1 : 0) +
        ('BatteryManager' in window ? 1 : 0) +
        ('webkitMediaStream' in window ? 1 : 0) +
        ('webkitSpeechGrammar' in window ? 1 : 0) >=
      4
    );
  }

  function isWebKit() {
    if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
    return (
      ('ApplePayError' in window ? 1 : 0) +
        ('CSSPrimitiveValue' in window ? 1 : 0) +
        ('Counter' in window ? 1 : 0) +
        ((navigator.vendor || '').indexOf('Apple') === 0 ? 1 : 0) +
        ('getStorageUpdates' in navigator ? 1 : 0) +
        ('WebKitMediaKeys' in window ? 1 : 0) >=
      4
    );
  }

  function isDesktopSafari() {
    if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
    return (
      ('safari' in window ? 1 : 0) +
        ('DeviceMotionEvent' in window ? 0 : 1) +
        ('ongestureend' in window ? 0 : 1) +
        ('standalone' in navigator ? 0 : 1) >=
      3
    );
  }

  function hideElement(el) {
    el.style.visibility = 'hidden';
    el.style.position = 'absolute';
    el.style.top = '0';
    el.style.left = '-9999px';
  }

  class IframeContext {
    constructor() {
      const iframe = Document.prototype.createElement.apply(document, ['iframe']);
      hideElement(iframe);
      iframe.srcdoc = '';
      document.body.appendChild(iframe);
      this.iframe = iframe;
    }

    getWindow() {
      return this.iframe ? this.iframe.contentWindow : null;
    }

    destroy() {
      if (this.iframe && this.iframe.parentNode) {
        this.iframe.parentNode.removeChild(this.iframe);
      }
      this.iframe = null;
      IframeContext.instance = null; // FIXED v1.0 bug: reset singleton so repeated collect() works
    }

    static getInstance() {
      if (!IframeContext.instance || !IframeContext.instance.iframe) {
        IframeContext.instance = new IframeContext();
      }
      return IframeContext.instance;
    }
  }
  IframeContext.instance = null;

  // --- Signal definitions (23 total: 17 fixed v1 + 6 new v2 signals) ---
  const SIGNAL_DEFINITIONS = [
    // FIXED v1.0 FATAL FALSE POSITIVE:
    // Previously checked hasOwnProperty(Navigator.prototype, 'webdriver'), which is TRUE
    // on every real modern browser! Now checks actual value, instance shadowing, or non-native getter.
    {
      id: 'webdriver',
      category: 'automation',
      severity: 'critical',
      weight: 60,
      description: 'navigator.webdriver is true, shadowed on instance, or has a spoofed non-native getter',
      run: async () => {
        const checkWin = (w) => {
          if (!w || !w.navigator) return null;
          if (w.navigator.webdriver === true) {
            return 'navigator.webdriver === true';
          }
          if (Object.prototype.hasOwnProperty.call(w.navigator, 'webdriver')) {
            return 'webdriver defined directly on navigator instance (override artifact)';
          }
          const navProto = w.Navigator && w.Navigator.prototype;
          if (navProto) {
            const desc = Object.getOwnPropertyDescriptor(navProto, 'webdriver');
            if (desc && desc.get && !isNative(safeToString(desc.get))) {
              return 'Navigator.prototype.webdriver getter is not native code';
            }
          }
          return null;
        };
        const hit = checkWin(window) || checkWin(IframeContext.getInstance().getWindow());
        return { detected: Boolean(hit), evidence: hit || undefined };
      }
    },
    {
      id: 'headlessUserAgent',
      category: 'automation',
      severity: 'critical',
      weight: 55,
      description: 'Detects HeadlessChrome/automation tokens in UA or Client Hints mismatch',
      run: async () => {
        const ua = navigator.userAgent || '';
        const match = ua.match(/(HeadlessChrome|PhantomJS|Playwright|Puppeteer|Electron|SlimerJS)/i);
        if (match) {
          return { detected: true, evidence: 'Matched token in userAgent: ' + match[1] };
        }
        if (navigator.userAgentData && Array.isArray(navigator.userAgentData.brands)) {
          const headlessBrand = navigator.userAgentData.brands.find((b) =>
            /headless/i.test(b.brand || '')
          );
          if (headlessBrand) {
            return { detected: true, evidence: 'Headless brand in userAgentData: ' + headlessBrand.brand };
          }
        }
        return { detected: false };
      }
    },
    {
      id: 'cdpRuntimeLeak',
      category: 'cdp',
      severity: 'high',
      weight: 45,
      description: 'Detects Chrome DevTools Protocol Runtime.enable serialization leak via Error.stack getter',
      run: async () => {
        if (!isChromium()) return { detected: false };
        let leaked = false;
        const err = new Error('cdp-probe');
        Object.defineProperty(err, 'stack', {
          configurable: true,
          get() {
            leaked = true;
            return '';
          }
        });
        // eslint-disable-next-line no-console
        if (typeof console !== 'undefined' && typeof console.debug === 'function') {
          console.debug(err);
        }
        return {
          detected: leaked,
          evidence: leaked ? 'Error.stack getter was invoked synchronously by CDP console serialization' : undefined
        };
      }
    },
    {
      id: 'webglSoftwareRenderer',
      category: 'graphics',
      severity: 'medium',
      weight: 25,
      description: 'Detects software/headless WebGL renderers (SwiftShader, llvmpipe, Mesa, VirtualBox)',
      run: async () => {
        const canvas = document.createElement('canvas');
        const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
        if (!gl) return { detected: false };
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        if (!ext) return { detected: false };
        const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
        const match = renderer.match(/(SwiftShader|llvmpipe|Software Rasterizer|VirtualBox|VMware|Subzero)/i);
        return {
          detected: Boolean(match),
          evidence: match ? 'WebGL renderer: ' + renderer : undefined
        };
      }
    },
    {
      id: 'windowGeometry',
      category: 'environment',
      severity: 'high',
      weight: 35,
      description: 'Checks for impossible or headless viewport/outer window dimensions',
      run: async () => {
        const ow = window.outerWidth;
        const oh = window.outerHeight;
        const iw = window.innerWidth;
        const ih = window.innerHeight;
        if (ow === 0 && oh === 0 && (iw > 0 || ih > 0)) {
          return { detected: true, evidence: `outer=${ow}x${oh} while inner=${iw}x${ih}` };
        }
        if (screen && (screen.width === 0 || screen.height === 0)) {
          return { detected: true, evidence: `screen=${screen.width}x${screen.height}` };
        }
        return { detected: false };
      }
    },
    {
      id: 'navigatorConsistency',
      category: 'environment',
      severity: 'medium',
      weight: 20,
      description: 'Checks navigator.languages, hardwareConcurrency, and Chrome pdfViewerEnabled coherence',
      run: async () => {
        const reasons = [];
        if (!navigator.languages || navigator.languages.length === 0) {
          reasons.push('navigator.languages is empty');
        }
        if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency < 1) {
          reasons.push('hardwareConcurrency < 1');
        }
        if (isChromium() && navigator.plugins && typeof navigator.plugins.length === 'number') {
          if (navigator.plugins.length === 0 && navigator.pdfViewerEnabled === true) {
            reasons.push('plugins empty despite pdfViewerEnabled === true');
          }
        }
        return {
          detected: reasons.length > 0,
          evidence: reasons.length > 0 ? reasons.join('; ') : undefined
        };
      }
    },
    {
      id: 'stealthOverrides',
      category: 'stealth',
      severity: 'high',
      weight: 40,
      description: 'Detects patched navigator properties or tampered Object.getOwnPropertyDescriptor',
      run: async () => {
        const reasons = [];
        if (!isNative(safeToString(Object.getOwnPropertyDescriptor))) {
          reasons.push('Object.getOwnPropertyDescriptor is not native');
        }
        if (Object.prototype.hasOwnProperty.call(navigator, 'languages')) {
          reasons.push('navigator.languages overridden as own property');
        }
        if (Object.prototype.hasOwnProperty.call(navigator, 'plugins')) {
          reasons.push('navigator.plugins overridden as own property');
        }
        return {
          detected: reasons.length > 0,
          evidence: reasons.length > 0 ? reasons.join('; ') : undefined
        };
      }
    },
    {
      id: 'chromeDriver',
      category: 'automation',
      severity: 'critical',
      weight: 60,
      description: 'Detects ChromeDriver document cache_ keys and duplicated window globals (Array, Promise, Symbol)',
      run: async () => {
        if (!isChromium()) return { detected: false };
        const docKeys = Object.keys(document);
        for (const key of docKeys) {
          try {
            const val = document[key];
            if (typeof val === 'object' && val !== null && 'cache_' in val) {
              return { detected: true, evidence: `document.${key} contains cache_` };
            }
          } catch (_) {
            // ignore inaccessible properties
          }
        }
        const winList = ['Array', 'Promise', 'Symbol'];
        const found = [];
        for (const key of Object.keys(window)) {
          if (key === 'webkitStorageInfo') continue;
          for (const target of winList) {
            try {
              if (key !== target && !found.includes(key) && window[key] === window[target]) {
                found.push(key);
              }
            } catch (_) {
              // ignore cross-origin access errors
            }
          }
        }
        return {
          detected: found.length >= 3,
          evidence: found.length >= 3 ? `Duplicated globals: ${found.slice(0, 5).join(', ')}` : undefined
        };
      }
    },
    {
      id: 'oldSelenium',
      category: 'automation',
      severity: 'critical',
      weight: 60,
      description: 'Detects legacy Selenium globals and DOM attributes',
      run: async () => {
        const winProps = ['webdriver', '_Selenium_IDE_Recorder', 'callSelenium', '_selenium'];
        for (const p of winProps) {
          if (p in window) return { detected: true, evidence: `window.${p} present` };
        }
        const docProps = [
          '__webdriver_script_fn', '__driver_evaluate', '__webdriver_evaluate',
          '__selenium_evaluate', '__fxdriver_evaluate', '__driver_unwrapped',
          '__webdriver_unwrapped', '__selenium_unwrapped', '__fxdriver_unwrapped',
          '__webdriver_script_func'
        ];
        for (const p of docProps) {
          if (p in document) return { detected: true, evidence: `document.${p} present` };
        }
        const attrs = ['selenium', 'webdriver', 'driver'];
        for (const a of attrs) {
          if (document.documentElement && document.documentElement.getAttribute(a) !== null) {
            return { detected: true, evidence: `<html> attribute "${a}" present` };
          }
        }
        return { detected: false };
      }
    },
    {
      id: 'phantomWindow',
      category: 'automation',
      severity: 'critical',
      weight: 60,
      description: 'Detects PhantomJS callPhantom or _phantom globals',
      run: async () => {
        const check = (w) => w && ('callPhantom' in w || '_phantom' in w);
        const hit = check(window) || check(IframeContext.getInstance().getWindow());
        return { detected: Boolean(hit), evidence: hit ? 'PhantomJS global detected' : undefined };
      }
    },
    {
      id: 'wrongChromeOrder',
      category: 'stealth',
      severity: 'medium',
      weight: 30,
      description: 'Checks whether window.chrome.loadTimes appears out of standard key order',
      run: async () => {
        const check = (w) => {
          if (!w || !('chrome' in w) || !w.chrome) return false;
          const keys = Object.keys(w.chrome);
          return keys.includes('loadTimes') && keys[0] !== 'loadTimes';
        };
        const hit = check(window) || check(IframeContext.getInstance().getWindow());
        return { detected: Boolean(hit), evidence: hit ? 'window.chrome key ordering anomaly' : undefined };
      }
    },
    {
      id: 'inconsistentChromeObject',
      category: 'stealth',
      severity: 'medium',
      weight: 30,
      description: 'Checks mismatch of chrome.loadTimes between main window and clean iframe',
      run: async () => {
        const iw = IframeContext.getInstance().getWindow();
        if (!iw) return { detected: false };
        const hit =
          !('chrome' in iw && iw.chrome && 'loadTimes' in iw.chrome) &&
          'chrome' in window &&
          window.chrome &&
          'loadTimes' in window.chrome;
        return {
          detected: Boolean(hit),
          evidence: hit ? 'chrome.loadTimes exists on window but missing in iframe' : undefined
        };
      }
    },
    {
      id: 'iframeChromeRuntime',
      category: 'stealth',
      severity: 'medium',
      weight: 25,
      description: 'Detects injected chrome.runtime.connect inside a blank srcdoc iframe',
      run: async () => {
        const iw = IframeContext.getInstance().getWindow();
        if (!iw) return { detected: false };
        const hit =
          'chrome' in iw && iw.chrome && 'runtime' in iw.chrome && iw.chrome.runtime && 'connect' in iw.chrome.runtime;
        return {
          detected: Boolean(hit),
          evidence: hit ? 'chrome.runtime.connect leaked into blank iframe' : undefined
        };
      }
    },
    {
      id: 'fakeCreateElement',
      category: 'stealth',
      severity: 'high',
      weight: 45,
      description: 'Checks whether Document.prototype.createElement has been replaced or spoofed',
      run: async () => {
        try {
          Document.prototype.createElement('span');
          return { detected: true, evidence: 'Document.prototype.createElement succeeded without receiver' };
        } catch (_) {
          if (
            isNative(safeToString(Document.prototype.createElement)) &&
            isNative(safeToString(document.createElement))
          ) {
            const diff = Document.prototype.createElement !== document.createElement;
            return { detected: diff, evidence: diff ? 'createElement reference mismatch' : undefined };
          }
        }
        return { detected: false };
      }
    },
    {
      id: 'toStringSpoofed',
      category: 'stealth',
      severity: 'high',
      weight: 45,
      description: 'Checks Function.prototype.toString for Proxy/spoof tampering',
      run: async () => {
        try {
          window.postMessage(Function.prototype.toString, '*');
          return { detected: true, evidence: 'postMessage accepted Function.prototype.toString' };
        } catch (e) {
          const msg = (e && e.message) || '';
          if (/\[object Function\]|#<Function>/.test(msg)) {
            return { detected: true, evidence: 'Abnormal clone error: ' + msg };
          }
        }
        const desc = Object.getOwnPropertyDescriptor(Function.prototype, 'toString');
        const descStr = desc && desc.value ? desc.value.toString() : '';
        if (descStr && !isNative(descStr)) {
          return { detected: true, evidence: 'Function.prototype.toString is not native' };
        }
        return { detected: false };
      }
    },
    {
      id: 'inconsistentCloneError',
      category: 'stealth',
      severity: 'high',
      weight: 40,
      description: 'Detects spoofed iframe window via postMessage clone error text',
      run: async () => {
        const iw = IframeContext.getInstance().getWindow();
        if (!iw) return { detected: false };
        try {
          window.postMessage(iw, '*');
          return { detected: true, evidence: 'postMessage unexpectedly cloned iframe window' };
        } catch (e) {
          const msg = (e && e.message) || '';
          const hit = /\[object Object\]|#<Window>/.test(msg);
          return { detected: hit, evidence: hit ? 'Abnormal error: ' + msg : undefined };
        }
      }
    },
    {
      id: 'inconsistentPermissions',
      category: 'environment',
      severity: 'medium',
      weight: 25,
      description: 'Detects Notification.permission denied while permissions.query reports prompt',
      run: async () => {
        if (!navigator.permissions || !navigator.permissions.query || typeof Notification === 'undefined') {
          return { detected: false };
        }
        try {
          const status = await navigator.permissions.query({ name: 'notifications' });
          const hit = Notification.permission === 'denied' && status.state === 'prompt';
          return {
            detected: hit,
            evidence: hit ? 'Notification.permission=denied vs permissions.query=prompt' : undefined
          };
        } catch (_) {
          return { detected: false };
        }
      }
    },
    {
      id: 'idleDetector',
      category: 'environment',
      severity: 'low',
      weight: 15,
      description: 'Wired v1.0 orphaned check: Chromium IdleDetector consistency',
      run: async () => {
        if (!isChromium()) return { detected: false };
        const hit =
          'IdleDetector' in window &&
          !('ImageTrack' in window || 'Scheduler' in window || 'Magnetometer' in window) &&
          !('chrome' in window && window.chrome && 'runtime' in window.chrome);
        return { detected: hit, evidence: hit ? 'IdleDetector present without expected companion APIs' : undefined };
      }
    },
    {
      id: 'firefoxDevTools',
      category: 'cdp',
      severity: 'low',
      weight: 10,
      description: 'Checks Firefox microtask stack frame marker',
      run: async () =>
        new Promise((resolve) => {
          Promise.resolve().then(() => {
            try {
              null[0]();
            } catch (e) {
              const stack = (e && e.stack ? e.stack.toString() : '');
              const hit = /callback\*/.test(stack);
              resolve({ detected: hit, evidence: hit ? 'callback* frame detected' : undefined });
              return;
            }
            resolve({ detected: true, evidence: 'Expected TypeError was suppressed' });
          });
        })
    },
    {
      id: 'hiddenScroll',
      category: 'environment',
      severity: 'low',
      weight: 8,
      description: 'Detects zero-width overlay/hidden scrollbars (common in headless Linux)',
      run: async () => {
        const div = document.createElement('div');
        const inner = document.createElement('div');
        div.style.width = '100px';
        div.style.height = '200px';
        div.style.overflow = 'scroll';
        inner.style.width = '100px';
        inner.style.height = '200px';
        div.appendChild(inner);
        document.body.appendChild(div);
        const hidden = div.clientWidth === div.offsetWidth;
        if (div.parentNode) div.parentNode.removeChild(div);
        return { detected: hidden, evidence: hidden ? 'Zero-width scrollbar measured' : undefined };
      }
    },
    {
      id: 'noHovermq',
      category: 'environment',
      severity: 'low',
      weight: 5,
      description: 'Checks CSS (hover) media query (weak signal alone; mobile devices also match)',
      run: async () => {
        if (typeof matchMedia !== 'function') return { detected: false };
        const hit = !matchMedia('(hover)').matches;
        return { detected: hit, evidence: hit ? 'CSS (hover) media query is false' : undefined };
      }
    },
    {
      id: 'webGLDisabled',
      category: 'graphics',
      severity: 'medium',
      weight: 20,
      description: 'Detects missing or blocked WebGL rendering context',
      run: async () => {
        const canvas = document.createElement('canvas');
        try {
          const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
          return { detected: !gl, evidence: !gl ? 'WebGL context returned null' : undefined };
        } catch (_) {
          return { detected: true, evidence: 'WebGL context creation threw an error' };
        }
      }
    },
    {
      id: 'playwrightOrientation',
      category: 'automation',
      severity: 'high',
      weight: 45,
      description: 'FIXED v1.0 hang: checks Playwright Chromium orientation + storage quota anomaly safely',
      run: async () => {
        if (!isChromium()) return { detected: false };
        const heapLimit = (window.performance && window.performance.memory && window.performance.memory.jsHeapSizeLimit) || 1e9;
        let quota = heapLimit;
        if (navigator.storage && typeof navigator.storage.estimate === 'function') {
          try {
            const est = await navigator.storage.estimate();
            if (est && typeof est.quota === 'number') quota = est.quota;
          } catch (_) {
            // ignore
          }
        }
        const incognito = quota < heapLimit;
        const hit =
          incognito &&
          !('chrome' in window && window.chrome && 'runtime' in window.chrome) &&
          'SharedWorker' in window &&
          window.screen &&
          window.screen.orientation &&
          window.screen.orientation.type === 'landscape-primary' &&
          window.screen.orientation.angle === 90;
        return { detected: Boolean(hit), evidence: hit ? 'Playwright Chromium orientation/quota mismatch' : undefined };
      }
    },
    {
      id: 'playwrightWebKit',
      category: 'automation',
      severity: 'high',
      weight: 45,
      description: 'Detects Playwright WebKit Safari spoofing signatures',
      run: async () => {
        if (!isWebKit() || !isDesktopSafari()) return { detected: false };
        const canvas = document.createElement('canvas');
        const jpeg = canvas.toDataURL('image/jpeg').indexOf('data:image/jpeg') === 0;
        const hit =
          !('safari' in window) &&
          (!jpeg || ('ApplePayError' in window && !('ApplePaySession' in window)));
        return { detected: Boolean(hit), evidence: hit ? 'WebKit desktop missing safari/JPEG/ApplePaySession' : undefined };
      }
    }
  ];

  class BehavioralTracker {
    constructor() {
      this.reset();
      this.active = false;
      this.listeners = [];
    }

    start() {
      if (this.active || typeof window === 'undefined') return;
      this.active = true;

      const onPointerMove = (e) => {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.lastMoveAt = now;
        this.points.push({ x: e.clientX, y: e.clientY, t: now });
        if (this.points.length > 150) this.points.shift();
      };

      const onClick = () => {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.clickTimestamps.push(now);
        if (this.clickTimestamps.length > 50) this.clickTimestamps.shift();
        if (this.lastMoveAt === 0 || now - this.lastMoveAt > 15000) {
          this.clickWithoutMove++;
        }
      };

      const onKeyDown = () => {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (this.lastKeyAt > 0) {
          const delta = now - this.lastKeyAt;
          if (delta > 5 && delta < 2000) {
            this.keyDeltas.push(delta);
            if (this.keyDeltas.length > 60) this.keyDeltas.shift();
          }
        }
        this.lastKeyAt = now;
      };

      const onScroll = () => {
        this.scrollEvents++;
      };

      window.addEventListener('pointermove', onPointerMove, { passive: true });
      window.addEventListener('click', onClick, { passive: true });
      window.addEventListener('keydown', onKeyDown, { passive: true });
      window.addEventListener('scroll', onScroll, { passive: true });

      this.listeners.push(
        () => window.removeEventListener('pointermove', onPointerMove),
        () => window.removeEventListener('click', onClick),
        () => window.removeEventListener('keydown', onKeyDown),
        () => window.removeEventListener('scroll', onScroll)
      );
    }

    stop() {
      for (const off of this.listeners) off();
      this.listeners = [];
      this.active = false;
    }

    reset() {
      this.points = [];
      this.clickTimestamps = [];
      this.clickWithoutMove = 0;
      this.lastMoveAt = 0;
      this.keyDeltas = [];
      this.lastKeyAt = 0;
      this.scrollEvents = 0;
    }

    getSummary() {
      const anomalies = [];
      let straightSegments = 0;
      let totalSegments = 0;
      const velocities = [];

      for (let i = 2; i < this.points.length; i++) {
        const p0 = this.points[i - 2];
        const p1 = this.points[i - 1];
        const p2 = this.points[i];
        const dx1 = p1.x - p0.x;
        const dy1 = p1.y - p0.y;
        const dx2 = p2.x - p1.x;
        const dy2 = p2.y - p1.y;
        const len1 = Math.hypot(dx1, dy1);
        const len2 = Math.hypot(dx2, dy2);

        if (len1 > 1 && len2 > 1) {
          totalSegments++;
          const sinAngle = Math.abs(dx1 * dy2 - dy1 * dx2) / (len1 * len2);
          if (sinAngle < 0.015) straightSegments++;
        }
        const dt = p2.t - p1.t;
        if (dt > 0) velocities.push(len2 / dt);
      }

      const straightLineRatio =
        totalSegments > 0 ? Math.round((straightSegments / totalSegments) * 1000) / 1000 : 0;

      let velocityVariance = 0;
      if (velocities.length > 2) {
        const mean = velocities.reduce((a, b) => a + b, 0) / velocities.length;
        velocityVariance =
          Math.round(
            (velocities.reduce((s, v) => s + (v - mean) ** 2, 0) / velocities.length) * 1000
          ) / 1000;
      }

      let meanClickDelayMs = 0;
      if (this.clickTimestamps.length >= 2) {
        const delays = [];
        for (let i = 1; i < this.clickTimestamps.length; i++) {
          delays.push(this.clickTimestamps[i] - this.clickTimestamps[i - 1]);
        }
        meanClickDelayMs = Math.round(delays.reduce((a, b) => a + b, 0) / delays.length);
      }

      let humanScore = 100;
      if (totalSegments >= 10 && straightLineRatio > 0.85) {
        humanScore -= 35;
        anomalies.push('Unnaturally linear pointer trajectory');
      }
      if (velocities.length >= 10 && velocityVariance < 0.005) {
        humanScore -= 25;
        anomalies.push('Constant robotic pointer velocity');
      }
      if (this.clickWithoutMove >= 2) {
        humanScore -= 25;
        anomalies.push('Repeated clicks without preceding pointer movement');
      }
      if (this.keyDeltas.length >= 8) {
        const meanKey = this.keyDeltas.reduce((a, b) => a + b, 0) / this.keyDeltas.length;
        const keyVar =
          this.keyDeltas.reduce((s, d) => s + (d - meanKey) ** 2, 0) / this.keyDeltas.length;
        if (Math.sqrt(keyVar) < 4) {
          humanScore -= 25;
          anomalies.push('Uniform keystroke timing jitter (macro-like)');
        }
      }

      const sampleCount =
        this.points.length + this.clickTimestamps.length + this.keyDeltas.length + this.scrollEvents;

      return {
        sampleCount,
        pointerMoves: this.points.length,
        clicks: this.clickTimestamps.length,
        keyPresses: this.keyDeltas.length,
        scrollEvents: this.scrollEvents,
        straightLineRatio,
        velocityVariance,
        meanClickDelayMs,
        humanScore: Math.max(0, Math.min(100, humanScore)),
        anomalies
      };
    }
  }

  class Collector {
    constructor() {
      this.toRestore = [];
      this.trapTriggers = new Set();
      this.behavior = new BehavioralTracker();
      this.trapSelectors = [
        'Document:querySelector',
        'Document:querySelectorAll',
        'Document:getElementById',
        'window:eval'
      ];
    }

    static getInstance() {
      if (!Collector.instance) Collector.instance = new Collector();
      return Collector.instance;
    }

    enableTraps() {
      if (typeof window === 'undefined' || this.toRestore.length > 0) return;
      const triggers = this.trapTriggers;

      for (const selector of this.trapSelectors) {
        const [objName, fnName] = selector.split(':');
        const target = objName === 'Document' ? Document.prototype : window;
        if (!target || typeof target[fnName] !== 'function') continue;

        const original = target[fnName];
        target[fnName] = function (...args) {
          try {
            null[0]();
          } catch (e) {
            const stack = (e && e.stack ? e.stack.toString() : '').toLowerCase();
            if (stack) {
              for (const [trapId, cfg] of Object.entries(TRAP_SIGNATURES)) {
                const matched = cfg.anyToken
                  ? cfg.tokens.some((t) => stack.includes(t.toLowerCase()))
                  : cfg.tokens.every((t) => stack.includes(t.toLowerCase()));
                if (matched) triggers.add(trapId);
              }
            }
          }
          return original.apply(this, args);
        };
        this.toRestore.push(() => {
          target[fnName] = original;
        });
      }
      this.behavior.start();
    }

    restoreTraps() {
      while (this.toRestore.length > 0) {
        const restore = this.toRestore.pop();
        try {
          restore();
        } catch (_) {
          // ignore
        }
      }
    }

    async collectDetailed() {
      const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const settled = await Promise.allSettled(
        SIGNAL_DEFINITIONS.map(async (def) => {
          const res = await def.run();
          return {
            id: def.id,
            detected: Boolean(res && res.detected),
            weight: def.weight,
            category: def.category,
            severity: def.severity,
            description: def.description,
            evidence: res && res.evidence ? res.evidence : undefined
          };
        })
      );

      const signals = settled.map((entry, idx) => {
        if (entry.status === 'fulfilled') return entry.value;
        const def = SIGNAL_DEFINITIONS[idx];
        return {
          id: def.id,
          detected: false,
          weight: def.weight,
          category: def.category,
          severity: def.severity,
          description: def.description,
          evidence: 'Signal probe errored cleanly'
        };
      });

      for (const trapId of this.trapTriggers) {
        const cfg = TRAP_SIGNATURES[trapId] || { weight: 60, description: trapId };
        signals.push({
          id: trapId,
          detected: true,
          weight: cfg.weight,
          category: 'trap',
          severity: 'critical',
          description: cfg.description,
          evidence: 'Caught inside runtime DOM/eval stack trace'
        });
      }

      if (typeof document !== 'undefined') {
        IframeContext.getInstance().destroy();
      }
      const durationMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started;
      return {
        signals,
        behavior: this.behavior.getSummary(),
        durationMs
      };
    }

    async collect() {
      const detailed = await this.collectDetailed();
      return detailed.signals.filter((s) => s.detected).map((s) => s.id);
    }
  }
  Collector.instance = null;

  class Detector {
    constructor(options) {
      this.options = {
        suspiciousThreshold: 25,
        botThreshold: 55,
        comboBonuses: DEFAULT_COMBO_BONUSES,
        ...(options || {})
      };
      this.proofOfWorkFn = (verdict) => verdict;
    }

    static getInstance(options) {
      if (!Detector.instance) {
        Detector.instance = new Detector(options);
      } else if (options) {
        Detector.instance.configure(options);
      }
      return Detector.instance;
    }

    configure(options) {
      this.options = { ...this.options, ...(options || {}) };
    }

    setProofOfWorkFn(fn) {
      this.proofOfWorkFn = fn;
    }

    evaluate(signals, behavior, durationMs = 0) {
      const categoryScores = {};
      for (const cat of DEFAULT_CATEGORIES) categoryScores[cat] = 0;

      const customWeights = this.options.customWeights || {};
      const triggeredSignals = [];
      let rawScore = 0;

      for (const s of signals) {
        const w = customWeights[s.id] !== undefined ? customWeights[s.id] : s.weight;
        if (s.detected) {
          triggeredSignals.push({ ...s, weight: w });
          rawScore += w;
          if (DEFAULT_CATEGORIES.includes(s.category)) {
            categoryScores[s.category] += w;
          }
        }
      }

      const ids = new Set(triggeredSignals.map((s) => s.id));
      for (const combo of this.options.comboBonuses || []) {
        if (combo.signals.every((id) => ids.has(id))) {
          rawScore += combo.bonus;
        }
      }

      if (behavior && behavior.sampleCount >= 8) {
        const bRisk = Math.max(0, Math.round((100 - behavior.humanScore) * 0.35));
        if (bRisk > 0) {
          categoryScores.behavior += bRisk;
          rawScore += bRisk;
        }
      }

      const score = Math.min(100, Math.max(0, Math.round(rawScore)));
      const verdict =
        score >= this.options.botThreshold
          ? 'bot'
          : score >= this.options.suspiciousThreshold
            ? 'suspicious'
            : 'human';

      const confidence =
        score >= 75 || score <= 10 ? 'high' : score >= 45 || score <= 20 ? 'medium' : 'low';

      return {
        version: VERSION,
        timestamp: new Date().toISOString(),
        score,
        verdict,
        isBot: verdict === 'bot',
        confidence,
        triggeredSignals,
        allSignals: signals,
        categoryScores,
        behavior,
        durationMs: Math.round(durationMs * 100) / 100
      };
    }

    detect(collectorResults, token) {
      let report;
      if (collectorResults.length > 0 && typeof collectorResults[0] === 'object') {
        report = this.evaluate(collectorResults);
      } else {
        const synthetic = collectorResults.map((id) => ({
          id,
          detected: true,
          weight: 35,
          category: id.startsWith('errorTrap') ? 'trap' : 'automation',
          severity: 'high',
          description: id
        }));
        report = this.evaluate(synthetic);
      }
      return this.proofOfWorkFn(report.verdict, token, report.score);
    }
  }
  Detector.instance = null;

  async function generateProofOfWork(serverChallenge, verdict, score, difficulty = 2) {
    if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
      throw new Error('Web Crypto API is unavailable.');
    }
    const prefix = '0'.repeat(Math.max(0, Math.min(difficulty, 5)));
    for (let nonce = 0; nonce < 500000; nonce++) {
      const nonceStr = nonce.toString(36);
      const data = new TextEncoder().encode(`${serverChallenge}:${verdict}:${score}:${nonceStr}`);
      const buf = await globalThis.crypto.subtle.digest('SHA-256', data);
      const digest = Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      if (digest.startsWith(prefix)) {
        return { token: serverChallenge, verdict, score, nonce: nonceStr, digest };
      }
    }
    throw new Error('Proof-of-work limit exceeded.');
  }

  async function analyze(options) {
    const collector = Collector.getInstance();
    const detector = Detector.getInstance(options);
    const { signals, behavior, durationMs } = await collector.collectDetailed();
    return detector.evaluate(signals, behavior, durationMs);
  }

  return {
    VERSION,
    collector: Collector.getInstance(),
    detector: Detector.getInstance(),
    BehavioralTracker,
    SIGNAL_DEFINITIONS,
    analyze,
    generateProofOfWork
  };
});
