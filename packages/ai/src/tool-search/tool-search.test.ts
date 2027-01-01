import { ToolLoopAgent } from '../agent/tool-loop-agent';
import type {
  LanguageModelV4CallOptions,
  LanguageModelV4Usage,
} from '@ai-sdk/provider';
import {
  experimental_toolCaller,
  tool,
  type ModelMessage,
} from '@ai-sdk/provider-utils';
import { convertArrayToReadableStream } from '@ai-sdk/provider-utils/test';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v4';
import { InvalidArgumentError } from '../error/invalid-argument-error';
import { generateText } from '../generate-text/generate-text';
import { streamText } from '../generate-text/stream-text';
import { isStepCount } from '../generate-text/stop-condition';
import { MockLanguageModelV4 } from '../test/mock-language-model-v4';
import { createToolSearchState } from './prepare-tool-search';
import { toolSearch } from './tool-search';

const usage: LanguageModelV4Usage = {
  inputTokens: {
    total: 1,
    noCache: 1,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

describe('toolSearch options', () => {
  it.each([undefined, {}, { maxResults: undefined }, { maxResults: 5 }])(
    'describes the default five-result limit for %j',
    options => {
      expect(toolSearch(options).description).toContain(
        'Returns up to five matching tools.',
      );
    },
  );

  it.each([1, 3, 10])('describes a configured limit of %i', maxResults => {
    expect(toolSearch({ maxResults }).description).toContain(
      `Returns up to ${maxResults} matching tools.`,
    );
  });

  it('describes custom search with its configured result limit', () => {
    const description = toolSearch({
      search: () => [],
      maxResults: 3,
    }).description;
    expect(description).toContain('Search for tools matching a query.');
    expect(description).toContain('Returns up to 3 matching tools.');
  });

  it.each([0, -1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'rejects an invalid maxResults of %s',
    maxResults => {
      expect(() => toolSearch({ maxResults })).toThrow(
        new InvalidArgumentError({
          parameter: 'maxResults',
          value: maxResults,
          message: 'maxResults must be a positive safe integer.',
        }),
      );
    },
  );
});

describe.each([
  'generateText',
  'streamText',
  'agent.generate',
  'agent.stream',
] as const)('%s tool search', mode => {
  it.each([
    { callEarly: false, customSearch: false },
    { callEarly: true, customSearch: false },
    { callEarly: false, customSearch: true },
    { callEarly: true, customSearch: true },
  ])(
    'adds discovered definitions on the next step without injecting messages (early call: $callEarly, custom search: $customSearch)',
    async ({ callEarly, customSearch }) => {
      const executeWeather = vi.fn(
        ({ city }: { city: string }) => `${city}: sunny`,
      );
      const calls: LanguageModelV4CallOptions[] = [];
      const searchCall = {
        type: 'tool-call' as const,
        toolCallId: 'search',
        toolName: 'search',
        input: JSON.stringify({ query: 'weather' }),
      };
      const weatherCall = {
        type: 'tool-call' as const,
        toolCallId: 'weather',
        toolName: 'getWeather',
        input: JSON.stringify({ city: 'Bangalore' }),
      };
      const firstCalls = [
        searchCall,
        ...(callEarly ? [{ ...weatherCall, toolCallId: 'too-early' }] : []),
      ];
      const model = new MockLanguageModelV4({
        doGenerate: async options => {
          const step = calls.length;
          calls.push(options);
          if (step === 1) {
            expect(executeWeather).not.toHaveBeenCalled();
          }
          return {
            content:
              step === 0
                ? firstCalls
                : step === 1
                  ? [weatherCall]
                  : [{ type: 'text', text: 'sunny' }],
            usage,
            warnings: [],
            finishReason: {
              unified: step < 2 ? 'tool-calls' : 'stop',
              raw: undefined,
            },
          };
        },
        doStream: async options => {
          const step = calls.length;
          calls.push(options);
          if (step === 1) {
            expect(executeWeather).not.toHaveBeenCalled();
          }
          return {
            stream: convertArrayToReadableStream([
              ...(step === 0
                ? firstCalls
                : step === 1
                  ? [weatherCall]
                  : [
                      { type: 'text-start' as const, id: 'text' },
                      {
                        type: 'text-delta' as const,
                        id: 'text',
                        delta: 'sunny',
                      },
                      { type: 'text-end' as const, id: 'text' },
                    ]),
              {
                type: 'finish' as const,
                usage,
                finishReason: {
                  unified:
                    step < 2 ? ('tool-calls' as const) : ('stop' as const),
                  raw: undefined,
                },
              },
            ]),
          };
        },
      });
      const settings = {
        model,
        tools: {
          search: toolSearch(
            customSearch
              ? {
                  search: async ({ tools }) =>
                    tools
                      .filter(tool => tool.name === 'getWeather')
                      .map(tool => tool.name),
                }
              : undefined,
          ),
          getWeather: tool({
            deferLoading: true,
            description: 'Weather forecast',
            inputSchema: z.object({ city: z.string() }),
            execute: executeWeather,
          }),
          unrelated: tool({
            deferLoading: true,
            description: 'Send email',
            inputSchema: z.object({}),
          }),
        },
        prompt: 'Find the weather.',
        stopWhen: isStepCount(3),
      };
      const result =
        mode === 'generateText'
          ? await generateText(settings)
          : mode === 'streamText'
            ? streamText(settings)
            : mode === 'agent.generate'
              ? await new ToolLoopAgent(settings).generate({
                  prompt: settings.prompt,
                })
              : await new ToolLoopAgent(settings).stream({
                  prompt: settings.prompt,
                });

      expect(await result.text).toBe('sunny');
      expect(executeWeather).toHaveBeenCalledOnce();
      expect(executeWeather.mock.calls[0][0]).toEqual({ city: 'Bangalore' });
      expect(calls.map(call => call.tools?.map(tool => tool.name))).toEqual([
        ['search'],
        ['search', 'getWeather'],
        ['search', 'getWeather'],
      ]);
      expect(calls[1].tools?.[1]).toMatchObject({
        type: 'function',
        name: 'getWeather',
        inputSchema: {
          type: 'object',
          properties: { city: { type: 'string' } },
          required: ['city'],
        },
      });
      expect(calls[1].tools?.[0]).toEqual(calls[0].tools?.[0]);
      for (const call of calls) {
        expect(call.prompt.filter(message => message.role === 'user')).toEqual([
          { role: 'user', content: [{ type: 'text', text: settings.prompt }] },
        ]);
        expect(JSON.stringify([call.tools, call.prompt])).not.toContain(
          'unrelated',
        );
        expect(call.toolSearch?.deferredTools.map(tool => tool.name)).toEqual([
          'getWeather',
          'unrelated',
        ]);
      }
      expect(calls.map(call => call.toolSearch?.loadedTools)).toEqual([
        {},
        { search: ['getWeather'] },
        { search: ['getWeather'] },
      ]);
      const steps = await result.steps;
      expect(steps[0].toolResults[0].output).toEqual({
        tools: [{ name: 'getWeather', description: 'Weather forecast' }],
      });
      expect(steps[1].toolResults[0].output).toBe('Bangalore: sunny');
      if (callEarly) {
        expect(steps[0].content).toContainEqual(
          expect.objectContaining({
            type: 'tool-error',
            toolCallId: 'too-early',
          }),
        );
      }
    },
  );

  it('discovers a nested tool, announces it on the next step, and executes it with a stable model definition', async () => {
    const bindings: string[][] = [];
    const executeWeather = vi.fn(() => 'sunny');
    const inputSchema = z.object({
      name: z.string(),
      input: z.record(z.string(), z.unknown()),
    });
    const code = experimental_toolCaller(
      tool({ description: 'Stable code tool.', inputSchema }),
      {
        type: 'local',
        bind: tools => {
          bindings.push(Object.keys(tools));
          return tool({
            description: `Bound to ${Object.keys(tools)}`,
            inputSchema,
            execute: async ({ name, input }, options) =>
              await tools[name].execute!(input, options),
          });
        },
        prepareModelMessage: tools =>
          `Catalog: ${Object.keys(tools).join(', ')}`,
      },
    );
    const calls: LanguageModelV4CallOptions[] = [];
    const content = [
      [
        {
          type: 'tool-call' as const,
          toolCallId: 'search',
          toolName: 'code',
          input: JSON.stringify({
            name: 'search',
            input: { query: 'weather' },
          }),
        },
      ],
      [
        {
          type: 'tool-call' as const,
          toolCallId: 'weather',
          toolName: 'code',
          input: JSON.stringify({ name: 'getWeather', input: {} }),
        },
      ],
      [{ type: 'text' as const, text: 'sunny' }],
    ];
    const model = new MockLanguageModelV4({
      doGenerate: async options => {
        const step = calls.length;
        calls.push(options);
        return {
          content: content[step],
          usage,
          warnings: [],
          finishReason: {
            unified: step < 2 ? 'tool-calls' : 'stop',
            raw: undefined,
          },
        };
      },
      doStream: async options => {
        const step = calls.length;
        calls.push(options);
        return {
          stream: convertArrayToReadableStream([
            ...(step < 2
              ? content[step].filter(part => part.type === 'tool-call')
              : [
                  { type: 'text-start' as const, id: 'text' },
                  { type: 'text-delta' as const, id: 'text', delta: 'sunny' },
                  { type: 'text-end' as const, id: 'text' },
                ]),
            {
              type: 'finish' as const,
              usage,
              finishReason: {
                unified: step < 2 ? ('tool-calls' as const) : ('stop' as const),
                raw: undefined,
              },
            },
          ]),
        };
      },
    });
    const settings = {
      model,
      tools: {
        code,
        search: toolSearch(),
        getWeather: tool({
          deferLoading: true,
          description: 'Weather forecast',
          inputSchema: z.object({}),
          execute: executeWeather,
        }),
        unrelated: tool({
          deferLoading: true,
          description: 'Send email',
          inputSchema: z.object({}),
        }),
      },
      experimental_toolCallers: {
        search: ['code'],
        getWeather: ['code'],
        unrelated: ['code'],
      } as const,
      prompt: 'Find the weather.',
      stopWhen: isStepCount(3),
    };

    const result =
      mode === 'generateText'
        ? await generateText(settings)
        : mode === 'streamText'
          ? streamText(settings)
          : mode === 'agent.generate'
            ? await new ToolLoopAgent(settings).generate({
                prompt: settings.prompt,
              })
            : await new ToolLoopAgent(settings).stream({
                prompt: settings.prompt,
              });
    expect(await result.text).toBe('sunny');
    expect(executeWeather).toHaveBeenCalledOnce();
    expect(bindings).toEqual([
      ['search'],
      ['search', 'getWeather'],
      ['search', 'getWeather'],
    ]);
    expect(calls.map(call => call.tools)).toEqual([
      calls[0].tools,
      calls[0].tools,
      calls[0].tools,
    ]);
    expect(calls[0].tools?.map(tool => tool.name)).toEqual(['code']);
    expect(JSON.stringify(calls[0].prompt)).not.toContain('getWeather');
    expect(calls[1].prompt).toContainEqual({
      role: 'user',
      content: [{ type: 'text', text: 'Catalog: search, getWeather' }],
    });
    expect(calls[1].prompt.slice(0, calls[0].prompt.length)).toEqual(
      calls[0].prompt,
    );
    expect(
      JSON.stringify(calls[2].prompt).match(/Catalog: search, getWeather/g),
    ).toHaveLength(1);
    expect(JSON.stringify(calls)).not.toContain('unrelated');
  });
});

describe.each(['generateText', 'streamText'] as const)(
  '%s tool search across turns',
  mode => {
    it('keeps tools found in earlier turns loaded, so the tool list does not change between turns', async () => {
      const executeWeather = vi.fn(() => 'sunny');
      const calls: LanguageModelV4CallOptions[] = [];
      const replies: Array<'search' | 'weather' | 'text'> = [
        'search',
        'weather',
        'text',
        'weather',
        'text',
      ];
      const toolCall = (reply: 'search' | 'weather') =>
        reply === 'search'
          ? {
              type: 'tool-call' as const,
              toolCallId: `search-${calls.length}`,
              toolName: 'search',
              input: JSON.stringify({ query: 'weather' }),
            }
          : {
              type: 'tool-call' as const,
              toolCallId: `weather-${calls.length}`,
              toolName: 'getWeather',
              input: JSON.stringify({ city: 'Bangalore' }),
            };
      const model = new MockLanguageModelV4({
        doGenerate: async options => {
          calls.push(options);
          const reply = replies.shift()!;
          return {
            content: [
              reply === 'text'
                ? { type: 'text' as const, text: 'sunny' }
                : toolCall(reply),
            ],
            usage,
            warnings: [],
            finishReason: {
              unified: reply === 'text' ? 'stop' : 'tool-calls',
              raw: undefined,
            },
          };
        },
        doStream: async options => {
          calls.push(options);
          const reply = replies.shift()!;
          return {
            stream: convertArrayToReadableStream([
              ...(reply === 'text'
                ? [
                    { type: 'text-start' as const, id: 'text' },
                    { type: 'text-delta' as const, id: 'text', delta: 'sunny' },
                    { type: 'text-end' as const, id: 'text' },
                  ]
                : [toolCall(reply)]),
              {
                type: 'finish' as const,
                usage,
                finishReason: {
                  unified:
                    reply === 'text'
                      ? ('stop' as const)
                      : ('tool-calls' as const),
                  raw: undefined,
                },
              },
            ]),
          };
        },
      });
      const tools = {
        search: toolSearch(),
        getWeather: tool({
          deferLoading: true,
          description: 'Weather forecast',
          inputSchema: z.object({ city: z.string() }),
          execute: executeWeather,
        }),
        unrelated: tool({
          deferLoading: true,
          description: 'Send email',
          inputSchema: z.object({}),
        }),
      };
      const run = async (messages: ModelMessage[]) => {
        const settings = { model, tools, messages, stopWhen: isStepCount(3) };
        const result =
          mode === 'generateText'
            ? await generateText(settings)
            : streamText(settings);
        return {
          messages: await result.responseMessages,
          steps: await result.steps,
        };
      };

      const firstTurn = [
        { role: 'user' as const, content: 'Find the weather.' },
      ];
      const first = await run(firstTurn);
      const second = await run([
        ...firstTurn,
        ...first.messages,
        { role: 'user' as const, content: 'And again?' },
      ]);

      expect(calls.map(call => call.tools?.map(tool => tool.name))).toEqual([
        ['search'],
        ['search', 'getWeather'],
        ['search', 'getWeather'],
        ['search', 'getWeather'],
        ['search', 'getWeather'],
      ]);
      expect(calls[3].tools).toEqual(calls[2].tools);
      expect(executeWeather).toHaveBeenCalledTimes(2);
      expect(second.steps[0].toolResults[0].output).toBe('sunny');
      expect(
        JSON.stringify(calls.map(call => [call.tools, call.prompt])),
      ).not.toContain('unrelated');
      expect(calls.map(call => call.toolSearch?.loadedTools)).toEqual([
        {},
        { 'search-1': ['getWeather'] },
        { 'search-1': ['getWeather'] },
        { 'search-1': ['getWeather'] },
        { 'search-1': ['getWeather'] },
      ]);
    });

    it('describes a found tool that needs approval before and after the approval', async () => {
      const executeWeather = vi.fn(() => 'sunny');
      const calls: LanguageModelV4CallOptions[] = [];
      const replies = [
        {
          type: 'tool-call' as const,
          toolCallId: 'search',
          toolName: 'search',
          input: JSON.stringify({ query: 'weather' }),
        },
        {
          type: 'tool-call' as const,
          toolCallId: 'weather',
          toolName: 'getWeather',
          input: '{}',
        },
        { type: 'text' as const, text: 'sunny' },
      ];
      const finish = (reply: (typeof replies)[number]) => ({
        usage,
        finishReason: {
          unified:
            reply.type === 'text' ? ('stop' as const) : ('tool-calls' as const),
          raw: undefined,
        },
      });
      const model = new MockLanguageModelV4({
        doGenerate: async options => {
          calls.push(options);
          const reply = replies.shift()!;
          return { content: [reply], warnings: [], ...finish(reply) };
        },
        doStream: async options => {
          calls.push(options);
          const reply = replies.shift()!;
          return {
            stream: convertArrayToReadableStream([
              ...(reply.type === 'text'
                ? [
                    { type: 'text-start' as const, id: 'text' },
                    { type: 'text-delta' as const, id: 'text', delta: 'sunny' },
                    { type: 'text-end' as const, id: 'text' },
                  ]
                : [reply]),
              { type: 'finish' as const, ...finish(reply) },
            ]),
          };
        },
      });
      const tools = {
        search: toolSearch(),
        getWeather: tool({
          deferLoading: true,
          description: 'Weather forecast',
          inputSchema: z.object({}),
          needsApproval: true,
          execute: executeWeather,
        }),
      };
      const run = async (messages: ModelMessage[]) => {
        const settings = { model, tools, messages, stopWhen: isStepCount(3) };
        const result =
          mode === 'generateText'
            ? await generateText(settings)
            : streamText(settings);
        return {
          messages: await result.responseMessages,
          content: (await result.steps).at(-1)!.content,
        };
      };

      const firstTurn = [
        { role: 'user' as const, content: 'Find the weather.' },
      ];
      const first = await run(firstTurn);
      const request = first.content.find(
        part => part.type === 'tool-approval-request',
      )!;
      expect(executeWeather).not.toHaveBeenCalled();

      await run([
        ...firstTurn,
        ...first.messages,
        {
          role: 'tool',
          content: [
            {
              type: 'tool-approval-response',
              approvalId: request.approvalId,
              approved: true,
            },
          ],
        },
      ]);

      expect(executeWeather).toHaveBeenCalledOnce();
      expect(calls.map(call => call.tools?.map(tool => tool.name))).toEqual([
        ['search'],
        ['search', 'getWeather'],
        ['search', 'getWeather'],
      ]);
      expect(calls.map(call => call.toolSearch)).toEqual([
        { deferredTools: [calls[1].tools![1]], loadedTools: {} },
        {
          deferredTools: [calls[1].tools![1]],
          loadedTools: { search: ['getWeather'] },
        },
        {
          deferredTools: [calls[1].tools![1]],
          loadedTools: { search: ['getWeather'] },
        },
      ]);
    });
  },
);

describe('tool discovery from message history', () => {
  const tools = {
    search: toolSearch(),
    getWeather: tool({ deferLoading: true, inputSchema: z.object({}) }),
  };

  function loaded(messages: ModelMessage[]) {
    const prepare = createToolSearchState({ tools, toolCallers: undefined });
    return Object.keys(prepare(tools, { messages })!);
  }

  it('restores a search match that was never called', () => {
    expect(
      loaded([
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolName: 'search',
              toolCallId: 's',
              input: { query: 'weather' },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolName: 'search',
              toolCallId: 's',
              output: {
                type: 'json',
                value: { tools: [{ name: 'getWeather' }] },
              },
            },
          ],
        },
      ]),
    ).toEqual(['search', 'getWeather']);
  });

  it('ignores search matches returned by a code tool', () => {
    expect(
      loaded([
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolName: 'code',
              toolCallId: 'c',
              input: {
                code: "return await tools.search({ query: 'weather' })",
              },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolName: 'code',
              toolCallId: 'c',
              output: {
                type: 'json',
                value: { tools: [{ name: 'getWeather' }] },
              },
            },
          ],
        },
      ]),
    ).toEqual(['search']);
  });

  const call: ModelMessage = {
    role: 'assistant',
    content: [
      { type: 'tool-call', toolName: 'getWeather', toolCallId: 'w', input: {} },
    ],
  };

  it('restores a successful call without a search result', () => {
    expect(
      loaded([
        call,
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolName: 'getWeather',
              toolCallId: 'w',
              output: { type: 'text', value: 'sunny' },
            },
          ],
        },
      ]),
    ).toEqual(['search', 'getWeather']);
  });

  it('ignores a denied call', () => {
    expect(
      loaded([
        call,
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolName: 'getWeather',
              toolCallId: 'w',
              output: { type: 'execution-denied' },
            },
          ],
        },
      ]),
    ).toEqual(['search']);
  });

  it('does not match a result to another tool with the same call ID', () => {
    expect(
      loaded([
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolName: 'search',
              toolCallId: 'w',
              input: { query: 'weather' },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolName: 'getWeather',
              toolCallId: 'w',
              output: { type: 'text', value: 'sunny' },
            },
          ],
        },
      ]),
    ).toEqual(['search']);
  });

  it('ignores incomplete and failed guesses', () => {
    expect(loaded([call])).toEqual(['search']);
    expect(
      loaded([
        call,
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolName: 'getWeather',
              toolCallId: 'w',
              output: { type: 'error-text', value: 'not loaded' },
            },
          ],
        },
      ]),
    ).toEqual(['search']);
  });
});
