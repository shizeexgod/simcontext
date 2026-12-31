import type { ProjectManifest, ProjectResource } from '../contracts/index.js';
import { Documentation } from '../contracts/index.js';
import type { z } from 'zod';
import { countTokens, estimateTokensFromBytes } from './tokens.js';
import { buildIdf, rankResources, scoreKeyword, scoreTfidf, tokenizeContextText, type RankingMethod } from './ranking.js';

type DocType = z.infer<typeof Documentation>;

export interface AdaptiveRequest {
  query: string;
  language?: string | undefined;
  maxResources?: number;
  maxDocs?: number;
  maxBytes?: number;
  method?: RankingMethod;
}

export interface AdaptiveResult {
  query: string;
  selectedResources: string[];
  selectedDocs: Array<{ id: string; language: string; title: string; excerpt: string }>;
  totalResources: number;
  totalDocs: number;
  estimatedBytes: number;
  estimatedTokens: number;
  exactTokens: number;
  fullEstimatedBytes: number;
  fullEstimatedTokens: number;
  fullExactTokens: number;
  savingsRatio: number;
  tokenMethod: 'cl100k_base';
  provenance: { method: string; queryTokens: string[] };
}

function payload(resources: readonly ProjectResource[], documentation: readonly DocType[]): string {
  return JSON.stringify({
    resources: resources.map(r => ({ id: r.id, kind: r.kind, description: r.description, dependencies: r.dependencies })),
    documentation: documentation.map(d => ({ id: d.id, language: d.language, title: d.title, excerpt: d.excerpt })),
  });
}

export function selectAdaptiveContext(
  manifest: ProjectManifest,
  req: AdaptiveRequest
): AdaptiveResult {
  const maxResources = Math.min(req.maxResources ?? 8, 16);
  const maxDocs = Math.min(req.maxDocs ?? 6, 12);
  const maxBytes = req.maxBytes ?? 12_000;
  if (!Number.isInteger(maxBytes) || maxBytes < 64 || maxBytes > 32_000) throw new RangeError('maxBytes must be an integer between 64 and 32000.');
  // Keep the provenance bounded by the public MCP output contract.
  const queryTokens = new Set([...new Set(tokenizeContextText(req.query))].slice(0, 64));

  const method: RankingMethod = req.method ?? 'keyword-overlap';
  const configured = new Set(manifest.config.resources ?? []);
  const idf = method === 'tfidf-lite' ? buildIdf(manifest) : new Map<string, number>();
  const ranked = rankResources(manifest.resources, queryTokens, method, idf, configured);
  const selectedRes: ProjectResource[] = [];
  const selectedDocs: DocType[] = [];
  const selectedIds = new Set<string>();
  const resourcesById = new Map(manifest.resources.map(r => [r.id, r]));
  const fits = (resources: readonly ProjectResource[], docs: readonly DocType[]) =>
    Buffer.byteLength(payload(resources, docs), 'utf8') <= maxBytes;

  function include(r: ProjectResource): boolean {
    if (selectedIds.has(r.id)) return true;
    if (selectedRes.length >= maxResources || !fits([...selectedRes, r], selectedDocs)) return false;
    selectedRes.push(r);
    selectedIds.add(r.id);
    return true;
  }

  for (const item of ranked) {
    if (selectedRes.length >= maxResources) break;
    if (!include(item.item)) continue;
    // Reserve room for known prerequisites of a relevant resource before
    // unrelated lower-ranked resources. Breadth first, bounded by the same byte
    // and count limits. Missing dependencies and cycles remain graph diagnostics.
    const queue = [...item.item.dependencies];
    const visited = new Set<string>([item.id]);
    for (let i = 0; i < queue.length && selectedRes.length < maxResources; i++) {
      const depId = queue[i]!;
      if (visited.has(depId)) continue;
      visited.add(depId);
      const dep = resourcesById.get(depId);
      if (dep && include(dep)) queue.push(...dep.dependencies);
    }
  }

  const docCandidates = manifest.documentation
    .filter(d => !req.language || d.language === req.language)
    .map(d => {
      const text = `${d.title} ${d.excerpt}`;
      const lexical = method === 'tfidf-lite' ? scoreTfidf(text, queryTokens, idf) : scoreKeyword(text, queryTokens);
      return { doc: d, matched: lexical > 0, score: lexical + (selectedIds.has(d.id) ? 2 : 0) };
    })
    .sort((a, b) => Number(b.matched) - Number(a.matched) || b.score - a.score ||
      a.doc.id.localeCompare(b.doc.id) || a.doc.language.localeCompare(b.doc.language));

  for (const item of docCandidates) {
    if (selectedDocs.length >= maxDocs) break;
    if (!fits(selectedRes, [...selectedDocs, item.doc])) continue;
    selectedDocs.push(item.doc);
  }

  const selectedPayload = payload(selectedRes, selectedDocs);
  const fullPayload = payload(manifest.resources, manifest.documentation);

  const estimatedBytes = Buffer.byteLength(selectedPayload, 'utf8');
  const fullEstimatedBytes = Buffer.byteLength(fullPayload, 'utf8');
  const exactTokens = countTokens(selectedPayload);
  const fullExactTokens = countTokens(fullPayload);
  const estimatedTokens = estimateTokensFromBytes(estimatedBytes);
  const fullEstimatedTokens = estimateTokensFromBytes(fullEstimatedBytes);
  const savingsRatio = fullExactTokens > 0 ? 1 - exactTokens / fullExactTokens : 0;

  return {
    query: req.query,
    selectedResources: selectedRes.map(r => r.id),
    selectedDocs: selectedDocs.map(d => ({
      id: d.id,
      language: d.language,
      title: d.title,
      excerpt: d.excerpt,
    })),
    totalResources: manifest.resources.length,
    totalDocs: manifest.documentation.length,
    estimatedBytes,
    estimatedTokens,
    exactTokens,
    fullEstimatedBytes,
    fullEstimatedTokens,
    fullExactTokens,
    savingsRatio: Math.round(savingsRatio * 1000) / 1000,
    tokenMethod: 'cl100k_base' as const,
    provenance: { method: method === 'tfidf-lite' ? 'tfidf-lite+priority' : 'keyword-overlap+priority', queryTokens: [...queryTokens].sort() },
  };
}
