import type { ProjectManifest, ProjectResource } from '../contracts/index.js';
import { Documentation } from '../contracts/index.js';
import type { z } from 'zod';
import { countTokens, estimateTokensFromBytes } from './tokens.js';
import { buildIdf, rankResources, type RankingMethod } from './ranking.js';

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

function tokenize(s: string): Set<string> {
  return new Set(
    s.toLowerCase()
      .normalize('NFC')
      .split(/[^a-z0-9а-яё]+/i)
      .filter(t => t.length > 2)
  );
}

function score(text: string, queryTokens: Set<string>): number {
  const tokens = tokenize(text);
  let hits = 0;
  for (const t of queryTokens) if (tokens.has(t)) hits++;
  return hits;
}

export function selectAdaptiveContext(
  manifest: ProjectManifest,
  req: AdaptiveRequest
): AdaptiveResult {
  const maxResources = Math.min(req.maxResources ?? 8, 16);
  const maxDocs = Math.min(req.maxDocs ?? 6, 12);
  const maxBytes = Math.min(req.maxBytes ?? 12_000, 32_000);
  const queryTokens = tokenize(req.query);

  const method: RankingMethod = req.method ?? 'keyword-overlap';
  const configured = new Set(manifest.config.resources ?? []);
  const idf = method === 'tfidf-lite' ? buildIdf(manifest) : new Map<string, number>();
  const ranked = rankResources(manifest.resources, queryTokens, method, idf, configured);
  const resourceScores = ranked.map(r => ({ id: r.id, score: r.score, resource: r.item }));

  const selectedRes: ProjectResource[] = [];
  const selectedDocs: DocType[] = [];
  let bytes = 0;

  for (const item of resourceScores) {
    if (selectedRes.length >= maxResources) break;
    const add = JSON.stringify({ id: item.id, kind: item.resource.kind, description: item.resource.description }).length;
    if (bytes + add > maxBytes) continue;
    selectedRes.push(item.resource);
    bytes += add;
  }

  // Always include direct dependencies of selected resources if space allows
  const selectedIds = new Set(selectedRes.map(r => r.id));
  for (const r of selectedRes) {
    for (const dep of r.dependencies) {
      if (selectedIds.has(dep)) continue;
      const depRes = manifest.resources.find(x => x.id === dep);
      if (!depRes || selectedRes.length >= maxResources) continue;
      const add = JSON.stringify({ id: dep, description: depRes.description }).length;
      if (bytes + add > maxBytes) continue;
      selectedRes.push(depRes);
      selectedIds.add(dep);
      bytes += add;
    }
  }

  const docCandidates = manifest.documentation
    .filter(d => !req.language || d.language === req.language)
    .map(d => ({
      doc: d,
      score: score(`${d.title} ${d.excerpt}`, queryTokens) + (selectedIds.has(d.id) ? 2 : 0),
    }))
    .sort((a, b) => b.score - a.score || a.doc.id.localeCompare(b.doc.id));

  for (const item of docCandidates) {
    if (selectedDocs.length >= maxDocs) break;
    const add = item.doc.excerpt.length + item.doc.title.length + 32;
    if (bytes + add > maxBytes) continue;
    selectedDocs.push(item.doc);
    bytes += add;
  }

  const selectedPayload = JSON.stringify({
    resources: selectedRes.map(r => ({ id: r.id, kind: r.kind, description: r.description, dependencies: r.dependencies })),
    documentation: selectedDocs.map(d => ({ id: d.id, language: d.language, title: d.title, excerpt: d.excerpt })),
  });
  const fullPayload = JSON.stringify({
    resources: manifest.resources.map(r => ({ id: r.id, kind: r.kind, description: r.description, dependencies: r.dependencies })),
    documentation: manifest.documentation.map(d => ({ id: d.id, language: d.language, title: d.title, excerpt: d.excerpt })),
  });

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
