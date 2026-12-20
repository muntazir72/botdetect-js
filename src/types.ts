export type SignalCategory =
  | 'automation'
  | 'cdp'
  | 'stealth'
  | 'graphics'
  | 'environment'
  | 'behavior'
  | 'trap';

export type SignalSeverity = 'low' | 'medium' | 'high' | 'critical';

export type Verdict = 'human' | 'suspicious' | 'bot';

export interface SignalResult {
  id: string;
  detected: boolean;
  weight: number;
  category: SignalCategory;
  severity: SignalSeverity;
  description: string;
  evidence?: string;
}

export interface BehavioralSummary {
  sampleCount: number;
  pointerMoves: number;
  clicks: number;
  keyPresses: number;
  scrollEvents: number;
  straightLineRatio: number;
  velocityVariance: number;
  meanClickDelayMs: number;
  humanScore: number; // 0 (robotic) to 100 (human-like)
  anomalies: string[];
}

export interface DetectionReport {
  version: string;
  timestamp: string;
  score: number; // 0 (clean human) to 100 (high-confidence bot)
  verdict: Verdict;
  isBot: boolean;
  confidence: 'low' | 'medium' | 'high';
  triggeredSignals: SignalResult[];
  allSignals: SignalResult[];
  categoryScores: Record<SignalCategory, number>;
  behavior?: BehavioralSummary;
  durationMs: number;
}

export interface DetectorOptions {
  suspiciousThreshold?: number;
  botThreshold?: number;
  comboBonuses?: Array<{
    signals: string[];
    bonus: number;
    reason: string;
  }>;
  customWeights?: Record<string, number>;
}

export type DetectionFn = () => Promise<{ detected: boolean; evidence?: string }>;

export interface SignalDefinition {
  id: string;
  category: SignalCategory;
  severity: SignalSeverity;
  weight: number;
  description: string;
  run: DetectionFn;
}
