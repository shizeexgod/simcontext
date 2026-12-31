import { getEncoding } from 'js-tiktoken';

let encoder: ReturnType<typeof getEncoding> | null = null;

function getEncoder() {
  if (!encoder) {
    // cl100k_base is the encoding used by GPT-4 / many current models
    encoder = getEncoding('cl100k_base');
  }
  return encoder;
}

/** Count tokens with the real cl100k_base tokenizer. */
export function countTokens(text: string): number {
  if (!text) return 0;
  // Context and handoff notes are literal data, never special control tokens.
  return getEncoder().encode(text, [], []).length;
}

/** Estimate tokens from byte length (fallback / comparison). ~4 chars per token. */
export function estimateTokensFromBytes(bytes: number): number {
  return Math.ceil(bytes / 4);
}

export interface TokenCounts {
  exact: number;
  estimated: number;
  method: 'cl100k_base';
}

export function measureText(text: string): TokenCounts {
  const exact = countTokens(text);
  const estimated = estimateTokensFromBytes(Buffer.byteLength(text, 'utf8'));
  return { exact, estimated, method: 'cl100k_base' };
}
