import type {
  JSONValue,
  LanguageModelV4Content,
  LanguageModelV4Prompt,
  LanguageModelV4ToolResult,
  LanguageModelV4ToolResultPart,
} from '@ai-sdk/provider';
import type { ParseResult } from '@ai-sdk/provider-utils';
import {
  convertArrayToReadableStream,
  convertReadableStreamToArray,
} from '@ai-sdk/provider-utils/test';
import { describe, expect, it } from 'vitest';
import { buildGoogleInteractionsStreamTransform } from './build-google-interactions-stream-transform';
import { convertToGoogleInteractionsInput } from './convert-to-google-interactions-input';
import type { GoogleInteractionsEvent } from './google-interactions-api';
import type { GoogleInteractionsStep } from './google-interactions-prompt';
import { parseGoogleInteractionsOutputs } from './parse-google-interactions-outputs';

const generateId = () => 'generated-id';

/*
 * Mirrors the parts of `toResponseMessages` and `createToolModelOutput` in
 * `packages/ai` that matter for replay: assistant output parts keep their
 * provider metadata, and provider-executed tool results become assistant
 * `tool-result` parts (error results become `error-json`). Keeping the mapping
 * here lets the replay tests cover the parse/stream -> converter boundary
 * without depending on `packages/ai`.
 */
type AssistantContentPart = Extract<
  LanguageModelV4Prompt[number],
  { role: 'assistant' }
>['content'][number];

function assistantMessageFromOutput({
  content,
}: {
  content: Array<LanguageModelV4Content>;
}): LanguageModelV4Prompt[number] {
  const parts: Array<AssistantContentPart> = [];
  for (const part of content) {
    switch (part.type) {
      case 'text':
        parts.push({
          type: 'text',
          text: part.text,
          providerOptions: part.providerMetadata,
        });
        break;
      case 'tool-call':
        parts.push({
          type: 'tool-call',
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          input: part.input,
          providerExecuted: part.providerExecuted,
          providerOptions: part.providerMetadata,
        });
        break;
      case 'tool-result':
        parts.push({
          type: 'tool-result',
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          output: toolResultOutput(part),
          providerOptions: part.providerMetadata,
        });
        break;
    }
  }
  return { role: 'assistant', content: parts };
}

function toolResultOutput(
  part: LanguageModelV4ToolResult,
): LanguageModelV4ToolResultPart['output'] {
  if (part.isError === true) {
    return {
      type: 'error-json',
      value: part.result as NonNullable<JSONValue>,
    };
  }
  return typeof part.result === 'string'
    ? { type: 'text', value: part.result }
    : { type: 'json', value: part.result as NonNullable<JSONValue> };
}

const CLIENT_TOOL_RESULT: LanguageModelV4ToolResultPart = {
  type: 'tool-result',
  toolCallId: 'fn-1',
  toolName: 'fetch_url',
  output: { type: 'text', value: '{"version":"4.6.7"}' },
};

