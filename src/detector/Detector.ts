import {
  BehavioralSummary,
  DetectionReport,
  DetectorOptions,
  SignalCategory,
  SignalResult,
  Verdict
} from '../types';

const DEFAULT_CATEGORIES: SignalCategory[] = [
  'automation',
  'cdp',
  'stealth',
  'graphics',
  'environment',
  'behavior',
  'trap'
];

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

export type ProofOfWorkFn = (verdict: Verdict, token?: string, score?: number) => string | Promise<string>;

export default class Detector {
  private static instance: Detector;
  private options: Required<Pick<DetectorOptions, 'suspiciousThreshold' | 'botThreshold'>> & DetectorOptions;
  private proofOfWorkFn: ProofOfWorkFn = (verdict) => verdict;

  private constructor(options?: DetectorOptions) {
    this.options = {
      suspiciousThreshold: 25,
      botThreshold: 55,
      comboBonuses: DEFAULT_COMBO_BONUSES,
      ...options
    };
  }

  static getInstance(options?: DetectorOptions): Detector {
    if (!Detector.instance) {
      Detector.instance = new Detector(options);
    } else if (options) {
      Detector.instance.configure(options);
    }
    return Detector.instance;
  }

  configure(options: DetectorOptions): void {
    this.options = {
      ...this.options,
      ...options
    };
  }

  setProofOfWorkFn(fn: ProofOfWorkFn): void {
    this.proofOfWorkFn = fn;
  }

  evaluate(
    signals: SignalResult[],
    behavior?: BehavioralSummary,
    durationMs = 0
  ): DetectionReport {
    const categoryScores: Record<SignalCategory, number> = {
      automation: 0,
      cdp: 0,
      stealth: 0,
      graphics: 0,
      environment: 0,
      behavior: 0,
      trap: 0
    };

    const customWeights = this.options.customWeights || {};
    const triggeredSignals: SignalResult[] = [];
    let rawScore = 0;

    for (const signal of signals) {
      const effectiveWeight =
        customWeights[signal.id] !== undefined ? customWeights[signal.id] : signal.weight;

      if (signal.detected) {
        const normalized: SignalResult = { ...signal, weight: effectiveWeight };
        triggeredSignals.push(normalized);
        rawScore += effectiveWeight;
        if (DEFAULT_CATEGORIES.includes(signal.category)) {
          categoryScores[signal.category] += effectiveWeight;
        }
      }
    }

    const triggeredIds = new Set(triggeredSignals.map((s) => s.id));
    for (const combo of this.options.comboBonuses || []) {
      if (combo.signals.every((id) => triggeredIds.has(id))) {
        rawScore += combo.bonus;
      }
    }

    if (behavior && behavior.sampleCount >= 8) {
      const behaviorRisk = Math.max(0, Math.round((100 - behavior.humanScore) * 0.35));
      if (behaviorRisk > 0) {
        categoryScores.behavior += behaviorRisk;
        rawScore += behaviorRisk;
      }
    }

    const score = Math.min(100, Math.max(0, Math.round(rawScore)));

    let verdict: Verdict = 'human';
    if (score >= this.options.botThreshold) {
      verdict = 'bot';
    } else if (score >= this.options.suspiciousThreshold) {
      verdict = 'suspicious';
    }

    let confidence: 'low' | 'medium' | 'high' = 'low';
    if (score >= 75 || score <= 10) {
      confidence = 'high';
    } else if (score >= 45 || score <= 20) {
      confidence = 'medium';
    }

    return {
      version: '2.0.0',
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

  /**
   * Backwards-compatible v1.x detect() helper returning verdict string or custom PoW result.
   */
  detect(collectorResults: string[] | SignalResult[], token?: string): string | Promise<string> {
    let report: DetectionReport;
    if (collectorResults.length > 0 && typeof collectorResults[0] === 'object') {
      report = this.evaluate(collectorResults as SignalResult[]);
    } else {
      const synthetic: SignalResult[] = (collectorResults as string[]).map((id) => ({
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
