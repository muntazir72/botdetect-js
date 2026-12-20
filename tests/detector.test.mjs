import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import BotDetect from '../dist/botdetect.js';
import { verifyProofOfWork } from '../server/verify.mjs';

test('exposes v2.0.0 API surface and 24 registered signal definitions', () => {
  assert.equal(BotDetect.VERSION, '2.0.0');
  assert.ok(BotDetect.SIGNAL_DEFINITIONS.length >= 23);
  assert.equal(typeof BotDetect.analyze, 'function');
  assert.equal(typeof BotDetect.generateProofOfWork, 'function');
});

test('clean human browser receives score 0 and verdict "human"', () => {
  const cleanSignals = [
    { id: 'webdriver', detected: false, weight: 60, category: 'automation', severity: 'critical', description: 'wd' },
    { id: 'headlessUserAgent', detected: false, weight: 55, category: 'automation', severity: 'critical', description: 'ua' },
    { id: 'cdpRuntimeLeak', detected: false, weight: 45, category: 'cdp', severity: 'high', description: 'cdp' }
  ];
  const report = BotDetect.detector.evaluate(cleanSignals, { sampleCount: 20, humanScore: 100 });
  assert.equal(report.score, 0);
  assert.equal(report.verdict, 'human');
  assert.equal(report.isBot, false);
  assert.equal(report.confidence, 'high');
});

test('single weak signal (noHovermq) does NOT falsely flag mobile user as bot', () => {
  const signals = [
    { id: 'noHovermq', detected: true, weight: 5, category: 'environment', severity: 'low', description: 'touch' }
  ];
  const report = BotDetect.detector.evaluate(signals);
  assert.equal(report.score, 5);
  assert.equal(report.verdict, 'human');
  assert.equal(report.isBot, false);
});

test('medium signals push verdict to "suspicious" before crossing bot threshold', () => {
  const signals = [
    { id: 'webglSoftwareRenderer', detected: true, weight: 25, category: 'graphics', severity: 'medium', description: 'sw' },
    { id: 'navigatorConsistency', detected: true, weight: 20, category: 'environment', severity: 'medium', description: 'lang' }
  ];
  const report = BotDetect.detector.evaluate(signals);
  assert.equal(report.score, 45);
  assert.equal(report.verdict, 'suspicious');
  assert.equal(report.isBot, false);
});

test('headless Firefox combo bonus triggers high-confidence bot verdict', () => {
  const signals = [
    { id: 'firefoxDevTools', detected: true, weight: 10, category: 'cdp', severity: 'low', description: 'ff' },
    { id: 'hiddenScroll', detected: true, weight: 8, category: 'environment', severity: 'low', description: 'scroll' },
    { id: 'noHovermq', detected: true, weight: 5, category: 'environment', severity: 'low', description: 'hover' }
  ];
  const report = BotDetect.detector.evaluate(signals);
  assert.ok(report.score >= 60);
  assert.equal(report.verdict, 'bot');
  assert.equal(report.isBot, true);
});

test('behavioral tracker penalizes straight-line robotic mouse trajectories', () => {
  const tracker = new BotDetect.BehavioralTracker();
  for (let i = 0; i < 25; i++) {
    tracker.points.push({ x: i * 10, y: i * 10, t: i * 16 });
  }
  const summary = tracker.getSummary();
  assert.ok(summary.straightLineRatio > 0.9);
  assert.ok(summary.humanScore < 70);
  assert.ok(summary.anomalies.length >= 1);
});

test('SHA-256 Proof-of-Work verifier accepts valid digest and rejects tampering', () => {
  const challenge = crypto.randomBytes(12).toString('hex');
  let nonce = 0;
  let digest = '';
  while (true) {
    digest = crypto
      .createHash('sha256')
      .update(`${challenge}:bot:85:${nonce.toString(36)}`)
      .digest('hex');
    if (digest.startsWith('00')) break;
    nonce++;
  }

  const valid = verifyProofOfWork({
    expectedChallenge: challenge,
    verdict: 'bot',
    score: 85,
    nonce: nonce.toString(36),
    digest,
    difficulty: 2
  });
  assert.equal(valid.valid, true);

  const tampered = verifyProofOfWork({
    expectedChallenge: challenge,
    verdict: 'human',
    score: 5,
    nonce: nonce.toString(36),
    digest,
    difficulty: 2
  });
  assert.equal(tampered.valid, false);
});