describe('Interactions built-in tool replay', () => {
  it('replays buffered built-in tool calls and results alongside client tools', () => {
    const { content } = parseGoogleInteractionsOutputs({
      steps: [
        {
          type: 'google_search_call',
          id: 'search-1',
          arguments: { queries: ['zod npm latest'] },
          signature: 'search-call-sig',
        },
        {
          type: 'google_search_result',
          call_id: 'search-1',
          result: [{ title: 'zod', url: 'https://www.npmjs.com/package/zod' }],
          signature: 'search-result-sig',
        },
        {
          type: 'function_call',
          id: 'fn-1',
          name: 'fetch_url',
          arguments: { url: 'https://registry.npmjs.org/zod/latest' },
        },
      ] as Array<GoogleInteractionsStep>,
      generateId,
    });

    const result = convertToGoogleInteractionsInput({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Find zod.' }] },
        assistantMessageFromOutput({ content }),
        { role: 'tool', content: [CLIENT_TOOL_RESULT] },
      ],
    });

    expect(result.warnings).toEqual([]);
    expect(result.input).toEqual([
      {
        type: 'user_input',
        content: [{ type: 'text', text: 'Find zod.' }],
      },
      {
        type: 'google_search_call',
        id: 'search-1',
        arguments: { queries: ['zod npm latest'] },
        signature: 'search-call-sig',
      },
      {
        type: 'google_search_result',
        call_id: 'search-1',
        result: [{ title: 'zod', url: 'https://www.npmjs.com/package/zod' }],
        signature: 'search-result-sig',
      },
      {
        type: 'function_call',
        id: 'fn-1',
        name: 'fetch_url',
        arguments: { url: 'https://registry.npmjs.org/zod/latest' },
      },
      {
        type: 'function_result',
        call_id: 'fn-1',
        name: 'fetch_url',
        result: '{"version":"4.6.7"}',
      },
    ]);
  });

  it('replays streamed built-in tool calls and results alongside client tools', async () => {
    const transform = buildGoogleInteractionsStreamTransform({
      warnings: [],
      generateId,
    });
    const events: Array<GoogleInteractionsEvent> = [
      {
        event_type: 'interaction.created',
        interaction: { id: 'interaction-1', status: 'in_progress' },
      },
      {
        event_type: 'step.start',
        index: 0,
        step: { type: 'google_search_call', id: 'search-1', arguments: {} },
      },
      {
        event_type: 'step.delta',
        index: 0,
        delta: {
          type: 'google_search_call',
          arguments: { queries: ['zod npm latest'] },
          signature: 'search-call-sig',
        },
      },
      { event_type: 'step.stop', index: 0 },
      {
        event_type: 'step.start',
        index: 1,
        step: {
          type: 'google_search_result',
          call_id: 'search-1',
          result: null,
        },
      },
      {
        event_type: 'step.delta',
        index: 1,
        delta: {
          type: 'google_search_result',
          result: [{ title: 'zod', url: 'https://www.npmjs.com/package/zod' }],
          signature: 'search-result-sig',
        },
      },
      { event_type: 'step.stop', index: 1 },
      {
        event_type: 'step.start',
        index: 2,
        step: { type: 'function_call', id: 'fn-1', name: 'fetch_url' },
      },
      {
        event_type: 'step.delta',
        index: 2,
        delta: {
          type: 'arguments_delta',
          arguments: '{"url":"https://registry.npmjs.org/zod/latest"}',
        },
      },
      { event_type: 'step.stop', index: 2 },
      {
        event_type: 'interaction.completed',
        interaction: { id: 'interaction-1', status: 'completed' },
      },
    ] as Array<GoogleInteractionsEvent>;

    const input = convertArrayToReadableStream(
      events.map(value => ({ success: true, value, rawValue: value })),
    ) as ReadableStream<ParseResult<GoogleInteractionsEvent>>;
    const parts = await convertReadableStreamToArray(
      input.pipeThrough(transform),
    );

    const content = parts.filter(
      part => part.type !== 'finish' && part.type !== 'stream-start',
    );
    const result = convertToGoogleInteractionsInput({
      prompt: [
        { role: 'user', content: [{ type: 'text', text: 'Find zod.' }] },
        assistantMessageFromOutput({
          content: content as Array<LanguageModelV4Content>,
        }),
        { role: 'tool', content: [CLIENT_TOOL_RESULT] },
      ],
    });

    expect(result.warnings).toEqual([]);
    expect(result.input).toEqual([
      {
        type: 'user_input',
        content: [{ type: 'text', text: 'Find zod.' }],
      },
      {
        type: 'google_search_call',
        id: 'search-1',
        arguments: { queries: ['zod npm latest'] },
        signature: 'search-call-sig',
      },
      {
        type: 'google_search_result',
        call_id: 'search-1',
        result: [{ title: 'zod', url: 'https://www.npmjs.com/package/zod' }],
        signature: 'search-result-sig',
      },
      {
        type: 'function_call',
        id: 'fn-1',
        name: 'fetch_url',
        arguments: { url: 'https://registry.npmjs.org/zod/latest' },
      },
      {
        type: 'function_result',
        call_id: 'fn-1',
        name: 'fetch_url',
        result: '{"version":"4.6.7"}',
      },
    ]);
  });
});
