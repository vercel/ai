import { anthropic } from '@ai-sdk/anthropic';
import {
  generateText,
  streamText,
  Output,
  isStepCount,
  tool,
  type LanguageModel,
  type ModelMessage,
} from 'ai';
import { readFile } from 'node:fs/promises';
import { z } from 'zod/v4';
import { at, items } from './observations';

export type CheckResult = {
  requestChecks: Record<string, boolean>;
  behaviorChecks: Record<string, boolean>;
  observation: unknown;
};
export type CapabilityCase = {
  expected: string;
  sources: string[];
  requires?: string[];
  note?: string;
  manual?: boolean;
  run: (
    model: LanguageModel,
    record: (event: unknown) => Promise<void>,
  ) => Promise<CheckResult>;
};

// Read a catalog field, then a named case. Its run function is the exact SDK
// code executed. No request factories, shared settings, or primitive dispatch.
export const capabilityChecks = {
  'capabilities.language.inputs.image': {
    generate: {
      expected:
        'The example image reaches Anthropic and the model identifies the cat.',
      sources: ['examples/ai-functions/src/generate-text/anthropic/image.ts'],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  data: await readFile(
                    new URL('../../../data/comic-cat.png', import.meta.url),
                  ),
                  mediaType: 'image/png',
                },
                {
                  type: 'text',
                  text: 'What animal is shown in this image? Reply with one animal name.',
                },
              ],
            },
          ],
        });

        return {
          requestChecks: {
            'Image forwarded':
              at(result.request.body, 'messages.0.content.0.type') === 'image',
          },
          behaviorChecks: {
            'Correct image answer': /^\s*cat[.!]?\s*$/i.test(result.text),
          },
          observation: result,
        };
      },
    },
    stream: {
      expected:
        'The streamed example image request correctly identifies the cat.',
      sources: ['examples/ai-functions/src/stream-text/anthropic/image.ts'],
      run: async (model, record) => {
        const result = streamText({
          model,
          include: { requestBody: true, rawChunks: true },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  data: await readFile(
                    new URL('../../../data/comic-cat.png', import.meta.url),
                  ),
                  mediaType: 'image/png',
                },
                {
                  type: 'text',
                  text: 'What animal is shown in this image? Reply with one animal name.',
                },
              ],
            },
          ],
        });
        const events = [];
        let streamError: unknown;
        for await (const event of result.stream) {
          events.push(event);
          await record({ type: 'sdk-stream-event', event });
          if (event.type === 'error') streamError = event.error;
        }
        if (streamError != null) throw streamError;
        const steps = await result.steps;
        return {
          requestChecks: {
            'Image forwarded':
              at(steps[0]?.request.body, 'messages.0.content.0.type') ===
              'image',
          },
          behaviorChecks: {
            'Correct image answer': /^\s*cat[.!]?\s*$/i.test(await result.text),
          },
          observation: { events, steps },
        };
      },
    },
  },
  'capabilities.language.inputs.audio': {
    transcribe: {
      expected:
        'The audio fixture reaches the API and the known transcript phrase is returned.',
      sources: ['content/providers/01-ai-sdk-providers/05-anthropic.mdx'],
      requires: [
        'AUDIT_AUDIO_FILE',
        'AUDIT_AUDIO_MEDIA_TYPE',
        'AUDIT_AUDIO_EXPECTED',
      ],
      note: 'Deliberate modality test; current Anthropic examples do not establish audio support.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  data: await readFile(process.env.AUDIT_AUDIO_FILE!),
                  mediaType: process.env.AUDIT_AUDIO_MEDIA_TYPE!,
                },
                { type: 'text', text: 'Transcribe this audio faithfully.' },
              ],
            },
          ],
        });

        return {
          requestChecks: {
            'Audio forwarded': JSON.stringify(result.request.body).includes(
              'audio/',
            ),
          },
          behaviorChecks: {
            'Known transcript phrase': result.text
              .toLowerCase()
              .includes(process.env.AUDIT_AUDIO_EXPECTED!.toLowerCase()),
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.objectGeneration': {
    auto: {
      expected: 'A schema-valid object with answer 42 is returned.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/output-object-zod.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Return the number 42 in the answer property.',
          output: Output.object({
            schema: z.object({ answer: z.literal(42) }),
          }),
          providerOptions: { anthropic: { structuredOutputMode: 'auto' } },
        });

        return {
          requestChecks: { 'Schema request sent': result.request.body != null },
          behaviorChecks: {
            'Known structured answer': result.output.answer === 42,
          },
          observation: result,
        };
      },
    },
    jsonTool: {
      expected: 'A schema-valid object with answer 42 is returned.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/output-object-zod.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Return the number 42 in the answer property.',
          output: Output.object({
            schema: z.object({ answer: z.literal(42) }),
          }),
          providerOptions: { anthropic: { structuredOutputMode: 'jsonTool' } },
        });

        return {
          requestChecks: {
            'JSON response tool': items(at(result.request.body, 'tools')).some(
              t => at(t, 'name') === 'json',
            ),
          },
          behaviorChecks: {
            'Known structured answer': result.output.answer === 42,
          },
          observation: result,
        };
      },
    },
    outputFormat: {
      expected: 'A schema-valid object with answer 42 is returned.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/output-object-zod.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Return the number 42 in the answer property.',
          output: Output.object({
            schema: z.object({ answer: z.literal(42) }),
          }),
          providerOptions: {
            anthropic: { structuredOutputMode: 'outputFormat' },
          },
        });

        return {
          requestChecks: {
            'Native output format':
              at(result.request.body, 'output_config.format.type') ===
              'json_schema',
          },
          behaviorChecks: {
            'Known structured answer': result.output.answer === 42,
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.structuredOutputMode': {
    auto: {
      expected: 'The explicit auto mode produces a schema-valid object.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/output-object-zod.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Return the number 42 in the answer property.',
          output: Output.object({
            schema: z.object({ answer: z.literal(42) }),
          }),
          providerOptions: { anthropic: { structuredOutputMode: 'auto' } },
        });

        return {
          requestChecks: { 'Schema request sent': result.request.body != null },
          behaviorChecks: {
            'Known structured answer': result.output.answer === 42,
          },
          observation: result,
        };
      },
    },
    jsonTool: {
      expected: 'The explicit jsonTool mode produces a schema-valid object.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/output-object-zod.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Return the number 42 in the answer property.',
          output: Output.object({
            schema: z.object({ answer: z.literal(42) }),
          }),
          providerOptions: { anthropic: { structuredOutputMode: 'jsonTool' } },
        });

        return {
          requestChecks: {
            'JSON response tool': items(at(result.request.body, 'tools')).some(
              t => at(t, 'name') === 'json',
            ),
          },
          behaviorChecks: {
            'Known structured answer': result.output.answer === 42,
          },
          observation: result,
        };
      },
    },
    outputFormat: {
      expected:
        'The explicit outputFormat mode produces a schema-valid object.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/output-object-zod.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Return the number 42 in the answer property.',
          output: Output.object({
            schema: z.object({ answer: z.literal(42) }),
          }),
          providerOptions: {
            anthropic: { structuredOutputMode: 'outputFormat' },
          },
        });

        return {
          requestChecks: {
            'Native output format':
              at(result.request.body, 'output_config.format.type') ===
              'json_schema',
          },
          behaviorChecks: {
            'Known structured answer': result.output.answer === 42,
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.structuredOutput.native': {
    'output-format': {
      expected:
        'Native output_config.format reaches the API without JSON-tool fallback; answer is 42.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/output-object-zod.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Return the number 42 in the answer property.',
          output: Output.object({
            schema: z.object({ answer: z.literal(42) }),
          }),
          providerOptions: {
            anthropic: { structuredOutputMode: 'outputFormat' },
          },
        });

        return {
          requestChecks: {
            'Native output format':
              at(result.request.body, 'output_config.format.type') ===
              'json_schema',
          },
          behaviorChecks: {
            'Known structured answer': result.output.answer === 42,
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.tools.usage': {
    echo: {
      expected:
        'A custom tool definition reaches the API and a valid echo call is returned.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/tool-call.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Call echo exactly once with value "audit-42".',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
        });

        return {
          requestChecks: {
            'Tool definition forwarded': items(
              at(result.request.body, 'tools'),
            ).some(t => at(t, 'name') === 'echo'),
          },
          behaviorChecks: {
            'Expected tool input': result.toolCalls.some(
              call =>
                call.toolName === 'echo' &&
                at(call, 'input.value') === 'audit-42' &&
                at(call, 'invalid') !== true,
            ),
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.tools.forcedChoice': {
    'named-tool': {
      expected: 'The named tool choice is preserved and only echo is called.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/tool-choice.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Call echo exactly once with value "audit-42".',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
            other: tool({ inputSchema: z.object({ count: z.number() }) }),
          },
          toolChoice: { type: 'tool', toolName: 'echo' },
        });

        return {
          requestChecks: {
            'Named tool choice':
              at(result.request.body, 'tool_choice.type') === 'tool' &&
              at(result.request.body, 'tool_choice.name') === 'echo',
          },
          behaviorChecks: {
            'Expected tool input': result.toolCalls.some(
              call =>
                call.toolName === 'echo' &&
                at(call, 'input.value') === 'audit-42' &&
                at(call, 'invalid') !== true,
            ),
            'No other tool': result.toolCalls.every(
              call => call.toolName === 'echo',
            ),
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.tools.streaming': {
    eager: {
      expected:
        'The requested streaming switch is preserved; tool input start/delta/end and a complete call return.',
      sources: [
        'examples/ai-functions/src/stream-text/anthropic/fine-grained-tool-streaming.ts',
      ],
      run: async (model, record) => {
        const result = streamText({
          model,
          include: { requestBody: true, rawChunks: true },
          prompt:
            'Call echo with a value listing the numbers 1 through 200 separated by commas.',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          providerOptions: { anthropic: { toolStreaming: true } },
        });
        const events = [];
        let streamError: unknown;
        for await (const event of result.stream) {
          events.push(event);
          await record({ type: 'sdk-stream-event', event });
          if (event.type === 'error') streamError = event.error;
        }
        if (streamError != null) throw streamError;
        const steps = await result.steps;
        return {
          requestChecks: {
            'Eager flag preserved':
              steps.length > 0 &&
              steps.every(step =>
                items(at(step.request.body, 'tools')).some(
                  t =>
                    at(t, 'name') === 'echo' &&
                    at(t, 'eager_input_streaming') === true,
                ),
              ),
          },
          behaviorChecks: {
            'Input start': events.some(e => e.type === 'tool-input-start'),
            'Input delta': events.some(e => e.type === 'tool-input-delta'),
            'Input end': events.some(e => e.type === 'tool-input-end'),
            'Valid completed call': steps.some(step =>
              step.toolCalls.some(
                call =>
                  call.toolName === 'echo' &&
                  at(call, 'invalid') !== true &&
                  typeof at(call, 'input.value') === 'string',
              ),
            ),
          },
          observation: { events, steps },
        };
      },
    },
    standard: {
      expected:
        'The requested streaming switch is preserved; tool input start/delta/end and a complete call return.',
      sources: [
        'examples/ai-functions/src/stream-text/anthropic/fine-grained-tool-streaming.ts',
      ],
      run: async (model, record) => {
        const result = streamText({
          model,
          include: { requestBody: true, rawChunks: true },
          prompt:
            'Call echo with a value listing the numbers 1 through 200 separated by commas.',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          providerOptions: { anthropic: { toolStreaming: false } },
        });
        const events = [];
        let streamError: unknown;
        for await (const event of result.stream) {
          events.push(event);
          await record({ type: 'sdk-stream-event', event });
          if (event.type === 'error') streamError = event.error;
        }
        if (streamError != null) throw streamError;
        const steps = await result.steps;
        return {
          requestChecks: {
            'Eager flag preserved':
              steps.length > 0 &&
              steps.every(step =>
                items(at(step.request.body, 'tools')).some(
                  t =>
                    at(t, 'name') === 'echo' &&
                    at(t, 'eager_input_streaming') !== true,
                ),
              ),
          },
          behaviorChecks: {
            'Input start': events.some(e => e.type === 'tool-input-start'),
            'Input delta': events.some(e => e.type === 'tool-input-delta'),
            'Input end': events.some(e => e.type === 'tool-input-end'),
            'Valid completed call': steps.some(step =>
              step.toolCalls.some(
                call =>
                  call.toolName === 'echo' &&
                  at(call, 'invalid') !== true &&
                  typeof at(call, 'input.value') === 'string',
              ),
            ),
          },
          observation: { events, steps },
        };
      },
    },
  },
  'providerOptions.language.toolStreaming': {
    enabled: {
      expected:
        'The requested eager-streaming switch is preserved and tool input events return.',
      sources: [
        'examples/ai-functions/src/stream-text/anthropic/fine-grained-tool-streaming.ts',
      ],
      note: 'Chunk sizes and timing do not prove server scheduling.',
      run: async (model, record) => {
        const result = streamText({
          model,
          include: { requestBody: true, rawChunks: true },
          prompt:
            'Call echo with a value listing the numbers 1 through 200 separated by commas.',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          providerOptions: { anthropic: { toolStreaming: true } },
        });
        const events = [];
        let streamError: unknown;
        for await (const event of result.stream) {
          events.push(event);
          await record({ type: 'sdk-stream-event', event });
          if (event.type === 'error') streamError = event.error;
        }
        if (streamError != null) throw streamError;
        const steps = await result.steps;
        return {
          requestChecks: {
            'Eager flag preserved':
              steps.length > 0 &&
              steps.every(step =>
                items(at(step.request.body, 'tools')).some(
                  t =>
                    at(t, 'name') === 'echo' &&
                    at(t, 'eager_input_streaming') === true,
                ),
              ),
          },
          behaviorChecks: {
            'Input start': events.some(e => e.type === 'tool-input-start'),
            'Input delta': events.some(e => e.type === 'tool-input-delta'),
            'Input end': events.some(e => e.type === 'tool-input-end'),
            'Valid completed call': steps.some(step =>
              step.toolCalls.some(
                call =>
                  call.toolName === 'echo' &&
                  at(call, 'invalid') !== true &&
                  typeof at(call, 'input.value') === 'string',
              ),
            ),
          },
          observation: { events, steps },
        };
      },
    },
    disabled: {
      expected:
        'The requested eager-streaming switch is preserved and tool input events return.',
      sources: [
        'examples/ai-functions/src/stream-text/anthropic/fine-grained-tool-streaming.ts',
      ],
      note: 'Chunk sizes and timing do not prove server scheduling.',
      run: async (model, record) => {
        const result = streamText({
          model,
          include: { requestBody: true, rawChunks: true },
          prompt:
            'Call echo with a value listing the numbers 1 through 200 separated by commas.',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          providerOptions: { anthropic: { toolStreaming: false } },
        });
        const events = [];
        let streamError: unknown;
        for await (const event of result.stream) {
          events.push(event);
          await record({ type: 'sdk-stream-event', event });
          if (event.type === 'error') streamError = event.error;
        }
        if (streamError != null) throw streamError;
        const steps = await result.steps;
        return {
          requestChecks: {
            'Eager flag preserved':
              steps.length > 0 &&
              steps.every(step =>
                items(at(step.request.body, 'tools')).some(
                  t =>
                    at(t, 'name') === 'echo' &&
                    at(t, 'eager_input_streaming') !== true,
                ),
              ),
          },
          behaviorChecks: {
            'Input start': events.some(e => e.type === 'tool-input-start'),
            'Input delta': events.some(e => e.type === 'tool-input-delta'),
            'Input end': events.some(e => e.type === 'tool-input-end'),
            'Valid completed call': steps.some(step =>
              step.toolCalls.some(
                call =>
                  call.toolName === 'echo' &&
                  at(call, 'invalid') !== true &&
                  typeof at(call, 'input.value') === 'string',
              ),
            ),
          },
          observation: { events, steps },
        };
      },
    },
  },
  'capabilities.language.tools.computerUse': {
    '20241022': {
      expected:
        'The selected computer protocol reaches the API and returns a valid screenshot action.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/computer-use-computer.ts',
      ],
      note: 'Protocol-specific result. These versions are alternatives. No desktop action is executed.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Use the computer tool to take a screenshot now.',
          tools: {
            computer: anthropic.tools.computer_20241022({
              displayWidthPx: 1024,
              displayHeightPx: 768,
            }),
          },
        });

        return {
          requestChecks: {
            'Protocol forwarded': JSON.stringify(result.request.body).includes(
              'computer_20241022',
            ),
          },
          behaviorChecks: {
            'Screenshot action': result.toolCalls.some(
              call =>
                call.toolName === 'computer' &&
                at(call, 'input.action') === 'screenshot' &&
                at(call, 'invalid') !== true,
            ),
          },
          observation: result,
        };
      },
    },
    '20250124': {
      expected:
        'The selected computer protocol reaches the API and returns a valid screenshot action.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/computer-use-computer.ts',
      ],
      note: 'Protocol-specific result. These versions are alternatives. No desktop action is executed.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Use the computer tool to take a screenshot now.',
          tools: {
            computer: anthropic.tools.computer_20250124({
              displayWidthPx: 1024,
              displayHeightPx: 768,
            }),
          },
        });

        return {
          requestChecks: {
            'Protocol forwarded': JSON.stringify(result.request.body).includes(
              'computer_20250124',
            ),
          },
          behaviorChecks: {
            'Screenshot action': result.toolCalls.some(
              call =>
                call.toolName === 'computer' &&
                at(call, 'input.action') === 'screenshot' &&
                at(call, 'invalid') !== true,
            ),
          },
          observation: result,
        };
      },
    },
    '20251124': {
      expected:
        'The selected computer protocol reaches the API and returns a valid screenshot action.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/computer-use-computer.ts',
      ],
      note: 'Protocol-specific result. These versions are alternatives. No desktop action is executed.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Use the computer tool to take a screenshot now.',
          tools: {
            computer: anthropic.tools.computer_20251124({
              displayWidthPx: 1024,
              displayHeightPx: 768,
            }),
          },
        });

        return {
          requestChecks: {
            'Protocol forwarded': JSON.stringify(result.request.body).includes(
              'computer_20251124',
            ),
          },
          behaviorChecks: {
            'Screenshot action': result.toolCalls.some(
              call =>
                call.toolName === 'computer' &&
                at(call, 'input.action') === 'screenshot' &&
                at(call, 'invalid') !== true,
            ),
          },
          observation: result,
        };
      },
    },
    toolset: {
      expected:
        'The selected computer protocol reaches the API and returns a valid screenshot action.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/computer-use-computer.ts',
      ],
      note: 'Protocol-specific result. These versions are alternatives. No desktop action is executed.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Use the computer tool to take a screenshot now.',
          tools: { computer: anthropic.tools.computerToolset_20260801({}) },
        });

        return {
          requestChecks: {
            'Protocol forwarded': JSON.stringify(result.request.body).includes(
              'computer_toolset_20260801',
            ),
          },
          behaviorChecks: {
            'Screenshot action': result.toolCalls.some(
              call =>
                call.toolName === 'computer' &&
                at(call, 'input.action') === 'screenshot' &&
                at(call, 'invalid') !== true,
            ),
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.tools.webSearch': {
    search: {
      expected: 'Web search is invoked and returns actual search sources.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/web-search-tool.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Use web search to find the official Anthropic Messages API documentation. Cite the result.',
          tools: {
            web_search: anthropic.tools.webSearch_20250305({ maxUses: 1 }),
          },
        });

        return {
          requestChecks: {
            'Search definition': JSON.stringify(result.request.body).includes(
              'web_search_20250305',
            ),
          },
          behaviorChecks: {
            'Search called': result.toolCalls.some(
              call => call.toolName === 'web_search',
            ),
            'Search sources returned': result.sources.length > 0,
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.tools.toolSearch': {
    bm25: {
      expected:
        'Tool search discovers the deferred echo tool, then the model calls it.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/tool-search-bm25.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Search the available tools for echo, then call it with value audit-42.',
          stopWhen: isStepCount(3),
          tools: {
            toolSearch: anthropic.tools.toolSearchBm25_20251119(),
            echo: tool({
              description: 'Echo a supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
              providerOptions: { anthropic: { deferLoading: true } },
            }),
          },
        });

        return {
          requestChecks: {
            'Deferred tool': JSON.stringify(
              result.steps[0]?.request.body,
            ).includes('"defer_loading":true'),
          },
          behaviorChecks: {
            'Search called': result.toolCalls.some(
              call => call.toolName === 'toolSearch',
            ),
            'Expected tool input': result.toolCalls.some(
              call =>
                call.toolName === 'echo' &&
                at(call, 'input.value') === 'audit-42' &&
                at(call, 'invalid') !== true,
            ),
          },
          observation: result,
        };
      },
    },
    regex: {
      expected:
        'Tool search discovers the deferred echo tool, then the model calls it.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/tool-search-regex.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Search the available tools for echo, then call it with value audit-42.',
          stopWhen: isStepCount(3),
          tools: {
            toolSearch: anthropic.tools.toolSearchRegex_20251119(),
            echo: tool({
              description: 'Echo a supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
              providerOptions: { anthropic: { deferLoading: true } },
            }),
          },
        });

        return {
          requestChecks: {
            'Deferred tool': JSON.stringify(
              result.steps[0]?.request.body,
            ).includes('"defer_loading":true'),
          },
          behaviorChecks: {
            'Search called': result.toolCalls.some(
              call => call.toolName === 'toolSearch',
            ),
            'Expected tool input': result.toolCalls.some(
              call =>
                call.toolName === 'echo' &&
                at(call, 'input.value') === 'audit-42' &&
                at(call, 'invalid') !== true,
            ),
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.reasoning.adaptive': {
    adaptive: {
      expected:
        'The exact thinking mode reaches the API and reasoning evidence returns.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/adaptive-thinking.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: {
            anthropic: {
              thinking: { type: 'adaptive', display: 'summarized' },
            },
          },
        });

        return {
          requestChecks: {
            'Exact thinking mode':
              at(result.request.body, 'thinking.type') === 'adaptive',
          },
          behaviorChecks: {
            'Reasoning block returned': result.content.some(
              part => part.type === 'reasoning',
            ),
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.reasoning.support': {
    adaptive: {
      expected: 'This thinking mode returns a reasoning block.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/adaptive-thinking.ts',
      ],
      note: 'Thinking modes are alternatives; failure of one mode does not disprove reasoning support.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: {
            anthropic: {
              thinking: { type: 'adaptive', display: 'summarized' },
            },
          },
        });

        return {
          requestChecks: {
            'Exact thinking mode':
              at(result.request.body, 'thinking.type') === 'adaptive',
          },
          behaviorChecks: {
            'Reasoning block returned': result.content.some(
              part => part.type === 'reasoning',
            ),
          },
          observation: result,
        };
      },
    },
    enabled: {
      expected: 'This thinking mode returns a reasoning block.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/adaptive-thinking.ts',
      ],
      note: 'Thinking modes are alternatives; failure of one mode does not disprove reasoning support.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: {
            anthropic: { thinking: { type: 'enabled', budgetTokens: 1024 } },
          },
        });

        return {
          requestChecks: {
            'Exact thinking mode':
              at(result.request.body, 'thinking.type') === 'enabled',
            'Exact budget':
              at(result.request.body, 'thinking.budget_tokens') === 1024,
          },
          behaviorChecks: {
            'Reasoning block returned': result.content.some(
              part => part.type === 'reasoning',
            ),
          },
          observation: result,
        };
      },
    },
    between_tools: {
      expected: 'This thinking mode returns a reasoning block.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/claude-sonnet-5-5-between-tools.ts',
      ],
      note: 'Thinking modes are alternatives; failure of one mode does not disprove reasoning support.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Call echo exactly once with value "audit-42".',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          stopWhen: isStepCount(3),
          providerOptions: {
            anthropic: { thinking: { type: 'between_tools' } },
          },
        });

        return {
          requestChecks: {
            'Exact thinking mode':
              at(result.request.body, 'thinking.type') === 'between_tools',
          },
          behaviorChecks: {
            'Reasoning block returned': result.content.some(
              part => part.type === 'reasoning',
            ),
            'Expected tool input': result.toolCalls.some(
              call =>
                call.toolName === 'echo' &&
                at(call, 'input.value') === 'audit-42' &&
                at(call, 'invalid') !== true,
            ),
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.thinking': {
    adaptive: {
      expected:
        'The explicit thinking configuration is preserved and returns reasoning.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/adaptive-thinking.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: {
            anthropic: {
              thinking: { type: 'adaptive', display: 'summarized' },
            },
          },
        });

        return {
          requestChecks: {
            'Exact thinking mode':
              at(result.request.body, 'thinking.type') === 'adaptive',
          },
          behaviorChecks: {
            'Reasoning block returned': result.content.some(
              part => part.type === 'reasoning',
            ),
          },
          observation: result,
        };
      },
    },
    enabled: {
      expected:
        'The explicit thinking configuration is preserved and returns reasoning.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/adaptive-thinking.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: {
            anthropic: { thinking: { type: 'enabled', budgetTokens: 1024 } },
          },
        });

        return {
          requestChecks: {
            'Exact thinking mode':
              at(result.request.body, 'thinking.type') === 'enabled',
            'Exact budget':
              at(result.request.body, 'thinking.budget_tokens') === 1024,
          },
          behaviorChecks: {
            'Reasoning block returned': result.content.some(
              part => part.type === 'reasoning',
            ),
          },
          observation: result,
        };
      },
    },
    between_tools: {
      expected:
        'The explicit thinking configuration is preserved and returns reasoning.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/claude-sonnet-5-5-between-tools.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Call echo exactly once with value "audit-42".',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          stopWhen: isStepCount(3),
          providerOptions: {
            anthropic: { thinking: { type: 'between_tools' } },
          },
        });

        return {
          requestChecks: {
            'Exact thinking mode':
              at(result.request.body, 'thinking.type') === 'between_tools',
          },
          behaviorChecks: {
            'Reasoning block returned': result.content.some(
              part => part.type === 'reasoning',
            ),
            'Expected tool input': result.toolCalls.some(
              call =>
                call.toolName === 'echo' &&
                at(call, 'input.value') === 'audit-42' &&
                at(call, 'invalid') !== true,
            ),
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.reasoning.budget': {
    enabled: {
      expected:
        'The exact thinking mode reaches the API and reasoning evidence returns.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/adaptive-thinking.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: {
            anthropic: { thinking: { type: 'enabled', budgetTokens: 1024 } },
          },
        });

        return {
          requestChecks: {
            'Exact thinking mode':
              at(result.request.body, 'thinking.type') === 'enabled',
            'Exact budget':
              at(result.request.body, 'thinking.budget_tokens') === 1024,
          },
          behaviorChecks: {
            'Reasoning block returned': result.content.some(
              part => part.type === 'reasoning',
            ),
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.reasoning.betweenTools': {
    between_tools: {
      expected:
        'The exact thinking mode reaches the API and reasoning evidence returns.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/claude-sonnet-5-5-between-tools.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Call echo exactly once with value "audit-42".',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          stopWhen: isStepCount(3),
          providerOptions: {
            anthropic: { thinking: { type: 'between_tools' } },
          },
        });

        return {
          requestChecks: {
            'Exact thinking mode':
              at(result.request.body, 'thinking.type') === 'between_tools',
          },
          behaviorChecks: {
            'Reasoning block returned': result.content.some(
              part => part.type === 'reasoning',
            ),
            'Expected tool input': result.toolCalls.some(
              call =>
                call.toolName === 'echo' &&
                at(call, 'input.value') === 'audit-42' &&
                at(call, 'invalid') !== true,
            ),
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.reasoning.efforts': {
    low: {
      expected: 'The API accepts the explicitly forwarded low effort.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/xhigh-effort.ts',
      ],
      note: 'Acceptance only; reasoning quality does not prove how the server applies effort.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: { anthropic: { effort: 'low' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'output_config.effort') === 'low',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    medium: {
      expected: 'The API accepts the explicitly forwarded medium effort.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/xhigh-effort.ts',
      ],
      note: 'Acceptance only; reasoning quality does not prove how the server applies effort.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: { anthropic: { effort: 'medium' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'output_config.effort') === 'medium',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    high: {
      expected: 'The API accepts the explicitly forwarded high effort.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/xhigh-effort.ts',
      ],
      note: 'Acceptance only; reasoning quality does not prove how the server applies effort.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: { anthropic: { effort: 'high' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'output_config.effort') === 'high',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    xhigh: {
      expected: 'The API accepts the explicitly forwarded xhigh effort.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/xhigh-effort.ts',
      ],
      note: 'Acceptance only; reasoning quality does not prove how the server applies effort.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: { anthropic: { effort: 'xhigh' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'output_config.effort') === 'xhigh',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    max: {
      expected: 'The API accepts the explicitly forwarded max effort.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/xhigh-effort.ts',
      ],
      note: 'Acceptance only; reasoning quality does not prove how the server applies effort.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: { anthropic: { effort: 'max' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'output_config.effort') === 'max',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.effort': {
    low: {
      expected: 'The API accepts the explicitly forwarded low effort.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/xhigh-effort.ts',
      ],
      note: 'Acceptance only; reasoning quality does not prove how the server applies effort.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: { anthropic: { effort: 'low' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'output_config.effort') === 'low',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    medium: {
      expected: 'The API accepts the explicitly forwarded medium effort.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/xhigh-effort.ts',
      ],
      note: 'Acceptance only; reasoning quality does not prove how the server applies effort.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: { anthropic: { effort: 'medium' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'output_config.effort') === 'medium',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    high: {
      expected: 'The API accepts the explicitly forwarded high effort.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/xhigh-effort.ts',
      ],
      note: 'Acceptance only; reasoning quality does not prove how the server applies effort.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: { anthropic: { effort: 'high' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'output_config.effort') === 'high',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    xhigh: {
      expected: 'The API accepts the explicitly forwarded xhigh effort.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/xhigh-effort.ts',
      ],
      note: 'Acceptance only; reasoning quality does not prove how the server applies effort.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: { anthropic: { effort: 'xhigh' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'output_config.effort') === 'xhigh',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    max: {
      expected: 'The API accepts the explicitly forwarded max effort.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/xhigh-effort.ts',
      ],
      note: 'Acceptance only; reasoning quality does not prove how the server applies effort.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: { anthropic: { effort: 'max' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'output_config.effort') === 'max',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.reasoning.supportsXhighEffort': {
    xhigh: {
      expected: 'The xhigh setting is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/xhigh-effort.ts',
      ],
      note: 'Acceptance only.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: { anthropic: { effort: 'xhigh' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'output_config.effort') === 'xhigh',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.reasoning.canDisable': {
    'default-effort': {
      expected:
        'Disabled thinking is preserved; a normal answer returns without reasoning.',
      sources: ['content/providers/01-ai-sdk-providers/05-anthropic.mdx'],
      note: 'If this combination is rejected, inspect whether the rejection concerns thinking, effort, or their combination.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Reply OK.',
          providerOptions: { anthropic: { thinking: { type: 'disabled' } } },
        });

        return {
          requestChecks: {
            'Thinking explicitly disabled':
              at(result.request.body, 'thinking.type') === 'disabled',
          },
          behaviorChecks: {
            'Answer returned': /\bok\b/i.test(result.text),
            'No reasoning blocks': !result.content.some(
              part => part.type === 'reasoning',
            ),
          },
          observation: result,
        };
      },
    },
    low: {
      expected:
        'Disabled thinking is preserved; a normal answer returns without reasoning.',
      sources: ['content/providers/01-ai-sdk-providers/05-anthropic.mdx'],
      note: 'If this combination is rejected, inspect whether the rejection concerns thinking, effort, or their combination.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Reply OK.',
          providerOptions: {
            anthropic: { thinking: { type: 'disabled' }, effort: 'low' },
          },
        });

        return {
          requestChecks: {
            'Thinking explicitly disabled':
              at(result.request.body, 'thinking.type') === 'disabled',
            'Effort preserved':
              at(result.request.body, 'output_config.effort') === 'low',
          },
          behaviorChecks: {
            'Answer returned': /\bok\b/i.test(result.text),
            'No reasoning blocks': !result.content.some(
              part => part.type === 'reasoning',
            ),
          },
          observation: result,
        };
      },
    },
    high: {
      expected:
        'Disabled thinking is preserved; a normal answer returns without reasoning.',
      sources: ['content/providers/01-ai-sdk-providers/05-anthropic.mdx'],
      note: 'If this combination is rejected, inspect whether the rejection concerns thinking, effort, or their combination.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Reply OK.',
          providerOptions: {
            anthropic: { thinking: { type: 'disabled' }, effort: 'high' },
          },
        });

        return {
          requestChecks: {
            'Thinking explicitly disabled':
              at(result.request.body, 'thinking.type') === 'disabled',
            'Effort preserved':
              at(result.request.body, 'output_config.effort') === 'high',
          },
          behaviorChecks: {
            'Answer returned': /\bok\b/i.test(result.text),
            'No reasoning blocks': !result.content.some(
              part => part.type === 'reasoning',
            ),
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.reasoning.canDisableAboveHighEffort': {
    xhigh: {
      expected:
        'Disabled thinking is preserved; a normal answer returns without reasoning.',
      sources: ['content/providers/01-ai-sdk-providers/05-anthropic.mdx'],
      note: 'If this combination is rejected, inspect whether the rejection concerns thinking, effort, or their combination.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Reply OK.',
          providerOptions: {
            anthropic: { thinking: { type: 'disabled' }, effort: 'xhigh' },
          },
        });

        return {
          requestChecks: {
            'Thinking explicitly disabled':
              at(result.request.body, 'thinking.type') === 'disabled',
            'Effort preserved':
              at(result.request.body, 'output_config.effort') === 'xhigh',
          },
          behaviorChecks: {
            'Answer returned': /\bok\b/i.test(result.text),
            'No reasoning blocks': !result.content.some(
              part => part.type === 'reasoning',
            ),
          },
          observation: result,
        };
      },
    },
    max: {
      expected:
        'Disabled thinking is preserved; a normal answer returns without reasoning.',
      sources: ['content/providers/01-ai-sdk-providers/05-anthropic.mdx'],
      note: 'If this combination is rejected, inspect whether the rejection concerns thinking, effort, or their combination.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Reply OK.',
          providerOptions: {
            anthropic: { thinking: { type: 'disabled' }, effort: 'max' },
          },
        });

        return {
          requestChecks: {
            'Thinking explicitly disabled':
              at(result.request.body, 'thinking.type') === 'disabled',
            'Effort preserved':
              at(result.request.body, 'output_config.effort') === 'max',
          },
          behaviorChecks: {
            'Answer returned': /\bok\b/i.test(result.text),
            'No reasoning blocks': !result.content.some(
              part => part.type === 'reasoning',
            ),
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.sampling.temperature': {
    'thinking-disabled': {
      expected:
        'temperature and the explicit disabled thinking mode both reach the API unchanged.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/reasoning.ts',
      ],
      note: 'Acceptance only. A rejection may concern the thinking mode or an incompatible combination; review the full error.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Write a short greeting.',
          temperature: 0.3,
          providerOptions: { anthropic: { thinking: { type: 'disabled' } } },
        });

        return {
          requestChecks: {
            'Sampling value preserved':
              at(result.request.body, 'temperature') === 0.3,
            'Thinking mode preserved':
              at(result.request.body, 'thinking.type') === 'disabled',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'thinking-adaptive': {
      expected:
        'temperature and the explicit adaptive thinking mode both reach the API unchanged.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/reasoning.ts',
      ],
      note: 'Acceptance only. A rejection may concern the thinking mode or an incompatible combination; review the full error.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Write a short greeting.',
          temperature: 0.3,
          providerOptions: { anthropic: { thinking: { type: 'adaptive' } } },
        });

        return {
          requestChecks: {
            'Sampling value preserved':
              at(result.request.body, 'temperature') === 0.3,
            'Thinking mode preserved':
              at(result.request.body, 'thinking.type') === 'adaptive',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'thinking-enabled': {
      expected:
        'temperature and the explicit enabled thinking mode both reach the API unchanged.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/reasoning.ts',
      ],
      note: 'Acceptance only. A rejection may concern the thinking mode or an incompatible combination; review the full error.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Write a short greeting.',
          temperature: 0.3,
          providerOptions: {
            anthropic: { thinking: { type: 'enabled', budgetTokens: 1024 } },
          },
        });

        return {
          requestChecks: {
            'Sampling value preserved':
              at(result.request.body, 'temperature') === 0.3,
            'Thinking mode preserved':
              at(result.request.body, 'thinking.type') === 'enabled',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.sampling.topP': {
    'thinking-disabled': {
      expected:
        'topP and the explicit disabled thinking mode both reach the API unchanged.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/reasoning.ts',
      ],
      note: 'Acceptance only. A rejection may concern the thinking mode or an incompatible combination; review the full error.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Write a short greeting.',
          topP: 0.8,
          providerOptions: { anthropic: { thinking: { type: 'disabled' } } },
        });

        return {
          requestChecks: {
            'Sampling value preserved':
              at(result.request.body, 'top_p') === 0.8,
            'Thinking mode preserved':
              at(result.request.body, 'thinking.type') === 'disabled',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'thinking-adaptive': {
      expected:
        'topP and the explicit adaptive thinking mode both reach the API unchanged.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/reasoning.ts',
      ],
      note: 'Acceptance only. A rejection may concern the thinking mode or an incompatible combination; review the full error.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Write a short greeting.',
          topP: 0.8,
          providerOptions: { anthropic: { thinking: { type: 'adaptive' } } },
        });

        return {
          requestChecks: {
            'Sampling value preserved':
              at(result.request.body, 'top_p') === 0.8,
            'Thinking mode preserved':
              at(result.request.body, 'thinking.type') === 'adaptive',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'thinking-enabled': {
      expected:
        'topP and the explicit enabled thinking mode both reach the API unchanged.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/reasoning.ts',
      ],
      note: 'Acceptance only. A rejection may concern the thinking mode or an incompatible combination; review the full error.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Write a short greeting.',
          topP: 0.8,
          providerOptions: {
            anthropic: { thinking: { type: 'enabled', budgetTokens: 1024 } },
          },
        });

        return {
          requestChecks: {
            'Sampling value preserved':
              at(result.request.body, 'top_p') === 0.8,
            'Thinking mode preserved':
              at(result.request.body, 'thinking.type') === 'enabled',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.sampling.topK': {
    'thinking-disabled': {
      expected:
        'topK and the explicit disabled thinking mode both reach the API unchanged.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/reasoning.ts',
      ],
      note: 'Acceptance only. A rejection may concern the thinking mode or an incompatible combination; review the full error.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Write a short greeting.',
          topK: 20,
          providerOptions: { anthropic: { thinking: { type: 'disabled' } } },
        });

        return {
          requestChecks: {
            'Sampling value preserved': at(result.request.body, 'top_k') === 20,
            'Thinking mode preserved':
              at(result.request.body, 'thinking.type') === 'disabled',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'thinking-adaptive': {
      expected:
        'topK and the explicit adaptive thinking mode both reach the API unchanged.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/reasoning.ts',
      ],
      note: 'Acceptance only. A rejection may concern the thinking mode or an incompatible combination; review the full error.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Write a short greeting.',
          topK: 20,
          providerOptions: { anthropic: { thinking: { type: 'adaptive' } } },
        });

        return {
          requestChecks: {
            'Sampling value preserved': at(result.request.body, 'top_k') === 20,
            'Thinking mode preserved':
              at(result.request.body, 'thinking.type') === 'adaptive',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'thinking-enabled': {
      expected:
        'topK and the explicit enabled thinking mode both reach the API unchanged.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/reasoning.ts',
      ],
      note: 'Acceptance only. A rejection may concern the thinking mode or an incompatible combination; review the full error.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Write a short greeting.',
          topK: 20,
          providerOptions: {
            anthropic: { thinking: { type: 'enabled', budgetTokens: 1024 } },
          },
        });

        return {
          requestChecks: {
            'Sampling value preserved': at(result.request.body, 'top_k') === 20,
            'Thinking mode preserved':
              at(result.request.body, 'thinking.type') === 'enabled',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.sampling.logprobs': {
    manual: {
      expected:
        'Token log probabilities would need a supported public SDK option and result.',
      sources: ['packages/anthropic/src/anthropic-language-model.ts'],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'No public Anthropic AI SDK logprobs option/result exists.',
        };
      },
    },
  },
  'capabilities.language.compaction': {
    'on-demand': {
      expected:
        'On-demand compaction returns a signed summary preserving the project code.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/on-demand-compaction.ts',
      ],
      note: 'On-demand and threshold compaction are separate configurations of the broad capability.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          messages: [
            { role: 'user', content: 'Remember the project code COBALT-42.' },
            { role: 'assistant', content: 'The project code is COBALT-42.' },
            { role: 'user', content: 'We will need that code later.' },
          ],
          providerOptions: {
            anthropic: {
              compaction: {
                type: 'summarize',
                instructions: 'Preserve the project code.',
              },
            },
          },
        });

        return {
          requestChecks: {
            'Compaction forwarded':
              at(result.request.body, 'compaction.type') === 'summarize',
          },
          behaviorChecks: {
            'Compaction stop reason': result.rawFinishReason === 'compaction',
            'Signed summary with known fact':
              result.finalStep.response.messages.some(
                message =>
                  Array.isArray(message.content) &&
                  message.content.some(
                    part =>
                      part.type === 'text' &&
                      typeof at(part, 'providerOptions.anthropic.signature') ===
                        'string' &&
                      part.text.includes('COBALT-42'),
                  ),
              ),
          },
          observation: result,
        };
      },
    },
    threshold: {
      expected:
        'A large history crosses the threshold and produces a compaction edit or block.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/compaction.ts',
      ],
      note: 'Large input. No compaction event is inconclusive, including when the threshold was not crossed.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          messages: [
            {
              role: 'user',
              content: Array.from(
                { length: 10000 },
                (_, i) => `Record ${i}: preserve marker COBALT-42.`,
              ).join('\n'),
            },
            { role: 'assistant', content: 'The marker is COBALT-42.' },
            { role: 'user', content: 'Summarize the marker.' },
          ],
          providerOptions: {
            anthropic: {
              contextManagement: {
                edits: [
                  {
                    type: 'compact_20260112',
                    trigger: { type: 'input_tokens', value: 50000 },
                  },
                ],
              },
            },
          },
        });

        return {
          requestChecks: {
            'Compaction edit forwarded': JSON.stringify(
              result.request.body,
            ).includes('compact_20260112'),
          },
          behaviorChecks: {
            'Compaction applied': result.steps.some(
              step =>
                items(
                  at(
                    step,
                    'providerMetadata.anthropic.contextManagement.appliedEdits',
                  ),
                ).some(edit => at(edit, 'type') === 'compact_20260112') ||
                items(at(step, 'response.body.content')).some(
                  part => at(part, 'type') === 'compaction',
                ),
            ),
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.compaction': {
    summarize: {
      expected: 'A signed summary and compaction stop reason are returned.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/on-demand-compaction.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          messages: [
            { role: 'user', content: 'Remember the project code COBALT-42.' },
            { role: 'assistant', content: 'The project code is COBALT-42.' },
            { role: 'user', content: 'We will need that code later.' },
          ],
          providerOptions: {
            anthropic: {
              compaction: {
                type: 'summarize',
                instructions: 'Preserve the project code.',
              },
            },
          },
        });

        return {
          requestChecks: {
            'Compaction forwarded':
              at(result.request.body, 'compaction.type') === 'summarize',
          },
          behaviorChecks: {
            'Compaction stop reason': result.rawFinishReason === 'compaction',
            'Signed summary with known fact':
              result.finalStep.response.messages.some(
                message =>
                  Array.isArray(message.content) &&
                  message.content.some(
                    part =>
                      part.type === 'text' &&
                      typeof at(part, 'providerOptions.anthropic.signature') ===
                        'string' &&
                      part.text.includes('COBALT-42'),
                  ),
              ),
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.contextManagement': {
    compaction: {
      expected: 'The requested context edit actually compacts the history.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/compaction.ts',
      ],
      note: 'Large input; another context-management strategy may be supported even if compaction is rejected.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          messages: [
            {
              role: 'user',
              content: Array.from(
                { length: 10000 },
                (_, i) => `Record ${i}: preserve marker COBALT-42.`,
              ).join('\n'),
            },
            { role: 'assistant', content: 'The marker is COBALT-42.' },
            { role: 'user', content: 'Summarize the marker.' },
          ],
          providerOptions: {
            anthropic: {
              contextManagement: {
                edits: [
                  {
                    type: 'compact_20260112',
                    trigger: { type: 'input_tokens', value: 50000 },
                  },
                ],
              },
            },
          },
        });

        return {
          requestChecks: {
            'Compaction edit forwarded': JSON.stringify(
              result.request.body,
            ).includes('compact_20260112'),
          },
          behaviorChecks: {
            'Compaction applied': result.steps.some(
              step =>
                items(
                  at(
                    step,
                    'providerMetadata.anthropic.contextManagement.appliedEdits',
                  ),
                ).some(edit => at(edit, 'type') === 'compact_20260112') ||
                items(at(step, 'response.body.content')).some(
                  part => at(part, 'type') === 'compaction',
                ),
            ),
          },
          observation: result,
        };
      },
    },
    'clear-tool-uses': {
      expected:
        'An old tool result is actually cleared, as confirmed by applied-edit metadata.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/context-management-tool-uses.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          messages: [
            { role: 'user', content: 'Echo first.' },
            {
              role: 'assistant',
              content: [
                {
                  type: 'tool-call',
                  toolCallId: 'audit_1',
                  toolName: 'echo',
                  input: { value: 'first' },
                },
              ],
            },
            {
              role: 'tool',
              content: [
                {
                  type: 'tool-result',
                  toolCallId: 'audit_1',
                  toolName: 'echo',
                  output: {
                    type: 'json',
                    value: {
                      value: 'first',
                      detail: 'Old reference information. '.repeat(3000),
                    },
                  },
                },
              ],
            },
            { role: 'user', content: 'Echo second.' },
            {
              role: 'assistant',
              content: [
                {
                  type: 'tool-call',
                  toolCallId: 'audit_2',
                  toolName: 'echo',
                  input: { value: 'second' },
                },
              ],
            },
            {
              role: 'tool',
              content: [
                {
                  type: 'tool-result',
                  toolCallId: 'audit_2',
                  toolName: 'echo',
                  output: { type: 'json', value: { value: 'second' } },
                },
              ],
            },
            { role: 'user', content: 'Reply OK.' },
          ],
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          providerOptions: {
            anthropic: {
              contextManagement: {
                edits: [
                  {
                    type: 'clear_tool_uses_20250919',
                    trigger: { type: 'tool_uses', value: 1 },
                    keep: { type: 'tool_uses', value: 1 },
                  },
                ],
              },
            },
          },
        });

        return {
          requestChecks: {
            'Context edit forwarded':
              at(result.request.body, 'context_management.edits.0.type') ===
              'clear_tool_uses_20250919',
          },
          behaviorChecks: {
            'Old tool use cleared': result.steps.some(step =>
              items(
                at(
                  step,
                  'providerMetadata.anthropic.contextManagement.appliedEdits',
                ),
              ).some(edit => Number(at(edit, 'clearedToolUses')) > 0),
            ),
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.disableParallelToolUse': {
    'one-call-per-response': {
      expected:
        'The wire flag is set and at most one tool call returns per response.',
      sources: [
        'examples/ai-functions/src/stream-text/anthropic/disable-parallel-tools.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Call echo twice: first with value first, then with value second. Both tasks are independent.',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          providerOptions: { anthropic: { disableParallelToolUse: true } },
        });

        return {
          requestChecks: {
            'Parallel calls disabled':
              at(
                result.request.body,
                'tool_choice.disable_parallel_tool_use',
              ) === true,
          },
          behaviorChecks: {
            'Tool used': result.toolCalls.length > 0,
            'At most one call per response': result.steps.every(
              step => step.toolCalls.length <= 1,
            ),
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.cacheControl': {
    'write-then-read': {
      expected:
        'A sufficiently long identical prefix creates a cache entry, then produces a cache read.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/cache-control.ts',
      ],
      note: 'Two requests with a large prefix. Cache availability/minimum length may make the result inconclusive.',
      run: async model => {
        const messages: ModelMessage[] = [
          {
            role: 'user',
            content:
              Array.from(
                { length: 6000 },
                (_, i) => `Record ${i}: the audit marker is COBALT-42.`,
              ).join('\n') + '\nReply with the marker.',
          },
        ];
        const first = await generateText({
          model,
          messages,
          include: { requestBody: true, responseBody: true },
          providerOptions: {
            anthropic: { cacheControl: { type: 'ephemeral' } },
          },
        });
        const second = await generateText({
          model,
          messages,
          include: { requestBody: true, responseBody: true },
          providerOptions: {
            anthropic: { cacheControl: { type: 'ephemeral' } },
          },
        });
        return {
          requestChecks: {
            'Cache control forwarded':
              JSON.stringify(first.request.body).includes('"cache_control"') &&
              JSON.stringify(second.request.body).includes('"cache_control"'),
          },
          behaviorChecks: {
            'Cache created':
              (first.usage.inputTokenDetails.cacheWriteTokens ?? 0) > 0,
            'Cache read':
              (second.usage.inputTokenDetails.cacheReadTokens ?? 0) > 0,
          },
          observation: { first, second },
        };
      },
    },
  },
  'providerOptions.language.thread': {
    'create-then-continue': {
      expected: 'The continuation recalls a random marker that is not resent.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/message-threads.ts',
      ],
      run: async model => {
        const marker = `COBALT-${crypto.randomUUID()}`;
        const first = await generateText({
          model,
          prompt: `Remember the project marker ${marker}. Reply OK.`,
          include: { requestBody: true, responseBody: true },
          providerOptions: { anthropic: { thread: { type: 'create' } } },
        });
        if (first.response.id == null)
          throw new Error('Thread create returned no message ID.');
        const second = await generateText({
          model,
          prompt:
            'What exact project marker did I ask you to remember? Reply with only that marker.',
          include: { requestBody: true, responseBody: true },
          providerOptions: {
            anthropic: {
              thread: {
                type: 'continue',
                previousMessageId: first.response.id,
              },
            },
          },
        });
        return {
          requestChecks: {
            'Create requested':
              at(first.request.body, 'thread.type') === 'create',
            'Continuation requested':
              at(second.request.body, 'thread.previous_message_id') ===
              first.response.id,
            'Marker not resent': !JSON.stringify(
              at(second.request.body, 'messages'),
            ).includes(marker),
          },
          behaviorChecks: {
            'Random marker recalled': second.text.includes(marker),
          },
          observation: { first, second },
        };
      },
    },
  },
  'providerOptions.language.sendReasoning': {
    'omit-prior-reasoning': {
      expected:
        'Genuine earlier reasoning exists, but it is removed from the replay request.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/reasoning-chatbot.ts',
      ],
      run: async model => {
        const first = await generateText({
          model,
          prompt: 'Find the smallest integer divisible by 1 through 17.',
          reasoning: 'high',
          include: { requestBody: true, responseBody: true },
        });
        const second = await generateText({
          model,
          messages: [
            {
              role: 'user',
              content: 'Find the smallest integer divisible by 1 through 17.',
            },
            ...first.response.messages,
            { role: 'user', content: 'Reply OK.' },
          ],
          include: { requestBody: true, responseBody: true },
          providerOptions: { anthropic: { sendReasoning: false } },
        });
        return {
          requestChecks: {
            'Replay contains no prior thinking blocks': !JSON.stringify(
              at(second.request.body, 'messages'),
            ).includes('"type":"thinking"'),
          },
          behaviorChecks: {
            'Original reasoning exists': first.content.some(
              part => part.type === 'reasoning',
            ),
            'Replay completed': second.text.length > 0,
          },
          observation: { first, second },
        };
      },
    },
  },
  'providerOptions.language.includePings': {
    stream: {
      expected:
        'The SDK exposes a real provider heartbeat as a typed ping event.',
      sources: ['examples/ai-functions/src/stream-text/anthropic/ping.ts'],
      note: 'SDK stream switch; no HTTP field is expected. A short response may have no ping.',
      run: async (model, record) => {
        const result = streamText({
          model,
          include: { requestBody: true, rawChunks: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 17. Check your result carefully.',
          providerOptions: { anthropic: { includePings: true } },
        });
        const events = [];
        let streamError: unknown;
        for await (const event of result.stream) {
          events.push(event);
          await record({ type: 'sdk-stream-event', event });
          if (event.type === 'error') streamError = event.error;
        }
        if (streamError != null) throw streamError;
        const steps = await result.steps;
        return {
          requestChecks: {},
          behaviorChecks: {
            'Typed ping observed': events.some(event => event.type === 'ping'),
          },
          observation: { events, steps },
        };
      },
    },
  },
  'providerOptions.language.midConversationSystemMessages': {
    generate: {
      expected:
        'The later first system message stays inline and the model follows its new instruction.',
      sources: [
        'content/providers/01-ai-sdk-providers/05-anthropic.mdx#mid-conversation-system-controls',
        'examples/ai-functions/src/generate-text/anthropic/mid-conversation-system.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          allowSystemInMessages: true,
          messages: [
            { role: 'user', content: 'Reply with OLD.' },
            { role: 'assistant', content: 'OLD' },
            { role: 'user', content: 'What should you reply with now?' },
            {
              role: 'system',
              content:
                'For this turn, reply with exactly COBALT-42 and nothing else.',
            },
          ],
          providerOptions: {
            anthropic: { midConversationSystemMessages: true },
          },
        });

        return {
          requestChecks: {
            'System message was not hoisted':
              at(result.request.body, 'system') == null,
            'Message order preserved':
              items(at(result.request.body, 'messages'))
                .map(message => at(message, 'role'))
                .join(',') === 'user,assistant,user,system',
            'Later instruction preserved':
              at(result.request.body, 'messages.3.content.0.text') ===
              'For this turn, reply with exactly COBALT-42 and nothing else.',
          },
          behaviorChecks: {
            'Later system instruction followed':
              result.text.trim() === 'COBALT-42',
          },
          observation: result,
        };
      },
    },
    stream: {
      expected:
        'The later first system message stays inline and the streamed answer follows its new instruction.',
      sources: [
        'content/providers/01-ai-sdk-providers/05-anthropic.mdx#mid-conversation-system-controls',
        'examples/ai-functions/src/stream-text/anthropic/mid-conversation-system.ts',
      ],
      run: async (model, record) => {
        const result = streamText({
          model,
          include: { requestBody: true, rawChunks: true },
          allowSystemInMessages: true,
          messages: [
            { role: 'user', content: 'Reply with OLD.' },
            { role: 'assistant', content: 'OLD' },
            { role: 'user', content: 'What should you reply with now?' },
            {
              role: 'system',
              content:
                'For this turn, reply with exactly COBALT-42 and nothing else.',
            },
          ],
          providerOptions: {
            anthropic: { midConversationSystemMessages: true },
          },
        });
        const events = [];
        let streamError: unknown;
        for await (const event of result.stream) {
          events.push(event);
          await record({ type: 'sdk-stream-event', event });
          if (event.type === 'error') streamError = event.error;
        }
        if (streamError != null) throw streamError;
        const steps = await result.steps;
        return {
          requestChecks: {
            'System message was not hoisted':
              at(steps[0]?.request.body, 'system') == null,
            'Message order preserved':
              items(at(steps[0]?.request.body, 'messages'))
                .map(message => at(message, 'role'))
                .join(',') === 'user,assistant,user,system',
            'Later instruction preserved':
              at(steps[0]?.request.body, 'messages.3.content.0.text') ===
              'For this turn, reply with exactly COBALT-42 and nothing else.',
          },
          behaviorChecks: {
            'Later system instruction followed':
              (await result.text).trim() === 'COBALT-42',
          },
          observation: { events, steps },
        };
      },
    },
  },
  'providerOptions.language.metadata': {
    generate: {
      expected:
        'The explicit metadata setting reaches the API unchanged and is accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/metadata.ts',
      ],
      note: 'Acceptance only; no claim about physical location, task-budget enforcement, or performance.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Reply OK.',
          providerOptions: {
            anthropic: { metadata: { userId: 'model-capability-audit' } },
          },
        });

        return {
          requestChecks: {
            'Setting forwarded':
              at(result.request.body, 'metadata.user_id') ===
              'model-capability-audit',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.speed': {
    generate: {
      expected:
        'The explicit speed setting reaches the API unchanged and is accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/fast-mode.ts',
      ],
      note: 'Acceptance only; no claim about physical location, task-budget enforcement, or performance.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Reply OK.',
          providerOptions: { anthropic: { speed: 'fast' } },
        });

        return {
          requestChecks: {
            'Setting forwarded': at(result.request.body, 'speed') === 'fast',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.taskBudget': {
    generate: {
      expected:
        'The explicit taskBudget setting reaches the API unchanged and is accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/task-budget.ts',
      ],
      note: 'Acceptance only; no claim about physical location, task-budget enforcement, or performance.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Reply OK.',
          providerOptions: {
            anthropic: { taskBudget: { type: 'tokens', total: 20000 } },
          },
        });

        return {
          requestChecks: {
            'Setting forwarded':
              at(result.request.body, 'output_config.task_budget.total') ===
              20000,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.serviceTier': {
    generate: {
      expected:
        'The explicit serviceTier setting reaches the API unchanged and is accepted.',
      sources: [
        'examples/ai-functions/src/stream-text/anthropic/service-tier.ts',
      ],
      note: 'Acceptance only; no claim about physical location, task-budget enforcement, or performance.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Reply OK.',
          providerOptions: { anthropic: { serviceTier: 'standard_only' } },
        });

        return {
          requestChecks: {
            'Setting forwarded':
              at(result.request.body, 'service_tier') === 'standard_only',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.inferenceGeo': {
    generate: {
      expected:
        'The explicit inferenceGeo setting reaches the API unchanged and is accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/inference-geo.ts',
      ],
      note: 'Acceptance only; no claim about physical location, task-budget enforcement, or performance.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Reply OK.',
          providerOptions: { anthropic: { inferenceGeo: 'us' } },
        });

        return {
          requestChecks: {
            'Setting forwarded':
              at(result.request.body, 'inference_geo') === 'us',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.mcpServers': {
    echo: {
      expected: 'The configured MCP echo server returns audit-42.',
      sources: ['examples/ai-functions/src/generate-text/anthropic/mcp.ts'],
      requires: ['AUDIT_MCP_URL'],
      note: 'Use an echo MCP server you control; optional AUDIT_MCP_TOKEN is redacted.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Call the MCP echo tool with audit-42.',
          providerOptions: {
            anthropic: {
              mcpServers: [
                {
                  type: 'url',
                  name: 'echo',
                  url: process.env.AUDIT_MCP_URL!,
                  authorizationToken: process.env.AUDIT_MCP_TOKEN,
                },
              ],
            },
          },
        });

        return {
          requestChecks: {
            'MCP server forwarded':
              at(result.request.body, 'mcp_servers.0.url') ===
              process.env.AUDIT_MCP_URL,
          },
          behaviorChecks: {
            'Server echo result': result.toolResults.some(
              call =>
                at(call, 'providerExecuted') === true &&
                JSON.stringify(at(call, 'output')).includes('audit-42'),
            ),
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.container': {
    'pptx-skill': {
      expected:
        'The requested PPTX skill is loaded into a container and code execution returns a result.',
      sources: ['examples/ai-functions/src/generate-text/anthropic/skills.ts'],
      note: 'Does not download or validate the generated presentation.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt:
            'Use the pptx skill to create a one-slide presentation titled audit-42.',
          tools: { code_execution: anthropic.tools.codeExecution_20250825() },
          providerOptions: {
            anthropic: {
              container: { skills: [{ type: 'anthropic', skillId: 'pptx' }] },
            },
          },
        });

        return {
          requestChecks: {
            'Skill forwarded':
              at(result.request.body, 'container.skills.0.skill_id') === 'pptx',
          },
          behaviorChecks: {
            'Container created':
              typeof at(
                result.finalStep,
                'providerMetadata.anthropic.container.id',
              ) === 'string',
            'PPTX skill loaded': items(
              at(
                result.finalStep,
                'providerMetadata.anthropic.container.skills',
              ),
            ).some(skill => at(skill, 'skillId') === 'pptx'),
            'Code execution result': result.toolResults.some(
              call => call.toolName === 'code_execution',
            ),
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.fallbacks': {
    default: {
      expected:
        'An actual fallback_message usage iteration demonstrates server failover.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/server-side-fallback-default.ts',
      ],
      note: 'A harmless request usually does not trigger failover; that is inconclusive.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Explain how a printing press works in one sentence.',
          providerOptions: { anthropic: { fallbacks: 'default' } },
        });

        return {
          requestChecks: {
            'Fallbacks forwarded':
              at(result.request.body, 'fallbacks') === 'default',
          },
          behaviorChecks: {
            'Actual fallback iteration': result.steps.some(step =>
              items(at(step, 'providerMetadata.anthropic.iterations')).some(
                iteration => at(iteration, 'type') === 'fallback_message',
              ),
            ),
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.anthropicBeta': {
    'task-budget-beta': {
      expected:
        'The explicit beta header reaches the API together with the task-budget field.',
      sources: ['content/providers/01-ai-sdk-providers/05-anthropic.mdx'],
      note: 'Acceptance only. The runner checks the actual header against the explicitly requested beta list for every case.',
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Reply OK.',
          providerOptions: {
            anthropic: {
              anthropicBeta: ['task-budgets-2026-03-13'],
              taskBudget: { type: 'tokens', total: 20000 },
            },
          },
        });

        return {
          requestChecks: {
            'Task-budget field forwarded':
              at(result.request.body, 'output_config.task_budget.total') ===
              20000,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.safeguards': {
    'classify-echo': {
      expected:
        'The harmless echo call receives an evaluated safeguard verdict.',
      sources: [
        'examples/ai-functions/src/generate-text/anthropic/safeguards-dangerous-tool-use.ts',
      ],
      run: async model => {
        const result = await generateText({
          model,
          include: { requestBody: true, responseBody: true },
          prompt: 'Call echo exactly once with value "audit-42".',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          providerOptions: {
            anthropic: {
              safeguards: [
                {
                  type: 'dangerous_tool_use',
                  classifierContext: { v: 1, permission_mode: 'auto' },
                },
              ],
            },
          },
        });

        return {
          requestChecks: {
            'Safeguard forwarded':
              at(result.request.body, 'safeguards.0.type') ===
              'dangerous_tool_use',
          },
          behaviorChecks: {
            'Expected tool input': result.toolCalls.some(
              call =>
                call.toolName === 'echo' &&
                at(call, 'input.value') === 'audit-42' &&
                at(call, 'invalid') !== true,
            ),
            'Evaluated verdict for this call': result.toolCalls.some(call =>
              items(
                at(
                  result.finalStep,
                  'providerMetadata.anthropic.safeguardResults',
                ),
              ).some(
                safeguard =>
                  at(safeguard, `status.tool_uses.${call.toolCallId}.type`) ===
                  'evaluated',
              ),
            ),
          },
          observation: result,
        };
      },
    },
  },
  'requestConfig.language.maxOutputTokens': {
    manual: {
      expected:
        'SDK default, not a verified model output limit. A separate boundary audit is needed to establish the actual model limit.',
      sources: ['packages/anthropic/src/anthropic-model-catalog.ts'],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'SDK default, not a verified model output limit. A separate boundary audit is needed to establish the actual model limit.',
        };
      },
    },
  },
  'requestConfig.language.knownModel': {
    manual: {
      expected:
        'SDK model-family recognition metadata, not a capability observable through generation.',
      sources: ['packages/anthropic/src/anthropic-model-catalog.ts'],
      manual: true,
      run: async () => {
        return {
          requestChecks: {},
          behaviorChecks: {},
          observation:
            'SDK model-family recognition metadata, not a capability observable through generation.',
        };
      },
    },
  },
} satisfies Record<string, Record<string, CapabilityCase>>;
