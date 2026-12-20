import { BehavioralSummary } from '../types';

interface PointerPoint {
  x: number;
  y: number;
  t: number;
}

export default class BehavioralTracker {
  private points: PointerPoint[] = [];
  private clickTimestamps: number[] = [];
  private clickWithoutMove = 0;
  private lastMoveAt = 0;
  private keyDeltas: number[] = [];
  private lastKeyAt = 0;
  private scrollEvents = 0;
  private active = false;
  private listeners: Array<() => void> = [];

  start(): void {
    if (this.active || typeof window === 'undefined') return;
    this.active = true;

    const onPointerMove = (e: PointerEvent | MouseEvent) => {
      const now = performance.now();
      this.lastMoveAt = now;
      this.points.push({ x: e.clientX, y: e.clientY, t: now });
      if (this.points.length > 150) {
        this.points.shift();
      }
    };

    const onClick = () => {
      const now = performance.now();
      this.clickTimestamps.push(now);
      if (this.clickTimestamps.length > 50) {
        this.clickTimestamps.shift();
      }
      if (this.lastMoveAt === 0 || now - this.lastMoveAt > 15000) {
        this.clickWithoutMove++;
      }
    };

    const onKeyDown = () => {
      const now = performance.now();
      if (this.lastKeyAt > 0) {
        const delta = now - this.lastKeyAt;
        if (delta > 5 && delta < 2000) {
          this.keyDeltas.push(delta);
          if (this.keyDeltas.length > 60) {
            this.keyDeltas.shift();
          }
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

  stop(): void {
    for (const off of this.listeners) off();
    this.listeners = [];
    this.active = false;
  }

  reset(): void {
    this.points = [];
    this.clickTimestamps = [];
    this.clickWithoutMove = 0;
    this.lastMoveAt = 0;
    this.keyDeltas = [];
    this.lastKeyAt = 0;
    this.scrollEvents = 0;
  }

  getSummary(): BehavioralSummary {
    const anomalies: string[] = [];
    let straightSegments = 0;
    let totalSegments = 0;
    const velocities: number[] = [];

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
        const cross = Math.abs(dx1 * dy2 - dy1 * dx2);
        const sinAngle = cross / (len1 * len2);
        if (sinAngle < 0.015) {
          straightSegments++;
        }
      }

      const dt = p2.t - p1.t;
      if (dt > 0) {
        velocities.push(len2 / dt);
      }
    }

    const straightLineRatio =
      totalSegments > 0 ? Math.round((straightSegments / totalSegments) * 1000) / 1000 : 0;

    let velocityVariance = 0;
    if (velocities.length > 2) {
      const mean = velocities.reduce((a, b) => a + b, 0) / velocities.length;
      velocityVariance =
        Math.round(
          (velocities.reduce((sum, v) => sum + (v - mean) ** 2, 0) / velocities.length) * 1000
        ) / 1000;
    }

    let meanClickDelayMs = 0;
    if (this.clickTimestamps.length >= 2) {
      const delays: number[] = [];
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
      const keyVariance =
        this.keyDeltas.reduce((s, d) => s + (d - meanKey) ** 2, 0) / this.keyDeltas.length;
      if (Math.sqrt(keyVariance) < 4) {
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
