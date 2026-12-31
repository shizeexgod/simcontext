import type { ProjectManifest, ProjectResource } from '../contracts/index.js';

export type RankingMethod = 'keyword-overlap' | 'tfidf-lite';

/** Normalize Unicode words and use overlapping Han bigrams for unspaced text.
 * This is deterministic lexical indexing, not semantic stemming or translation.
 */
export function tokenizeContextText(text: string): string[] {
  const tokens: string[] = [];
  for (const word of text.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? []) {
    for (const part of word.match(/\p{Script=Han}+|[^\p{Script=Han}]+/gu) ?? []) {
      const chars = [...part];
      if (/^\p{Script=Han}/u.test(part)) {
        if (chars.length === 1) tokens.push(part);
        else for (let i = 0; i + 1 < chars.length; i++) tokens.push(chars[i]! + chars[i + 1]!);
      } else if (chars.length >= 2) {
        tokens.push(part);
      }
    }
  }
  return tokens;
}

/** Classic keyword hit count. */
export function scoreKeyword(text: string, queryTokens: Set<string>): number {
  const tokens = new Set(tokenizeContextText(text));
  let hits = 0;
  for (const t of queryTokens) if (tokens.has(t)) hits++;
  return hits;
}

/**
 * Lightweight TF-IDF-style score over the current manifest only.
 * No external corpus. IDF is computed from the resources + docs in this snapshot.
 */
export function buildIdf(manifest: ProjectManifest): Map<string, number> {
  const docs: string[][] = [];
  for (const r of manifest.resources) docs.push(tokenizeContextText(`${r.id} ${r.description} ${r.kind}`));
  for (const d of manifest.documentation) docs.push(tokenizeContextText(`${d.title} ${d.excerpt}`));
  const df = new Map<string, number>();
  for (const tokens of docs) {
    for (const t of new Set(tokens)) df.set(t, (df.get(t) ?? 0) + 1);
  }
  const n = Math.max(docs.length, 1);
  const idf = new Map<string, number>();
  for (const [t, c] of df) idf.set(t, Math.log((n + 1) / (c + 1)) + 1);
  return idf;
}

export function scoreTfidf(text: string, queryTokens: Set<string>, idf: Map<string, number>): number {
  const tokens = tokenizeContextText(text);
  if (!tokens.length) return 0;
  const tf = new Map<string, number>();
  for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
  let score = 0;
  for (const q of queryTokens) {
    const termTf = tf.get(q) ?? 0;
    if (termTf === 0) continue;
    const termIdf = idf.get(q) ?? 1;
    score += (termTf / tokens.length) * termIdf;
  }
  return score;
}

export interface RankedItem<T> {
  item: T;
  score: number;
  id: string;
}

export function rankResources(
  resources: readonly ProjectResource[],
  queryTokens: Set<string>,
  method: RankingMethod,
  idf: Map<string, number>,
  configured: Set<string>
): RankedItem<ProjectResource>[] {
  return resources.map(r => {
    const text = `${r.id} ${r.description} ${r.kind}`;
    const base = method === 'tfidf-lite'
      ? scoreTfidf(text, queryTokens, idf)
      : scoreKeyword(text, queryTokens);
    const boost = (configured.has(r.id) ? 0.5 : 0) + (r.dependencies.length === 0 ? 0.1 : 0);
    return { item: r, score: base + boost, id: r.id, matched: base > 0 };
  }).sort((a, b) => Number(b.matched) - Number(a.matched) || b.score - a.score || a.id.localeCompare(b.id))
    .map(({ item, score, id }) => ({ item, score, id }));
}
