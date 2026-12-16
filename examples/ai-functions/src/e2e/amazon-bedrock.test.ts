import 'dotenv/config';
import { expect, it } from 'vitest';
import { amazonBedrock as provider } from '@ai-sdk/amazon-bedrock';
import { generateText, jsonSchema, tool, type APICallError } from 'ai';
import {
  createFeatureTestSuite,
  createLanguageModelWithCapabilities,
  createEmbeddingModelWithCapabilities,
  defaultChatModelCapabilities,
} from './feature-test-suite';

const createChatModel = (
  modelId: string,
  capabilities = defaultChatModelCapabilities,
) => createLanguageModelWithCapabilities(provider(modelId), capabilities);

createFeatureTestSuite({
  name: 'Amazon Bedrock',
  models: {
    invalidModel: provider('no-such-model'),
    languageModels: [
      createChatModel('meta.llama3-1-8b-instruct-v1:0', [
        'textCompletion',
        'toolCalls',
      ]),
      createChatModel('amazon.titan-text-express-v1', ['textCompletion']),
    ],
    embeddingModels: [
      createEmbeddingModelWithCapabilities(
        provider.embeddingModel('amazon.titan-embed-text-v2:0'),
      ),
    ],
  },
  timeout: 60000,
  customAssertions: {
    errorValidator: (error: APICallError) => {
      expect(error.message).toMatch(/model|resource|not found|invalid/i);
    },
  },
})();

it('accepts a text document immediately after parallel tool results in Converse', async () => {
  const action = tool({ inputSchema: jsonSchema({ type: 'object' }) });
  const { request } = await generateText({
    include: { requestBody: true },
    model: provider('global.anthropic.claude-opus-5-5'),
    tools: { a: action, b: action },
    messages: [
      { role: 'user', content: 'Finish the flow' },
      {
        role: 'assistant',
        content: ['a', 'b'].map(toolName => ({
          type: 'tool-call' as const,
          toolCallId: 'tooluse_' + toolName,
          toolName,
          input: {},
        })),
      },
      {
        role: 'tool',
        content: ['a', 'b'].map(toolName => ({
          type: 'tool-result' as const,
          toolCallId: 'tooluse_' + toolName,
          toolName,
          output: { type: 'json' as const, value: { ok: true } },
        })),
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Add a quote step' },
          {
            type: 'file',
            mediaType: 'text/plain',
            filename: 'template.html',
            data: { type: 'text', text: '<html>Quote</html>' },
          },
        ],
      },
    ],
    maxRetries: 0,
    maxOutputTokens: 16,
  });

  expect(request.body).toMatchObject({
    messages: [
      { role: 'user' },
      { role: 'assistant' },
      {
        role: 'user',
        content: [
          { toolResult: { toolUseId: 'tooluse_a' } },
          { toolResult: { toolUseId: 'tooluse_b' } },
          { text: 'Add a quote step' },
          { document: { format: 'txt' } },
        ],
      },
    ],
  });
}, 60000);
