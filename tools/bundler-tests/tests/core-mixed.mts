import assert from 'node:assert/strict';
import * as core from '@ai-sdk/core';
import type {
  Schema as CoreSchema,
  ToolSet as CoreToolSet,
} from '@ai-sdk/core';
import * as ai from 'ai';
import type { Schema as AiSchema, ToolSet as AiToolSet } from 'ai';
import { z } from 'zod/v4';

const fromCore = core.jsonSchema<{ n: number }>({
  type: 'object',
  properties: { n: { type: 'integer' } },
});
const fromAi = ai.jsonSchema<{ s: string }>({
  type: 'object',
  properties: { s: { type: 'string' } },
});
const fromZod = ai.zodSchema(z.object({ s: z.string() }));

const aiFromCore: AiSchema<{ n: number }> = ai.asSchema(fromCore);
const coreFromAi: CoreSchema<{ s: string }> = core.asSchema(fromAi);
const coreFromZod: CoreSchema<{ s: string }> = core.asSchema(fromZod);
assert.strictEqual(aiFromCore, fromCore);
assert.strictEqual(coreFromAi, fromAi);
assert.strictEqual(coreFromZod, fromZod);
assert.equal((await aiFromCore.jsonSchema).type, 'object');
assert.equal((await coreFromAi.jsonSchema).type, 'object');
assert.deepEqual(await coreFromZod.validate?.({ s: 'ok' }), {
  success: true,
  value: { s: 'ok' },
});

const gatewayInput = ai.gateway.tools.browserbaseFetch().inputSchema;
const aiFromGateway = ai.asSchema(gatewayInput);
const coreFromGateway = core.asSchema(gatewayInput);
const coreGatewayCheck: CoreSchema<typeof aiFromGateway._type> = aiFromGateway;
const aiGatewayCheck: AiSchema<typeof coreFromGateway._type> = coreFromGateway;
assert.strictEqual(coreGatewayCheck, aiGatewayCheck);
assert.equal((await coreGatewayCheck.jsonSchema).type, 'object');

const tools = {
  ownCore: core.tool({ inputSchema: fromCore, execute: async ({ n }) => n }),
  ownAi: ai.tool({ inputSchema: fromAi, execute: async ({ s }) => s }),
  coreFromAi: core.tool({
    inputSchema: fromAi,
    execute: async ({ s }) => s.toUpperCase(),
  }),
  aiFromCore: ai.tool({
    inputSchema: fromCore,
    execute: async ({ n }) => n * 2,
  }),
  coreFromZod: core.tool({
    inputSchema: fromZod,
    execute: async ({ s }) => `#${s}`,
  }),
} satisfies AiToolSet & CoreToolSet;
assert.strictEqual(ai.asSchema(tools.ownCore.inputSchema), fromCore);
assert.strictEqual(core.asSchema(tools.ownAi.inputSchema), fromAi);
assert.strictEqual(core.asSchema(tools.coreFromZod.inputSchema), fromZod);

assert.strictEqual(core.NoSuchToolError, ai.NoSuchToolError);
const fromCoreErr = new core.NoSuchToolError({ toolName: 'x' });
const fromAiErr = new ai.NoSuchToolError({ toolName: 'y' });
assert.ok(fromCoreErr instanceof ai.NoSuchToolError);
assert.ok(fromAiErr instanceof core.NoSuchToolError);
assert.ok(ai.NoSuchToolError.isInstance(fromCoreErr));
assert.ok(core.NoSuchToolError.isInstance(fromAiErr));
