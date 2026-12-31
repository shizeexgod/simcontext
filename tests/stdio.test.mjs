import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/client';
import {StdioClientTransport} from '@modelcontextprotocol/client/stdio';
import {TOOL_NAMES, Outputs} from '../dist/index.js';

const cli = process.env.SIMCONTEXT_TEST_INSTALLED_CLI ?? fileURLToPath(new URL('../dist/cli/index.js',import.meta.url));
for (const mode of ['auto','legacy']) {
  test('official MCP client stdio '+mode+': discovery and every read-only tool', {timeout: 15000}, async () => {
    const client = new Client({name:'simcontext-test-client',version:'0.4.0'},{versionNegotiation:{mode}});
    const transport = new StdioClientTransport({command:process.execPath,args:[cli,'--demo'],env:{PATH:process.env.PATH??''}});
    try {
      await client.connect(transport);
      const listing = await client.listTools();
      assert.deepEqual(listing.tools.map(t=>t.name).sort(),[...TOOL_NAMES].sort());
      for (const tool of listing.tools) {
        assert.equal(tool.annotations?.readOnlyHint,true);
        assert.equal(tool.annotations?.openWorldHint,false);
        assert.ok(tool.inputSchema);
        assert.ok(tool.outputSchema);
      }
      const args = {
        get_project_info: {}, search_sdk_docs:{query:'demo'}, inspect_resource:{resourceId:'demo-ui'},
        validate_project_config:{}, get_dev_status:{}, get_diagnostics:{limit:1}, analyze_resource_graph:{}, get_adaptive_context:{query:'inventory'}, analyze_impact:{resourceId:'demo-world'}, get_agent_briefing:{},
      };
      for (const name of TOOL_NAMES) {
        const result = await client.callTool({name,arguments:args[name]});
        assert.equal(result.isError??false,false,name);
        const parsed = Outputs[name].parse(result.structuredContent);
        assert.equal(parsed.source,'synthetic-demo');
        assert.equal(parsed.contractVersion,'0.4.0');
        assert.deepEqual(JSON.parse(result.content[0].text),parsed);
      }
      const budget = await client.callTool({name:'get_adaptive_context',arguments:{query:'world',method:'tfidf-lite',maxBytes:120}});
      assert.equal(budget.isError??false,false);
      const bounded=Outputs.get_adaptive_context.parse(budget.structuredContent);
      assert.ok(bounded.data.estimatedBytes<=120);
      assert.equal(bounded.data.provenance.method,'tfidf-lite+priority');
      const badBudget=await client.callTool({name:'get_adaptive_context',arguments:{query:'world',maxBytes:63}});
      assert.equal(badBudget.isError,true);
      const invalid = await client.callTool({name:'inspect_resource',arguments:{resourceId:'does-not-exist'}});
      assert.equal(invalid.isError,true);
      assert.match(invalid.content[0].text,/not_available/);
      const path = await client.callTool({name:'inspect_resource',arguments:{resourceId:'../bad'}});
      assert.equal(path.isError,true);
      const secret = await client.callTool({name:'validate_project_config',arguments:{config:{apiKey:'synthetic-test-value-not-real'}}});
      assert.equal(secret.isError,true);
      assert.ok(!JSON.stringify(secret).includes('synthetic-test-value-not-real'));
      await assert.rejects(() => client.callTool({name:'unknown_tool',arguments:{}}));
    } finally { await client.close(); }
  });
}
