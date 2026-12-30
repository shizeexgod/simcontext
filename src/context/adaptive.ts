import type { ProjectManifest, ProjectResource } from '../contracts/index.js';
import { Documentation } from '../contracts/index.js';
import type { z } from 'zod';
type DocType = z.infer<typeof Documentation>;

export interface AdaptiveRequest {
  query: string;
  language?: string | undefined;
  maxResources?: number;
  maxDocs?: number;
  maxBytes?: number;
}

export interface AdaptiveResult {
  query: string;
  selectedResources: string[];
  selectedDocs: Array<{ id: string; language: string; title: string; excerpt: string }>;
  totalResources: number;
  totalDocs: number;
  estimatedBytes: number;
  savingsRatio: number;
  provenance: { method: 'keyword-overlap'; queryTokens: string[] };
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

  const resourceScores = manifest.resources.map(r => ({
    id: r.id,
    score: score(`${r.id} ${r.description} ${r.kind}`, queryTokens) + (r.dependencies.length === 0 ? 0.5 : 0),
    resource: r,
  }));
  resourceScores.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

  const selectedRes: ProjectResource[] = [];
  const selectedDocs: DocType[] = [];
  let bytes = 0;

  for (const item of resourceScores) {
    if (selectedRes.length >= maxResources) break;
    const add = JSON.stringify({ id: item.id, description: item.resource.description }).length;
    if (bytes + add > maxBytes) continue;
    selectedRes.push(item.resource);
    bytes += add;
  }

  // Prefer docs that match selected resources or query
  const docCandidates = manifest.documentation
    .filter(d => !req.language || d.language === req.language)
    .map(d => ({
      doc: d,
      score: score(`${d.title} ${d.excerpt}`, queryTokens) + (selectedRes.some(r => r.id === d.id) ? 2 : 0),
    }))
    .sort((a, b) => b.score - a.score || a.doc.id.localeCompare(b.doc.id));

  for (const item of docCandidates) {
    if (selectedDocs.length >= maxDocs) break;
    const add = item.doc.excerpt.length + item.doc.title.length;
    if (bytes + add > maxBytes) continue;
    selectedDocs.push(item.doc);
    bytes += add;
  }

  const fullBytes = JSON.stringify({
    resources: manifest.resources,
    documentation: manifest.documentation,
  }).length;
  const savingsRatio = fullBytes > 0 ? 1 - bytes / fullBytes : 0;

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
    estimatedBytes: bytes,
    savingsRatio: Math.round(savingsRatio * 1000) / 1000,
    provenance: { method: 'keyword-overlap', queryTokens: [...queryTokens].sort() },
  };
}
