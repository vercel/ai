import * as AnthropicInternal from '@ai-sdk/anthropic/internal';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { prepareTools } from './bedrock-prepare-tools';

vi.mock('@ai-sdk/anthropic/internal', async importOriginal => {
  const original = await importOriginal<typeof AnthropicInternal>();
  return {
    ...original,
    prepareTools: vi.fn().mockResolvedValue({
      toolChoice: undefined,
      toolWarnings: [],
      betas: new Set<string>(),
    }),
  };
});

const NON_ANTHROPIC_MODEL = 'meta.llama3-70b-instruct-v1:0';
const ANTHROPIC_MODEL = 'anthropic.claude-sonnet-4-5-20250929-v1:0';

describe('prepareTools', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should return empty toolConfig when tools are undefined', async () => {
    const result = await prepareTools({
      tools: undefined,
      modelId: ANTHROPIC_MODEL,
    });

    expect(result).toEqual({
      toolConfig: {},
      additionalTools: undefined,
      betas: new Set(),
      toolWarnings: [],
    });
  });

  it('should return empty toolConfig when tools are empty', async () => {
    const result = await prepareTools({
      tools: [],
      modelId: ANTHROPIC_MODEL,
    });

    expect(result).toEqual({
      toolConfig: {},
      additionalTools: undefined,
      betas: new Set(),
      toolWarnings: [],
    });
  });

  it('should correctly prepare function tools', async () => {
    const result = await prepareTools({
      tools: [
        {
          type: 'function',
          name: 'testFunction',
          description: 'A test function',
          inputSchema: { type: 'object', properties: {} },
        },
      ],
      modelId: ANTHROPIC_MODEL,
    });

    expect(result.toolConfig.tools).toEqual([
      {
        toolSpec: {
          name: 'testFunction',
          description: 'A test function',
          inputSchema: {
            json: { type: 'object', properties: {} },
          },
        },
      },
    ]);
    expect(result.toolWarnings).toEqual([]);
  });

  describe('tool description handling', () => {
    it('should exclude description when it is empty string', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'testFunction',
            description: '',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
        modelId: ANTHROPIC_MODEL,
      });

      const toolSpec = (result.toolConfig.tools![0] as any).toolSpec;
      expect(toolSpec).not.toHaveProperty('description');
    });

    it('should exclude description when it is whitespace-only', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'testFunction',
            description: '   ',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
        modelId: ANTHROPIC_MODEL,
      });

      const toolSpec = (result.toolConfig.tools![0] as any).toolSpec;
      expect(toolSpec).not.toHaveProperty('description');
    });

    it('should include description when it has content', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'testFunction',
            description: 'Valid description',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
        modelId: ANTHROPIC_MODEL,
      });

      const toolSpec = (result.toolConfig.tools![0] as any).toolSpec;
      expect(toolSpec.description).toBe('Valid description');
    });
  });

  describe('unsupported provider-defined tools', () => {
    it('should warn for provider-defined tools on non-anthropic models', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'provider',
            id: 'some.custom_tool',
            name: 'custom_tool',
            args: {},
          },
        ],
        modelId: NON_ANTHROPIC_MODEL,
      });

      expect(result.toolConfig).toEqual({});
      expect(result.toolWarnings).toEqual([
        { type: 'unsupported', feature: 'tool some.custom_tool' },
      ]);
    });

    it('should warn and filter out web_search_20250305 tool', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'provider',
            id: 'anthropic.web_search_20250305',
            name: 'web_search',
            args: {},
          },
        ],
        modelId: ANTHROPIC_MODEL,
      });

      expect(result.toolConfig).toEqual({});
      expect(result.toolWarnings).toEqual([
        {
          type: 'unsupported',
          feature: 'web_search_20250305 tool',
          details:
            'The web_search_20250305 tool is not supported on Amazon Bedrock.',
        },
      ]);
    });

    it('should return empty toolConfig when all tools are filtered out', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'provider',
            id: 'anthropic.web_search_20250305',
            name: 'web_search',
            args: {},
          },
        ],
        modelId: ANTHROPIC_MODEL,
      });

      expect(result.toolConfig).toEqual({});
    });
  });

  describe('tool choice', () => {
    it('should use Anthropic tool choice fields for a declared Anthropic application inference profile', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'testFunction',
            description: 'Test',
            inputSchema: {},
          },
        ],
        modelId:
          'arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/custom-profile',
        modelFamily: 'anthropic',
        disableParallelToolUse: true,
      });

      expect(result.additionalTools).toEqual({
        tool_choice: {
          type: 'auto',
          disable_parallel_tool_use: true,
        },
      });
      expect(result.toolConfig.toolChoice).toBeUndefined();
    });

    it('should handle tool choice "auto"', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'testFunction',
            description: 'Test',
            inputSchema: {},
          },
        ],
        toolChoice: { type: 'auto' },
        modelId: NON_ANTHROPIC_MODEL,
      });

      expect(result.toolConfig.toolChoice).toEqual({ auto: {} });
    });

    it('should handle tool choice "required"', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'testFunction',
            description: 'Test',
            inputSchema: {},
          },
        ],
        toolChoice: { type: 'required' },
        modelId: NON_ANTHROPIC_MODEL,
      });

      expect(result.toolConfig.toolChoice).toEqual({ any: {} });
    });

    it('should handle tool choice "none" by clearing tools', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'testFunction',
            description: 'Test',
            inputSchema: {},
          },
        ],
        toolChoice: { type: 'none' },
        modelId: NON_ANTHROPIC_MODEL,
      });

      expect(result.toolConfig).toEqual({});
    });

    it('should handle tool choice "tool"', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'testFunction',
            description: 'Test',
            inputSchema: {},
          },
        ],
        toolChoice: { type: 'tool', toolName: 'testFunction' },
        modelId: NON_ANTHROPIC_MODEL,
      });

      expect(result.toolConfig.toolChoice).toEqual({
        tool: { name: 'testFunction' },
      });
    });

    it.each([
      {
        toolChoice: undefined,
        expected: { type: 'auto', disable_parallel_tool_use: true },
      },
      {
        toolChoice: { type: 'auto' } as const,
        expected: { type: 'auto', disable_parallel_tool_use: true },
      },
      {
        toolChoice: { type: 'required' } as const,
        expected: { type: 'any', disable_parallel_tool_use: true },
      },
      {
        toolChoice: {
          type: 'tool',
          toolName: 'testFunction',
        } as const,
        expected: {
          type: 'tool',
          name: 'testFunction',
          disable_parallel_tool_use: true,
        },
      },
    ])(
      'should use Anthropic tool choice fields when parallel tool use is disabled',
      async ({ toolChoice, expected }) => {
        const result = await prepareTools({
          tools: [
            {
              type: 'function',
              name: 'testFunction',
              description: 'Test',
              inputSchema: {},
            },
          ],
          toolChoice,
          modelId: ANTHROPIC_MODEL,
          disableParallelToolUse: true,
        });

        expect(result.additionalTools).toEqual({
          tool_choice: expected,
        });
        expect(result.toolConfig.toolChoice).toBeUndefined();
      },
    );

    it('should filter function tools to only the named tool when tool choice is "tool"', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'getWeather',
            description: 'Get weather',
            inputSchema: { type: 'object' },
          },
          {
            type: 'function',
            name: 'getTime',
            description: 'Get time',
            inputSchema: { type: 'object' },
          },
        ],
        toolChoice: { type: 'tool', toolName: 'getWeather' },
        modelId: NON_ANTHROPIC_MODEL,
      });

      expect(result.toolConfig.tools).toHaveLength(1);
      expect((result.toolConfig.tools![0] as any).toolSpec.name).toBe(
        'getWeather',
      );
    });
  });

  describe('named tool choice', () => {
    const weatherTool = {
      type: 'function' as const,
      name: 'getWeather',
      description: 'Get weather',
      inputSchema: { type: 'object' as const },
    };
    const timeTool = {
      type: 'function' as const,
      name: 'getTime',
      description: 'Get time',
      inputSchema: { type: 'object' as const },
    };
    const customProfile =
      'arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/custom-profile';

    it.each([
      ANTHROPIC_MODEL,
      'us.anthropic.claude-haiku-4-5-20251001-v1:0',
      'us.anthropic.claude-opus-5',
      'anthropic.claude-3-haiku-20240307-v1:0',
    ])(
      'should send every function tool and disable parallel tool use on %s',
      async modelId => {
        const result = await prepareTools({
          tools: [weatherTool, timeTool],
          toolChoice: { type: 'tool', toolName: 'getWeather' },
          modelId,
        });

        expect(
          result.toolConfig.tools?.map(tool => (tool as any).toolSpec.name),
        ).toEqual(['getWeather', 'getTime']);
        expect(result.additionalTools).toEqual({
          tool_choice: {
            type: 'tool',
            name: 'getWeather',
            disable_parallel_tool_use: true,
          },
        });
        expect(result.toolConfig.toolChoice).toBeUndefined();
        expect(result.toolWarnings).toEqual([]);
      },
    );

    it('should send every function tool for a declared Anthropic application inference profile', async () => {
      const result = await prepareTools({
        tools: [weatherTool, timeTool],
        toolChoice: { type: 'tool', toolName: 'getWeather' },
        modelId: customProfile,
        modelFamily: 'anthropic',
      });

      expect(
        result.toolConfig.tools?.map(tool => (tool as any).toolSpec.name),
      ).toEqual(['getWeather', 'getTime']);
      expect(result.additionalTools).toEqual({
        tool_choice: {
          type: 'tool',
          name: 'getWeather',
          disable_parallel_tool_use: true,
        },
      });
      expect(result.toolConfig.toolChoice).toBeUndefined();
    });

    it('should allow parallel tool calls when disableParallelToolUse is false', async () => {
      const result = await prepareTools({
        tools: [weatherTool, timeTool],
        toolChoice: { type: 'tool', toolName: 'getWeather' },
        modelId: ANTHROPIC_MODEL,
        disableParallelToolUse: false,
      });

      expect(
        result.toolConfig.tools?.map(tool => (tool as any).toolSpec.name),
      ).toEqual(['getWeather', 'getTime']);
      expect(result.toolConfig.toolChoice).toEqual({
        tool: { name: 'getWeather' },
      });
      expect(result.additionalTools).toBeUndefined();
    });

    it('should send every function tool when parallel tool use is disabled', async () => {
      const result = await prepareTools({
        tools: [weatherTool, timeTool],
        toolChoice: { type: 'tool', toolName: 'getWeather' },
        modelId: ANTHROPIC_MODEL,
        disableParallelToolUse: true,
      });

      expect(
        result.toolConfig.tools?.map(tool => (tool as any).toolSpec.name),
      ).toEqual(['getWeather', 'getTime']);
      expect(result.additionalTools).toEqual({
        tool_choice: {
          type: 'tool',
          name: 'getWeather',
          disable_parallel_tool_use: true,
        },
      });
      expect(result.toolConfig.toolChoice).toBeUndefined();
    });

    it('should send provider tools and every function tool with the named tool choice', async () => {
      const result = await prepareTools({
        tools: [
          weatherTool,
          timeTool,
          {
            type: 'provider',
            id: 'anthropic.bash_20250124',
            name: 'bash',
            args: {},
          },
        ],
        toolChoice: { type: 'tool', toolName: 'getWeather' },
        modelId: ANTHROPIC_MODEL,
      });

      expect(
        result.toolConfig.tools?.map(tool => (tool as any).toolSpec.name),
      ).toEqual(['bash', 'getWeather', 'getTime']);
      expect(AnthropicInternal.prepareTools).toHaveBeenLastCalledWith(
        expect.objectContaining({
          toolChoice: { type: 'tool', toolName: 'getWeather' },
          disableParallelToolUse: true,
        }),
      );
    });

    it.each([
      'openai.gpt-oss-20b-1:0',
      'us.amazon.nova-pro-v1:0',
      'amazon.nova-2-lite-v1:0',
      NON_ANTHROPIC_MODEL,
      customProfile,
    ])('should only send the named function tool on %s', async modelId => {
      const result = await prepareTools({
        tools: [weatherTool, timeTool],
        toolChoice: { type: 'tool', toolName: 'getWeather' },
        modelId,
      });

      expect(
        result.toolConfig.tools?.map(tool => (tool as any).toolSpec.name),
      ).toEqual(['getWeather']);
      expect(result.toolConfig.toolChoice).toEqual({
        tool: { name: 'getWeather' },
      });
      expect(result.additionalTools).toBeUndefined();
    });
  });

  describe('strict mode for function tools', () => {
    it.each([
      ['us.anthropic.claude-opus-5-6', true],
      ['us.anthropic.claude-sonnet-5-5', false],
    ] as const)(
      'reports strict schema changes on %s',
      async (modelId, rejectsExtensions) => {
        const quantity = {
          type: 'integer',
          minimum: 1,
          nullable: false,
        } as const;
        const result = await prepareTools({
          modelId,
          tools: [
            {
              type: 'function',
              name: 'lookup',
              strict: true,
              inputSchema: { type: 'object', properties: { quantity } },
            },
          ],
        });
        expect(result.toolConfig.tools).toMatchObject([
          {
            toolSpec: {
              strict: true,
              inputSchema: {
                json: {
                  properties: {
                    quantity: { type: 'integer', description: 'minimum: 1.' },
                  },
                },
              },
            },
          },
        ]);
        expect(result.toolWarnings).toEqual([
          {
            type: 'compatibility',
            feature: 'tools.lookup.inputSchema',
            details: rejectsExtensions
              ? expect.stringContaining('nullable')
              : expect.not.stringContaining('nullable'),
          },
        ]);
      },
    );

    it.each([
      [NON_ANTHROPIC_MODEL, true],
      ['us.anthropic.claude-opus-5-6', false],
      ['us.anthropic.claude-opus-4-8', true],
    ] as const)(
      'leaves schemas alone for %s with strict=%s when Claude strict mode is inactive',
      async (modelId, strict) => {
        const inputSchema = {
          type: 'object' as const,
          additionalProperties: { type: 'string' as const },
        };
        const result = await prepareTools({
          modelId,
          tools: [{ type: 'function', name: 'lookup', strict, inputSchema }],
        });
        expect(result.toolConfig.tools).toMatchObject([
          { toolSpec: { inputSchema: { json: inputSchema } } },
        ]);
      },
    );

    it('should pass through strict mode when strict is true', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'testFunction',
            description: 'A test function',
            inputSchema: { type: 'object', properties: {} },
            strict: true,
          },
        ],
        modelId: ANTHROPIC_MODEL,
      });

      expect(result.toolConfig.tools).toEqual([
        {
          toolSpec: {
            name: 'testFunction',
            description: 'A test function',
            strict: true,
            inputSchema: {
              json: {
                type: 'object',
                properties: {},
                additionalProperties: false,
              },
            },
          },
        },
      ]);
    });

    it.each([
      'anthropic.claude-sonnet-4-6-v1',
      'us.anthropic.claude-haiku-4-5-20251001-v1:0',
      'anthropic.claude-sonnet-5',
      'us.anthropic.claude-opus-5',
      'global.anthropic.claude-sonnet-5-5',
      'global.anthropic.claude-haiku-5-5',
    ])('should keep strict mode enabled for %s', async modelId => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'testFunction',
            description: 'A test function',
            inputSchema: { type: 'object', properties: {} },
            strict: true,
          },
        ],
        modelId,
      });

      expect((result.toolConfig.tools![0] as any).toolSpec.strict).toBe(true);
      expect(result.toolWarnings).toEqual([]);
    });

    it('should pass through strict mode when strict is false', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'testFunction',
            description: 'A test function',
            inputSchema: { type: 'object', properties: {} },
            strict: false,
          },
        ],
        modelId: ANTHROPIC_MODEL,
      });

      expect(result.toolConfig.tools).toEqual([
        {
          toolSpec: {
            name: 'testFunction',
            description: 'A test function',
            strict: false,
            inputSchema: {
              json: { type: 'object', properties: {} },
            },
          },
        },
      ]);
    });

    it('should not include strict when strict is undefined', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'testFunction',
            description: 'A test function',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
        modelId: ANTHROPIC_MODEL,
      });

      const toolSpec = (result.toolConfig.tools![0] as any).toolSpec;
      expect(toolSpec).not.toHaveProperty('strict');
    });

    it('should pass through strict mode for multiple tools with different strict settings', async () => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'strictTool',
            description: 'A strict tool',
            inputSchema: { type: 'object', properties: {} },
            strict: true,
          },
          {
            type: 'function',
            name: 'nonStrictTool',
            description: 'A non-strict tool',
            inputSchema: { type: 'object', properties: {} },
            strict: false,
          },
          {
            type: 'function',
            name: 'defaultTool',
            description: 'A tool without strict setting',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
        modelId: ANTHROPIC_MODEL,
      });

      const tools = result.toolConfig.tools!;
      expect((tools[0] as any).toolSpec.strict).toBe(true);
      expect((tools[1] as any).toolSpec.strict).toBe(false);
      expect((tools[2] as any).toolSpec).not.toHaveProperty('strict');
    });

    it.each([
      'us.anthropic.claude-opus-6-v1:0',
      'global.anthropic.claude-future-v1:0',
      'us.anthropic.claude-opus-4-7',
      'anthropic.claude-opus-4-8',
      'eu.anthropic.claude-fable-5',
      'us.anthropic.claude-fable-5-2',
    ])('should warn when strict is omitted for %s', async modelId => {
      const result = await prepareTools({
        tools: [
          {
            type: 'function',
            name: 'testFunction',
            description: 'A test function',
            inputSchema: { type: 'object', properties: {} },
            strict: true,
          },
        ],
        modelId,
      });

      const toolSpec = (result.toolConfig.tools![0] as any).toolSpec;
      expect(toolSpec).not.toHaveProperty('strict');
      expect(result.toolWarnings).toEqual([
        {
          type: 'unsupported',
          feature: 'strict',
          details:
            "Tool 'testFunction' has strict: true, but strict mode is not supported by this model on Amazon Bedrock. The strict property will be ignored.",
        },
      ]);
    });
  });
});
