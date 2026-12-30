import type { ProjectManifest, ProjectResource } from '../contracts/index.js';

export type RankingMethod = 'keyword-overlap' | 'tfidf-lite';

function tokenize(s: string): string[] {
  return s.toLowerCase().normalize('NFC').split(/[^a-z0-9а-яё]+/i).filter(t => t.length > 2);
}

/** Classic keyword hit count. */
export function scoreKeyword(text: string, queryTokens: Set<string>): number {
  const tokens = new Set(tokenize(text));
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
  for (const r of manifest.resources) docs.push(tokenize(`${r.id} ${r.description} ${r.kind}`));
  for (const d of manifest.documentation) docs.push(tokenize(`${d.title} ${d.excerpt}`));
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
  const tokens = tokenize(text);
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
    return { item: r, score: base + boost, id: r.id };
  }).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
