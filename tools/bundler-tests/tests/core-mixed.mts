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
assert.equal((await aiFromCore.jsonSchema).type, 'object');
assert.equal((await coreFromAi.jsonSchema).type, 'object');
assert.equal((await coreFromZod.jsonSchema).type, 'object');

const gatewayInput = ai.gateway.tools.browserbaseFetch().inputSchema;
const aiFromGateway = ai.asSchema(gatewayInput);
const coreFromGateway = core.asSchema(gatewayInput);
const coreGatewayCheck: CoreSchema<typeof aiFromGateway._type> = aiFromGateway;
const aiGatewayCheck: AiSchema<typeof coreFromGateway._type> = coreFromGateway;
assert.equal((await coreGatewayCheck.jsonSchema).type, 'object');
assert.equal((await aiGatewayCheck.jsonSchema).type, 'object');

const ownCore = core.tool({
  inputSchema: fromCore,
  execute: async ({ n }) => n,
});
const ownAi = ai.tool({
  inputSchema: fromAi,
  execute: async ({ s }) => s,
});
const coreFromAiTool = core.tool({
  inputSchema: fromAi,
  execute: async ({ s }) => s.toUpperCase(),
});
const aiFromCoreTool = ai.tool({
  inputSchema: fromCore,
  execute: async ({ n }) => n * 2,
});
const coreFromZodTool = core.tool({
  inputSchema: fromZod,
  execute: async ({ s }) => `#${s}`,
});
const aiSet: AiToolSet = {
  ownCore,
  ownAi,
  coreFromAiTool,
  aiFromCoreTool,
  coreFromZodTool,
};
const coreSet: CoreToolSet = {
  ownCore,
  ownAi,
  coreFromAiTool,
  aiFromCoreTool,
  coreFromZodTool,
};
assert.equal(Object.keys(aiSet).length, Object.keys(coreSet).length);

assert.strictEqual(core.NoSuchToolError, ai.NoSuchToolError);
assert.ok(
  new core.NoSuchToolError({ toolName: 'x' }) instanceof ai.NoSuchToolError,
);
assert.ok(
  new ai.NoSuchToolError({ toolName: 'y' }) instanceof core.NoSuchToolError,
);
