import { describe, expect, it } from 'vitest';
import { buildModelStepResult } from './build-model-step-result.js';
import type {
  ModelCallRawResult,
  ParsedToolCall,
  ProviderExecutedToolResult,
} from './model-call.js';

describe('buildModelStepResult', () => {
  it('populates request and response messages in the fallback path', async () => {
    const toolCalls: ParsedToolCall[] = [
      {
        type: 'tool-call',
        toolCallId: 'tc1',
        toolName: 'foo',
        input: { a: 1 },
      },
    ];
    const providerExecutedToolResults = new Map<
      string,
      ProviderExecutedToolResult
    >([['tc1', { toolCallId: 'tc1', toolName: 'foo', result: 'done' }]]);
    const raw: ModelCallRawResult = {
      content: [
        { type: 'text', text: 'Hello' },
        { type: 'tool-call', toolCallIndex: 0 },
        { type: 'provider-tool-result', toolCallId: 'tc1' },
      ],
      reasoning: [],
      responseMetadata: {
        id: 'r1',
        modelId: 'test-model',
        timestamp: new Date('2024-01-01T00:00:00Z'),
      },
    };

    const step = await buildModelStepResult(
      raw,
      toolCalls,
      undefined,
      providerExecutedToolResults,
      {
        requestMessages: [{ role: 'user', content: 'hi' }],
        stepNumber: 0,
        runtimeContext: {},
        toolsContext: {},
      },
    );

    expect(step.request.messages).toEqual([{ role: 'user', content: 'hi' }]);
    expect(step.response.id).toBe('r1');
  });

  it('derives a text-only assistant response message in the fallback path', async () => {
    const raw: ModelCallRawResult = {
      content: [{ type: 'text', text: 'Hello there' }],
      reasoning: [],
      responseMetadata: { id: 'r2', modelId: 'test-model' },
    };

    const step = await buildModelStepResult(raw, [], undefined, new Map(), {
      stepNumber: 0,
      runtimeContext: {},
      toolsContext: {},
    });

    expect(step.request.messages).toBeUndefined();
    expect(step.response.messages).toEqual([]);
  });
});
