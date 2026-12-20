import crypto from 'node:crypto';

/**
 * Verifies a SHA-256 Proof-of-Work payload emitted by BotDetect v2.0.
 *
 * Prevents trivial curl/replay spoofing by ensuring the client actually computed
 * the digest matching the server-issued single-use challenge token.
 */
export function verifyProofOfWork({
  expectedChallenge,
  verdict,
  score,
  nonce,
  digest,
  difficulty = 2
}) {
  if (
    typeof expectedChallenge !== 'string' ||
    typeof verdict !== 'string' ||
    typeof score !== 'number' ||
    typeof nonce !== 'string' ||
    typeof digest !== 'string'
  ) {
    return { valid: false, reason: 'Malformed proof payload' };
  }

  if (!['human', 'suspicious', 'bot'].includes(verdict)) {
    return { valid: false, reason: 'Invalid verdict value' };
  }

  if (score < 0 || score > 100 || !Number.isFinite(score)) {
    return { valid: false, reason: 'Invalid score range' };
  }

  const requiredPrefix = '0'.repeat(Math.max(0, Math.min(difficulty, 5)));
  if (!digest.startsWith(requiredPrefix)) {
    return { valid: false, reason: 'Proof does not satisfy difficulty target' };
  }

  const computed = crypto
    .createHash('sha256')
    .update(`${expectedChallenge}:${verdict}:${score}:${nonce}`)
    .digest('hex');

  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(digest, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: 'Digest mismatch' };
  }

  return { valid: true, verdict, score };
}

if (process.argv.includes('--self-test')) {
  const challenge = crypto.randomBytes(16).toString('hex');
  let nonce = 0;
  let digest = '';
  while (true) {
    digest = crypto
      .createHash('sha256')
      .update(`${challenge}:human:8:${nonce.toString(36)}`)
      .digest('hex');
    if (digest.startsWith('00')) break;
    nonce++;
  }
  const result = verifyProofOfWork({
    expectedChallenge: challenge,
    verdict: 'human',
    score: 8,
    nonce: nonce.toString(36),
    digest,
    difficulty: 2
  });
  console.log('Self-test result:', result);
  if (!result.valid) process.exit(1);
}
