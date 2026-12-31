#!/usr/bin/env node
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from '../mcp/server.js';
import { DemoAdapter } from '../adapters/demo.js';
import { SnapshotAdapter } from '../adapters/snapshot.js';
import { loadManifest } from '../project/manifest.js';
import { analyzeGraph } from '../project/graph.js';
import { generateInspectorHtml } from '../inspector/generate.js';
import { exportObsidianVault } from '../obsidian/export.js';
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
try {
  if (!args.length || (args.length === 1 && args[0] === '--demo')) {
    serveStdio(() => createServer(new DemoAdapter()));
  } else if (args.length === 2 && (args[0] === '--manifest' || args[0] === '--check-manifest' || args[0] === '--inspect' || args[0] === '--obsidian') && args[1]) {
    const snap = await loadManifest(args[1]);
    const adapter = new SnapshotAdapter(snap);
    if (args[0] === '--manifest') {
      serveStdio(() => createServer(adapter));
    } else if (args[0] === '--check-manifest') {
      const result = await adapter.invoke('validate_project_config', {}, new AbortController().signal);
      const graph = analyzeGraph(snap.manifest.resources);
      console.log(JSON.stringify({
        source: 'local-manifest',
        example: adapter.descriptor.example,
        snapshotId: snap.snapshotId,
        manifestVersion: snap.manifest.manifestVersion,
        valid: result.data.valid && graph.valid,
        config: result.data,
        graph,
      }, null, 2));
      if (!result.data.valid || !graph.valid) process.exitCode = 2;
    } else if (args[0] === '--inspect') {
      const graph = analyzeGraph(snap.manifest.resources);
      const html = generateInspectorHtml(graph, snap.manifest.resources, snap.manifest.project.name);
      const out = args[2] ?? 'inspector.html';
      writeFileSync(out, html, 'utf8');
      console.log(`Wrote ${out} (${graph.resourceCount} resources, valid=${graph.valid})`);
    } else if (args[0] === '--obsidian') {
      const out = args[2] ?? 'obsidian-vault';
      const result = exportObsidianVault(snap.manifest, out);
      console.log(`Wrote Obsidian vault to ${out} (${result.files} files). Open the folder in Obsidian.`);
    }
  } else {
    console.error('Usage: simcontext [--demo | --manifest <json> | --check-manifest <json> | --inspect <json> [out.html] | --obsidian <json> [outDir]]');
    process.exitCode = 2;
  }
} catch {
  console.error('SimContext: cannot start or validate the selected context. Use a readable regular UTF-8 JSON export matching manifest v1 (max 256 KiB).');
  process.exitCode = 1;
}
