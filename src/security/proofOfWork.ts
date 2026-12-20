import { Verdict } from '../types';

export interface ProofPayload {
  token: string;
  verdict: Verdict;
  score: number;
  nonce: string;
  digest: string;
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  throw new Error('Web Crypto API is unavailable in this environment.');
}

/**
 * Generates a lightweight SHA-256 Proof-of-Work token binding the server challenge,
 * bot-detection verdict, and score. Pairs directly with server/verify.mjs.
 */
export async function generateProofOfWork(
  serverChallenge: string,
  verdict: Verdict,
  score: number,
  difficulty = 2
): Promise<ProofPayload> {
  const prefix = '0'.repeat(Math.max(0, Math.min(difficulty, 5)));
  let nonce = 0;

  while (nonce < 500000) {
    const nonceStr = nonce.toString(36);
    const digest = await sha256Hex(`${serverChallenge}:${verdict}:${score}:${nonceStr}`);
    if (digest.startsWith(prefix)) {
      return {
        token: serverChallenge,
        verdict,
        score,
        nonce: nonceStr,
        digest
      };
    }
    nonce++;
  }

  throw new Error('Proof-of-work search limit exceeded');
}
