import { openai } from '@ai-sdk/openai';
import { generateText, streamText, Output, tool } from 'ai';
import { readFile } from 'node:fs/promises';
import { z } from 'zod/v4';
import type { CapabilityCase } from '../capabilities';
import { at, items, parseJSONText } from '../observations';

// Language catalog fields. `responsesModel` is `openai.responses(modelId)` and
// `chatModel` is `openai.chat(modelId)`; each case names the API it exercises.
// Every case runs for every language model, whatever its catalog value.
export const languageCapabilityChecks = {
  'capabilities.language.inputs.image': {
    'responses-generate': {
      expected:
        'The example image reaches the Responses API as input_image and the model identifies the cat.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-image.ts',
        'examples/ai-functions/data/comic-cat.png',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  data: await readFile(
                    new URL('../../../../data/comic-cat.png', import.meta.url),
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
            'Image forwarded': items(
              at(result.request.body, 'input.0.content'),
            ).some(part => at(part, 'type') === 'input_image'),
          },
          behaviorChecks: {
            'Correct image answer': /^\s*cat[.!]?\s*$/i.test(result.text),
          },
          observation: result,
        };
      },
    },
    'responses-stream': {
      expected: 'The streamed Responses image request identifies the cat.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-image.ts',
        'examples/ai-functions/data/comic-cat.png',
      ],
      run: async ({ responsesModel }) => {
        const result = streamText({
          model: responsesModel,
          include: { requestBody: true },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  data: await readFile(
                    new URL('../../../../data/comic-cat.png', import.meta.url),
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
          if (event.type === 'error') streamError = event.error;
        }
        if (streamError != null) throw streamError;
        const steps = await result.steps;
        return {
          requestChecks: {
            'Image forwarded': items(
              at(steps[0]?.request.body, 'input.0.content'),
            ).some(part => at(part, 'type') === 'input_image'),
          },
          behaviorChecks: {
            'Correct image answer': /^\s*cat[.!]?\s*$/i.test(await result.text),
          },
          observation: { events, steps },
        };
      },
    },
    'chat-generate': {
      expected:
        'The example image reaches Chat Completions as image_url and the model identifies the cat.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/image.ts',
        'packages/openai/src/chat/openai-chat-language-model.ts',
        'examples/ai-functions/data/comic-cat.png',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  data: await readFile(
                    new URL('../../../../data/comic-cat.png', import.meta.url),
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
            'Image forwarded': items(
              at(result.request.body, 'messages.0.content'),
            ).some(part => at(part, 'type') === 'image_url'),
          },
          behaviorChecks: {
            'Correct image answer': /^\s*cat[.!]?\s*$/i.test(result.text),
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.inputs.audio': {
    'responses-generate': {
      expected:
        'The MP3 fixture reaches the Responses API as input_audio and the transcript mentions Galileo.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/audio.ts',
        'packages/openai/src/responses/convert-to-openai-responses-input.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  data: await readFile(
                    new URL('../../../../data/galileo.mp3', import.meta.url),
                  ),
                  mediaType: 'audio/mpeg',
                },
                { type: 'text', text: 'Transcribe this audio faithfully.' },
              ],
            },
          ],
        });

        return {
          requestChecks: {
            'Audio forwarded': items(
              at(result.request.body, 'input.0.content'),
            ).some(part => at(part, 'type') === 'input_audio'),
          },
          behaviorChecks: {
            'Known transcript phrase': /galileo/i.test(result.text),
          },
          observation: result,
        };
      },
    },
    'chat-generate': {
      expected:
        'The MP3 fixture reaches Chat Completions as input_audio and the transcript mentions Galileo.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/audio.ts',
        'packages/openai/src/chat/convert-to-openai-chat-messages.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  data: await readFile(
                    new URL('../../../../data/galileo.mp3', import.meta.url),
                  ),
                  mediaType: 'audio/mpeg',
                },
                { type: 'text', text: 'Transcribe this audio faithfully.' },
              ],
            },
          ],
        });

        return {
          requestChecks: {
            'Audio forwarded': items(
              at(result.request.body, 'messages.0.content'),
            ).some(part => at(part, 'type') === 'input_audio'),
          },
          behaviorChecks: {
            'Known transcript phrase': /galileo/i.test(result.text),
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.objectGeneration': {
    'responses-generate': {
      expected:
        'Native text.format json_schema reaches the Responses API; a schema-valid object with answer 42 returns.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-output-object.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Return the number 42 in the answer property.',
          output: Output.object({ schema: z.object({ answer: z.number() }) }),
        });

        return {
          requestChecks: {
            'Native JSON schema format':
              at(result.request.body, 'text.format.type') === 'json_schema',
          },
          behaviorChecks: {
            'Known structured answer': result.output.answer === 42,
          },
          observation: result,
        };
      },
    },
    'responses-stream': {
      expected:
        'The streamed native json_schema request returns a schema-valid object with answer 42.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-output-object.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = streamText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Return the number 42 in the answer property.',
          output: Output.object({ schema: z.object({ answer: z.number() }) }),
        });
        const events = [];
        let streamError: unknown;
        for await (const event of result.stream) {
          events.push(event);
          if (event.type === 'error') streamError = event.error;
        }
        if (streamError != null) throw streamError;
        const steps = await result.steps;
        const output = await result.output;
        return {
          requestChecks: {
            'Native JSON schema format':
              at(steps[0]?.request.body, 'text.format.type') === 'json_schema',
          },
          behaviorChecks: {
            'Known structured answer': output.answer === 42,
          },
          observation: { events, steps },
        };
      },
    },
    'chat-generate': {
      expected:
        'Native response_format json_schema reaches Chat Completions; a schema-valid object with answer 42 returns.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/output-object.ts',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Return the number 42 in the answer property.',
          output: Output.object({ schema: z.object({ answer: z.number() }) }),
        });

        return {
          requestChecks: {
            'Native JSON schema format':
              at(result.request.body, 'response_format.type') === 'json_schema',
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
    'responses-function-tool': {
      expected:
        'A function tool reaches the Responses API and a valid echo call returns.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-tool-call.ts',
        'packages/openai/src/responses/openai-responses-prepare-tools.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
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
            'Function tool forwarded': items(
              at(result.request.body, 'tools'),
            ).some(
              t => at(t, 'type') === 'function' && at(t, 'name') === 'echo',
            ),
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
    'chat-function-tool': {
      expected:
        'A function tool reaches Chat Completions and a valid echo call returns.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/tool-call.ts',
        'packages/openai/src/chat/openai-chat-prepare-tools.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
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
            'Function tool forwarded': items(
              at(result.request.body, 'tools'),
            ).some(t => at(t, 'function.name') === 'echo'),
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
  'capabilities.language.tools.streaming': {
    'responses-stream': {
      expected:
        'Responses tool input streams as start/delta/end events and a complete echo call returns.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-tool-call.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = streamText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Call echo with a value listing the numbers 1 through 200 separated by commas.',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
        });
        const events = [];
        let streamError: unknown;
        for await (const event of result.stream) {
          events.push(event);
          if (event.type === 'error') streamError = event.error;
        }
        if (streamError != null) throw streamError;
        const steps = await result.steps;
        return {
          requestChecks: {
            'Function tool forwarded': items(
              at(steps[0]?.request.body, 'tools'),
            ).some(t => at(t, 'name') === 'echo'),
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
    'chat-stream': {
      expected:
        'Chat Completions tool input streams as start/delta/end events and a complete echo call returns.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/tool-call.ts',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = streamText({
          model: chatModel,
          include: { requestBody: true },
          prompt:
            'Call echo with a value listing the numbers 1 through 200 separated by commas.',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
        });
        const events = [];
        let streamError: unknown;
        for await (const event of result.stream) {
          events.push(event);
          if (event.type === 'error') streamError = event.error;
        }
        if (streamError != null) throw streamError;
        const steps = await result.steps;
        return {
          requestChecks: {
            'Function tool forwarded': items(
              at(steps[0]?.request.body, 'tools'),
            ).some(t => at(t, 'function.name') === 'echo'),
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
  'capabilities.language.tools.async': {
    'responses-generate': {
      expected:
        'The async flag reaches the function definition and the returned call is marked async.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-async-tool-calling.ts',
        'packages/openai/src/responses/openai-responses-prepare-tools.ts',
        'packages/openai/src/responses/openai-responses-provider-metadata.ts',
      ],
      note: 'The async marker is response evidence; overlap with later output is not measured.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Call echo exactly once with value "audit-42".',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
              providerOptions: { openai: { async: true } },
            }),
          },
        });

        return {
          requestChecks: {
            'Async flag forwarded': items(
              at(result.request.body, 'tools'),
            ).some(t => at(t, 'name') === 'echo' && at(t, 'async') === true),
          },
          behaviorChecks: {
            'Expected tool input': result.toolCalls.some(
              call =>
                call.toolName === 'echo' &&
                at(call, 'input.value') === 'audit-42' &&
                at(call, 'invalid') !== true,
            ),
            'Call marked async': result.toolCalls.some(
              call => at(call, 'providerMetadata.openai.async') === true,
            ),
          },
          observation: result,
        };
      },
    },
    'responses-stream': {
      expected: 'The streamed async function call is marked async.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-async-tool-calling.ts',
        'packages/openai/src/responses/openai-responses-prepare-tools.ts',
      ],
      note: 'The async marker is response evidence; overlap with later output is not measured.',
      run: async ({ responsesModel }) => {
        const result = streamText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Call echo exactly once with value "audit-42".',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
              providerOptions: { openai: { async: true } },
            }),
          },
        });
        const events = [];
        let streamError: unknown;
        for await (const event of result.stream) {
          events.push(event);
          if (event.type === 'error') streamError = event.error;
        }
        if (streamError != null) throw streamError;
        const steps = await result.steps;
        return {
          requestChecks: {
            'Async flag forwarded': items(
              at(steps[0]?.request.body, 'tools'),
            ).some(t => at(t, 'name') === 'echo' && at(t, 'async') === true),
          },
          behaviorChecks: {
            'Call marked async': steps.some(step =>
              step.toolCalls.some(
                call =>
                  call.toolName === 'echo' &&
                  at(call, 'providerMetadata.openai.async') === true,
              ),
            ),
          },
          observation: { events, steps },
        };
      },
    },
  },
  'capabilities.language.reasoning.support': {
    'responses-summary': {
      expected:
        'A reasoning summary is requested and reasoning text or reasoning tokens return.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/reasoning.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningSummary: 'auto' } },
        });

        return {
          requestChecks: {
            'Reasoning summary forwarded':
              at(result.request.body, 'reasoning.summary') === 'auto',
          },
          behaviorChecks: {
            'Reasoning evidence':
              (result.reasoningText ?? '').length > 0 ||
              (result.usage.outputTokenDetails.reasoningTokens ?? 0) > 0,
          },
          observation: result,
        };
      },
    },
    'responses-stream': {
      expected: 'Streamed reasoning summary deltas or reasoning tokens return.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-reasoning-summary.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = streamText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningSummary: 'auto' } },
        });
        const events = [];
        let streamError: unknown;
        for await (const event of result.stream) {
          events.push(event);
          if (event.type === 'error') streamError = event.error;
        }
        if (streamError != null) throw streamError;
        const steps = await result.steps;
        const usage = await result.usage;
        return {
          requestChecks: {
            'Reasoning summary forwarded':
              at(steps[0]?.request.body, 'reasoning.summary') === 'auto',
          },
          behaviorChecks: {
            'Reasoning evidence':
              events.some(e => e.type === 'reasoning-delta') ||
              (usage.outputTokenDetails.reasoningTokens ?? 0) > 0,
          },
          observation: { events, steps },
        };
      },
    },
    'chat-default': {
      expected: 'A plain Chat Completions request reports reasoning tokens.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/reasoning.ts',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
        });

        return {
          requestChecks: {},
          behaviorChecks: {
            'Reasoning tokens reported':
              (result.usage.outputTokenDetails.reasoningTokens ?? 0) > 0,
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.reasoning.efforts': {
    none: {
      expected:
        'The Responses API accepts the explicitly forwarded none reasoning effort.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/reasoning.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
        'packages/openai/src/resolve-openai-reasoning-effort.ts',
      ],
      note: 'Acceptance only; output quality does not prove how the server applies effort. Every effort runs for every model.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningEffort: 'none' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'reasoning.effort') === 'none',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    minimal: {
      expected:
        'The Responses API accepts the explicitly forwarded minimal reasoning effort.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/reasoning.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
        'packages/openai/src/resolve-openai-reasoning-effort.ts',
      ],
      note: 'Acceptance only; output quality does not prove how the server applies effort. Every effort runs for every model.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningEffort: 'minimal' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'reasoning.effort') === 'minimal',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    low: {
      expected:
        'The Responses API accepts the explicitly forwarded low reasoning effort.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/reasoning.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
        'packages/openai/src/resolve-openai-reasoning-effort.ts',
      ],
      note: 'Acceptance only; output quality does not prove how the server applies effort. Every effort runs for every model.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningEffort: 'low' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'reasoning.effort') === 'low',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    medium: {
      expected:
        'The Responses API accepts the explicitly forwarded medium reasoning effort.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/reasoning.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
        'packages/openai/src/resolve-openai-reasoning-effort.ts',
      ],
      note: 'Acceptance only; output quality does not prove how the server applies effort. Every effort runs for every model.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningEffort: 'medium' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'reasoning.effort') === 'medium',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    high: {
      expected:
        'The Responses API accepts the explicitly forwarded high reasoning effort.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/reasoning.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
        'packages/openai/src/resolve-openai-reasoning-effort.ts',
      ],
      note: 'Acceptance only; output quality does not prove how the server applies effort. Every effort runs for every model.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningEffort: 'high' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'reasoning.effort') === 'high',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    xhigh: {
      expected:
        'The Responses API accepts the explicitly forwarded xhigh reasoning effort.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/reasoning-max.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
        'packages/openai/src/resolve-openai-reasoning-effort.ts',
      ],
      note: 'Acceptance only; output quality does not prove how the server applies effort. Every effort runs for every model.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningEffort: 'xhigh' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'reasoning.effort') === 'xhigh',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    max: {
      expected:
        'The Responses API accepts the explicitly forwarded max reasoning effort.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/reasoning-max.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
        'packages/openai/src/resolve-openai-reasoning-effort.ts',
      ],
      note: 'Acceptance only; output quality does not prove how the server applies effort. Every effort runs for every model.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningEffort: 'max' } },
        });

        return {
          requestChecks: {
            'Exact effort':
              at(result.request.body, 'reasoning.effort') === 'max',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.reasoning.sampling': {
    'temperature-effort-none': {
      expected:
        'Temperature reaches the API together with reasoning effort none and is accepted.',
      sources: [
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          temperature: 0.2,
          providerOptions: { openai: { reasoningEffort: 'none' } },
        });

        return {
          requestChecks: {
            'Effort none':
              at(result.request.body, 'reasoning.effort') === 'none',
            'Temperature forwarded':
              at(result.request.body, 'temperature') === 0.2,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'top-p-effort-none': {
      expected:
        'topP reaches the API together with reasoning effort none and is accepted.',
      sources: [
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          topP: 0.5,
          providerOptions: { openai: { reasoningEffort: 'none' } },
        });

        return {
          requestChecks: {
            'Effort none':
              at(result.request.body, 'reasoning.effort') === 'none',
            'topP forwarded': at(result.request.body, 'top_p') === 0.5,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'logprobs-effort-none': {
      expected:
        'Logprobs are requested with reasoning effort none and token logprobs return.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/logprobs.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { reasoningEffort: 'none', logprobs: 2 } },
        });

        return {
          requestChecks: {
            'Effort none':
              at(result.request.body, 'reasoning.effort') === 'none',
            'Top logprobs forwarded':
              at(result.request.body, 'top_logprobs') === 2,
          },
          behaviorChecks: {
            'Logprobs returned':
              items(at(result.providerMetadata, 'openai.logprobs')).length > 0,
          },
          observation: result,
        };
      },
    },
    'temperature-effort-low': {
      expected:
        'Temperature together with reasoning effort low is sent unchanged; the provider decides.',
      sources: [
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      note: 'Distinguishes sampling with reasoning enabled from sampling at effort none.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          temperature: 0.2,
          providerOptions: { openai: { reasoningEffort: 'low' } },
        });

        return {
          requestChecks: {
            'Effort low': at(result.request.body, 'reasoning.effort') === 'low',
            'Temperature forwarded':
              at(result.request.body, 'temperature') === 0.2,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.sampling.temperature': {
    'responses-default': {
      expected:
        'temperature reaches the Responses API unchanged and is accepted.',
      sources: [
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          temperature: 0.2,
        });

        return {
          requestChecks: {
            'temperature forwarded':
              at(result.request.body, 'temperature') === 0.2,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'responses-effort-none': {
      expected:
        'temperature reaches the Responses API with reasoning effort none and is accepted.',
      sources: [
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          temperature: 0.2,
          providerOptions: { openai: { reasoningEffort: 'none' } },
        });

        return {
          requestChecks: {
            'Effort none':
              at(result.request.body, 'reasoning.effort') === 'none',
            'temperature forwarded':
              at(result.request.body, 'temperature') === 0.2,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'chat-default': {
      expected:
        'temperature reaches Chat Completions unchanged and is accepted.',
      sources: [
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          temperature: 0.2,
        });

        return {
          requestChecks: {
            'temperature forwarded':
              at(result.request.body, 'temperature') === 0.2,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'chat-effort-none': {
      expected:
        'temperature reaches Chat Completions with reasoning effort none and is accepted.',
      sources: [
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          temperature: 0.2,
          providerOptions: { openai: { reasoningEffort: 'none' } },
        });

        return {
          requestChecks: {
            'Effort none':
              at(result.request.body, 'reasoning_effort') === 'none',
            'temperature forwarded':
              at(result.request.body, 'temperature') === 0.2,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.sampling.topP': {
    'responses-default': {
      expected: 'topP reaches the Responses API unchanged and is accepted.',
      sources: [
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          topP: 0.5,
        });

        return {
          requestChecks: {
            'topP forwarded': at(result.request.body, 'top_p') === 0.5,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'responses-effort-none': {
      expected:
        'topP reaches the Responses API with reasoning effort none and is accepted.',
      sources: [
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          topP: 0.5,
          providerOptions: { openai: { reasoningEffort: 'none' } },
        });

        return {
          requestChecks: {
            'Effort none':
              at(result.request.body, 'reasoning.effort') === 'none',
            'topP forwarded': at(result.request.body, 'top_p') === 0.5,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'chat-default': {
      expected: 'topP reaches Chat Completions unchanged and is accepted.',
      sources: [
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          topP: 0.5,
        });

        return {
          requestChecks: {
            'topP forwarded': at(result.request.body, 'top_p') === 0.5,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'chat-effort-none': {
      expected:
        'topP reaches Chat Completions with reasoning effort none and is accepted.',
      sources: [
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          topP: 0.5,
          providerOptions: { openai: { reasoningEffort: 'none' } },
        });

        return {
          requestChecks: {
            'Effort none':
              at(result.request.body, 'reasoning_effort') === 'none',
            'topP forwarded': at(result.request.body, 'top_p') === 0.5,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.sampling.logprobs': {
    'responses-default': {
      expected: 'Responses logprobs are requested and token logprobs return.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/logprobs.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { logprobs: 2 } },
        });

        return {
          requestChecks: {
            'Top logprobs forwarded':
              at(result.request.body, 'top_logprobs') === 2,
            'Logprobs included': items(
              at(result.request.body, 'include'),
            ).includes('message.output_text.logprobs'),
          },
          behaviorChecks: {
            'Logprobs returned':
              items(at(result.providerMetadata, 'openai.logprobs')).length > 0,
          },
          observation: result,
        };
      },
    },
    'responses-effort-none': {
      expected:
        'Responses logprobs with reasoning effort none return token logprobs.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/logprobs.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { logprobs: 2, reasoningEffort: 'none' } },
        });

        return {
          requestChecks: {
            'Effort none':
              at(result.request.body, 'reasoning.effort') === 'none',
            'Top logprobs forwarded':
              at(result.request.body, 'top_logprobs') === 2,
          },
          behaviorChecks: {
            'Logprobs returned':
              items(at(result.providerMetadata, 'openai.logprobs')).length > 0,
          },
          observation: result,
        };
      },
    },
    'chat-default': {
      expected:
        'Chat Completions logprobs are requested and token logprobs return.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/logprobs.ts',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { logprobs: 2 } },
        });

        return {
          requestChecks: {
            'Logprobs forwarded':
              at(result.request.body, 'logprobs') === true &&
              at(result.request.body, 'top_logprobs') === 2,
          },
          behaviorChecks: {
            'Logprobs returned':
              items(at(result.providerMetadata, 'openai.logprobs')).length > 0,
          },
          observation: result,
        };
      },
    },
    'chat-effort-none': {
      expected:
        'Chat Completions logprobs with reasoning effort none return token logprobs.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/logprobs.ts',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { logprobs: 2, reasoningEffort: 'none' } },
        });

        return {
          requestChecks: {
            'Effort none':
              at(result.request.body, 'reasoning_effort') === 'none',
            'Logprobs forwarded':
              at(result.request.body, 'logprobs') === true &&
              at(result.request.body, 'top_logprobs') === 2,
          },
          behaviorChecks: {
            'Logprobs returned':
              items(at(result.providerMetadata, 'openai.logprobs')).length > 0,
          },
          observation: result,
        };
      },
    },
  },
  'capabilities.language.serviceTiers.flex': {
    'responses-generate': {
      expected:
        'service_tier flex reaches the Responses API and the response reports the flex tier.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/flex-processing.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      note: 'Flex requests can be slow or return 429 when capacity is unavailable.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { serviceTier: 'flex' } },
        });

        return {
          requestChecks: {
            'Service tier forwarded':
              at(result.request.body, 'service_tier') === 'flex',
          },
          behaviorChecks: {
            'Response tier':
              at(result.providerMetadata, 'openai.serviceTier') === 'flex',
          },
          observation: result,
        };
      },
    },
    'chat-generate': {
      expected: 'service_tier flex reaches Chat Completions and is accepted.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/flex-processing.ts',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      note: 'The SDK Chat Completions result does not expose the applied service tier, so this is acceptance only.',
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { serviceTier: 'flex' } },
        });

        return {
          requestChecks: {
            'Service tier forwarded':
              at(result.request.body, 'service_tier') === 'flex',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.serviceTiers.priority': {
    'responses-generate': {
      expected:
        'service_tier priority reaches the Responses API and the response reports the priority tier.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-service-tier.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      note: 'Priority processing can require account access; access errors are blocked, not unsupported.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { serviceTier: 'priority' } },
        });

        return {
          requestChecks: {
            'Service tier forwarded':
              at(result.request.body, 'service_tier') === 'priority',
          },
          behaviorChecks: {
            'Response tier':
              at(result.providerMetadata, 'openai.serviceTier') === 'priority',
          },
          observation: result,
        };
      },
    },
    'chat-generate': {
      expected:
        'service_tier priority reaches Chat Completions and is accepted.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-service-tier.ts',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      note: 'The SDK Chat Completions result does not expose the applied service tier, so this is acceptance only.',
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { serviceTier: 'priority' } },
        });

        return {
          requestChecks: {
            'Service tier forwarded':
              at(result.request.body, 'service_tier') === 'priority',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.configurationUpdates': {
    'request-level-update': {
      expected:
        'A configuration_update item with effort low is the first input item and is accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-reasoning-effort-update.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { reasoningEffortUpdate: 'low' } },
        });

        return {
          requestChecks: {
            'Configuration update first':
              at(result.request.body, 'input.0.type') ===
                'configuration_update' &&
              at(result.request.body, 'input.0.reasoning.effort') === 'low',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'message-level-update': {
      expected:
        'An empty system message with reasoningEffortUpdate becomes a positioned configuration_update item.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-positioned-reasoning-effort.ts',
        'packages/openai/src/responses/convert-to-openai-responses-input.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          allowSystemInMessages: true,
          messages: [
            { role: 'user', content: 'Reply with the word OK.' },
            { role: 'assistant', content: 'OK' },
            {
              role: 'system',
              content: '',
              providerOptions: { openai: { reasoningEffortUpdate: 'low' } },
            },
            { role: 'user', content: 'Reply with the word OK again.' },
          ],
        });

        return {
          requestChecks: {
            'Positioned configuration update': items(
              at(result.request.body, 'input'),
            ).some(
              item =>
                at(item, 'type') === 'configuration_update' &&
                at(item, 'reasoning.effort') === 'low',
            ),
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.promptCache.retention': {
    'responses-24h': {
      expected:
        'prompt_cache_retention 24h reaches the Responses API and is accepted.',
      sources: [
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { promptCacheRetention: '24h' } },
        });

        return {
          requestChecks: {
            'Retention forwarded':
              at(result.request.body, 'prompt_cache_retention') === '24h',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'chat-24h': {
      expected:
        'prompt_cache_retention 24h reaches Chat Completions and is accepted.',
      sources: [
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { promptCacheRetention: '24h' } },
        });

        return {
          requestChecks: {
            'Retention forwarded':
              at(result.request.body, 'prompt_cache_retention') === '24h',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.promptCache.options': {
    'responses-ttl-30m': {
      expected:
        'prompt_cache_options.ttl reaches the Responses API and is accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-prompt-cache-explicit.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { promptCacheOptions: { ttl: '30m' } } },
        });

        return {
          requestChecks: {
            'Cache options forwarded':
              at(result.request.body, 'prompt_cache_options.ttl') === '30m',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'chat-ttl-30m': {
      expected:
        'prompt_cache_options.ttl reaches Chat Completions and is accepted.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/chat-prompt-cache-explicit.ts',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { promptCacheOptions: { ttl: '30m' } } },
        });

        return {
          requestChecks: {
            'Cache options forwarded':
              at(result.request.body, 'prompt_cache_options.ttl') === '30m',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.endpoints.chat.temperatureWithoutReasoning': {
    'chat-temperature': {
      expected:
        'Temperature without a reasoning setting reaches Chat Completions and is accepted.',
      sources: [
        'packages/openai/src/chat/openai-chat-language-model.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          temperature: 0.2,
        });

        return {
          requestChecks: {
            'Temperature forwarded':
              at(result.request.body, 'temperature') === 0.2,
            'No reasoning effort sent':
              at(result.request.body, 'reasoning_effort') === undefined,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'chat-temperature-effort-none': {
      expected:
        'Temperature with reasoning effort none reaches Chat Completions and is accepted.',
      sources: [
        'packages/openai/src/chat/openai-chat-language-model.ts',
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          temperature: 0.2,
          providerOptions: { openai: { reasoningEffort: 'none' } },
        });

        return {
          requestChecks: {
            'Temperature forwarded':
              at(result.request.body, 'temperature') === 0.2,
            'Effort none':
              at(result.request.body, 'reasoning_effort') === 'none',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'capabilities.language.endpoints.chat.functionToolsWithReasoning': {
    'chat-tool-effort-low': {
      expected:
        'A function tool with reasoning effort low reaches Chat Completions and a valid echo call returns.',
      sources: [
        'packages/openai/src/chat/openai-chat-language-model.ts',
        'examples/ai-functions/src/generate-text/openai/reasoning-tools.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Call echo exactly once with value "audit-42".',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          providerOptions: { openai: { reasoningEffort: 'low' } },
        });

        return {
          requestChecks: {
            'Effort low': at(result.request.body, 'reasoning_effort') === 'low',
            'Function tool forwarded': items(
              at(result.request.body, 'tools'),
            ).some(t => at(t, 'function.name') === 'echo'),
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
    'chat-tool-default-effort': {
      expected:
        'A function tool without a reasoning setting is sent without an injected reasoning effort and a valid echo call returns.',
      sources: ['packages/openai/src/chat/openai-chat-language-model.ts'],
      note: 'The SDK sends reasoning_effort none for models whose catalog entry is false; that is reported as sdk-interference.',
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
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
            'No injected reasoning effort':
              at(result.request.body, 'reasoning_effort') === undefined,
            'Function tool forwarded': items(
              at(result.request.body, 'tools'),
            ).some(t => at(t, 'function.name') === 'echo'),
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
  'capabilities.language.endpoints.responses.logprobsRequireNonReasoning': {
    'logprobs-effort-low': {
      expected:
        'Responses logprobs together with reasoning effort low are sent unchanged and token logprobs return.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model.ts',
        'examples/ai-functions/src/generate-text/openai/logprobs.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { logprobs: 2, reasoningEffort: 'low' } },
        });

        return {
          requestChecks: {
            'Effort low': at(result.request.body, 'reasoning.effort') === 'low',
            'Top logprobs forwarded':
              at(result.request.body, 'top_logprobs') === 2,
          },
          behaviorChecks: {
            'Logprobs returned':
              items(at(result.providerMetadata, 'openai.logprobs')).length > 0,
          },
          observation: result,
        };
      },
    },
    'logprobs-effort-none': {
      expected:
        'Responses logprobs together with reasoning effort none return token logprobs.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model.ts',
        'examples/ai-functions/src/generate-text/openai/logprobs.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { logprobs: 2, reasoningEffort: 'none' } },
        });

        return {
          requestChecks: {
            'Effort none':
              at(result.request.body, 'reasoning.effort') === 'none',
            'Top logprobs forwarded':
              at(result.request.body, 'top_logprobs') === 2,
          },
          behaviorChecks: {
            'Logprobs returned':
              items(at(result.providerMetadata, 'openai.logprobs')).length > 0,
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.conversation': {
    'existing-conversation': {
      expected:
        'The supplied Conversation ID reaches the Responses API and the request is accepted.',
      sources: [
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      requires: ['AUDIT_OPENAI_CONVERSATION_ID'],
      note: 'Creating a Conversation is an OpenAI API call outside the AI SDK, so the ID is a prerequisite.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: {
            openai: { conversation: process.env.AUDIT_OPENAI_CONVERSATION_ID! },
          },
        });

        return {
          requestChecks: {
            'Conversation forwarded':
              at(result.request.body, 'conversation') ===
              process.env.AUDIT_OPENAI_CONVERSATION_ID,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.include': {
    'reasoning-encrypted-content': {
      expected:
        'include reasoning.encrypted_content is forwarded and reasoning parts carry encrypted content.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/reasoning-encrypted-content.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: {
            openai: { include: ['reasoning.encrypted_content'] },
          },
        });

        return {
          requestChecks: {
            'Include forwarded': items(
              at(result.request.body, 'include'),
            ).includes('reasoning.encrypted_content'),
          },
          behaviorChecks: {
            'Encrypted reasoning returned': result.reasoning.some(
              part =>
                typeof at(
                  part,
                  'providerMetadata.openai.reasoningEncryptedContent',
                ) === 'string',
            ),
          },
          observation: result,
        };
      },
    },
    'output-text-logprobs': {
      expected:
        'include message.output_text.logprobs is forwarded unchanged and accepted.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      note: 'The SDK reports logprobs metadata only when the logprobs option is set, so this is acceptance only.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: {
            openai: { include: ['message.output_text.logprobs'] },
          },
        });

        return {
          requestChecks: {
            'Include forwarded': items(
              at(result.request.body, 'include'),
            ).includes('message.output_text.logprobs'),
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.includeWebSearchSources': {
    enabled: {
      expected:
        'The action-sources include value is sent and the web search result carries the searched URLs.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/web-search-tool.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
        'packages/openai/src/tool/web-search.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Use web search to find the official OpenAI API documentation home page. Cite it.',
          tools: { web_search: openai.tools.webSearch() },
          providerOptions: { openai: { includeWebSearchSources: true } },
        });

        return {
          requestChecks: {
            'Sources include forwarded': items(
              at(result.request.body, 'include'),
            ).includes('web_search_call.action.sources'),
          },
          behaviorChecks: {
            'Search called': result.toolCalls.some(
              call => call.toolName === 'web_search',
            ),
            // Citations alone also fill result.sources, so check the search
            // result itself: its sources come only from action.sources.
            'Action sources returned': result.toolResults.some(
              toolResult =>
                toolResult.toolName === 'web_search' &&
                items(at(toolResult, 'output.sources')).length > 0,
            ),
          },
          observation: result,
        };
      },
    },
    disabled: {
      expected:
        'Web search runs without the action-sources include value and its result carries no searched URLs.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/web-search-tool.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
        'packages/openai/src/tool/web-search.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Use web search to find the official OpenAI API documentation home page. Cite it.',
          tools: { web_search: openai.tools.webSearch() },
          providerOptions: { openai: { includeWebSearchSources: false } },
        });

        return {
          requestChecks: {
            'Sources include omitted': !items(
              at(result.request.body, 'include'),
            ).includes('web_search_call.action.sources'),
          },
          behaviorChecks: {
            'Search called': result.toolCalls.some(
              call => call.toolName === 'web_search',
            ),
            'No action sources returned': !result.toolResults.some(
              toolResult =>
                toolResult.toolName === 'web_search' &&
                at(toolResult, 'output.sources') != null,
            ),
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.instructions': {
    pineapple: {
      expected: 'Request-level instructions are forwarded and followed.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Name any fruit.',
          providerOptions: {
            openai: {
              instructions: 'Always reply with the single word PINEAPPLE.',
            },
          },
        });

        return {
          requestChecks: {
            'Instructions forwarded':
              at(result.request.body, 'instructions') ===
              'Always reply with the single word PINEAPPLE.',
          },
          behaviorChecks: {
            'Instructions followed': /pineapple/i.test(result.text),
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.logprobs': {
    'responses-true': {
      expected:
        'logprobs true requests the maximum top logprobs and token logprobs return.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/logprobs.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { logprobs: true } },
        });

        return {
          requestChecks: {
            'Top logprobs forwarded':
              at(result.request.body, 'top_logprobs') === 20,
          },
          behaviorChecks: {
            'Logprobs returned':
              items(at(result.providerMetadata, 'openai.logprobs')).length > 0,
          },
          observation: result,
        };
      },
    },
    'responses-top-2': {
      expected:
        'logprobs 2 requests two top logprobs and token logprobs return.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/logprobs.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { logprobs: 2 } },
        });

        return {
          requestChecks: {
            'Top logprobs forwarded':
              at(result.request.body, 'top_logprobs') === 2,
          },
          behaviorChecks: {
            'Logprobs returned':
              items(at(result.providerMetadata, 'openai.logprobs')).length > 0,
          },
          observation: result,
        };
      },
    },
    'chat-true': {
      expected:
        'Chat Completions logprobs true is forwarded and token logprobs return.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/logprobs.ts',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { logprobs: true } },
        });

        return {
          requestChecks: {
            'Logprobs forwarded': at(result.request.body, 'logprobs') === true,
          },
          behaviorChecks: {
            'Logprobs returned':
              items(at(result.providerMetadata, 'openai.logprobs')).length > 0,
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.maxToolCalls': {
    'one-web-search': {
      expected:
        'max_tool_calls 1 is forwarded and at most one built-in web search call runs.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
        'examples/ai-functions/src/generate-text/openai/web-search-tool.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Search the web separately for the OpenAI API docs and for the AI SDK docs, then cite both.',
          tools: { web_search: openai.tools.webSearch() },
          providerOptions: { openai: { maxToolCalls: 1 } },
        });

        return {
          requestChecks: {
            'Max tool calls forwarded':
              at(result.request.body, 'max_tool_calls') === 1,
          },
          behaviorChecks: {
            'At most one search call':
              result.toolCalls.filter(call => call.toolName === 'web_search')
                .length <= 1,
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.metadata': {
    'audit-tag': {
      expected: 'Request metadata is forwarded and accepted.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: {
            openai: { metadata: { audit: 'openai-capabilities' } },
          },
        });

        return {
          requestChecks: {
            'Metadata forwarded':
              at(result.request.body, 'metadata.audit') ===
              'openai-capabilities',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.parallelToolCalls': {
    'responses-disabled': {
      expected:
        'parallel_tool_calls false is forwarded and the first response contains at most one call.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
        'examples/ai-functions/src/generate-text/openai/tool-call.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Call echo twice in parallel: once with value "audit-1" and once with value "audit-2".',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          providerOptions: { openai: { parallelToolCalls: false } },
        });

        return {
          requestChecks: {
            'Parallel calls disabled':
              at(result.request.body, 'parallel_tool_calls') === false,
          },
          behaviorChecks: {
            'At most one call': result.toolCalls.length <= 1,
          },
          observation: result,
        };
      },
    },
    'responses-enabled': {
      expected:
        'parallel_tool_calls true is forwarded and the first response contains two echo calls.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
        'examples/ai-functions/src/generate-text/openai/tool-call.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Call echo twice in parallel: once with value "audit-1" and once with value "audit-2".',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          providerOptions: { openai: { parallelToolCalls: true } },
        });

        return {
          requestChecks: {
            'Parallel calls enabled':
              at(result.request.body, 'parallel_tool_calls') === true,
          },
          behaviorChecks: {
            'Two calls in one response': result.toolCalls.length >= 2,
          },
          observation: result,
        };
      },
    },
    'chat-disabled': {
      expected:
        'Chat Completions parallel_tool_calls false is forwarded and at most one call returns.',
      sources: [
        'packages/openai/src/chat/openai-chat-language-model-options.ts',
        'examples/ai-functions/src/generate-text/openai/tool-call.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt:
            'Call echo twice in parallel: once with value "audit-1" and once with value "audit-2".',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          providerOptions: { openai: { parallelToolCalls: false } },
        });

        return {
          requestChecks: {
            'Parallel calls disabled':
              at(result.request.body, 'parallel_tool_calls') === false,
          },
          behaviorChecks: {
            'At most one call': result.toolCalls.length <= 1,
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.previousResponseId': {
    'recall-code-word': {
      expected:
        'The second request continues from the first response ID and recalls its code word.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-previous-response-id.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const first = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Remember the code word KIWI-42. Reply with OK.',
        });
        const previousResponseId = String(
          at(first.providerMetadata, 'openai.responseId'),
        );
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'What was the code word? Reply with the code word only.',
          providerOptions: { openai: { previousResponseId } },
        });

        return {
          requestChecks: {
            'Previous response ID forwarded':
              at(result.request.body, 'previous_response_id') ===
              previousResponseId,
          },
          behaviorChecks: {
            'Code word recalled': /KIWI-42/i.test(result.text),
          },
          observation: { first, result },
        };
      },
    },
  },
  'providerOptions.language.promptCacheKey': {
    'audit-key': {
      expected: 'prompt_cache_key is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-prompt-cache-explicit.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: {
            openai: { promptCacheKey: 'ai-sdk-capability-audit' },
          },
        });

        return {
          requestChecks: {
            'Cache key forwarded':
              at(result.request.body, 'prompt_cache_key') ===
              'ai-sdk-capability-audit',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.promptCacheOptions': {
    'ttl-30m': {
      expected: 'prompt_cache_options.ttl 30m is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-reasoning-effort-update.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { promptCacheOptions: { ttl: '30m' } } },
        });

        return {
          requestChecks: {
            'TTL forwarded':
              at(result.request.body, 'prompt_cache_options.ttl') === '30m',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'ttl-12h': {
      expected: 'prompt_cache_options.ttl 12h is forwarded and accepted.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { promptCacheOptions: { ttl: '12h' } } },
        });

        return {
          requestChecks: {
            'TTL forwarded':
              at(result.request.body, 'prompt_cache_options.ttl') === '12h',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'mode-implicit': {
      expected: 'prompt_cache_options.mode implicit is forwarded and accepted.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: {
            openai: { promptCacheOptions: { mode: 'implicit' } },
          },
        });

        return {
          requestChecks: {
            'Mode forwarded':
              at(result.request.body, 'prompt_cache_options.mode') ===
              'implicit',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'mode-explicit': {
      expected: 'prompt_cache_options.mode explicit is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-prompt-cache-explicit.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: {
            openai: { promptCacheOptions: { mode: 'explicit' } },
          },
        });

        return {
          requestChecks: {
            'Mode forwarded':
              at(result.request.body, 'prompt_cache_options.mode') ===
              'explicit',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.promptCacheRetention': {
    'in-memory': {
      expected: 'prompt_cache_retention in_memory is forwarded and accepted.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { promptCacheRetention: 'in_memory' } },
        });

        return {
          requestChecks: {
            'Retention forwarded':
              at(result.request.body, 'prompt_cache_retention') === 'in_memory',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    '24h': {
      expected: 'prompt_cache_retention 24h is forwarded and accepted.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { promptCacheRetention: '24h' } },
        });

        return {
          requestChecks: {
            'Retention forwarded':
              at(result.request.body, 'prompt_cache_retention') === '24h',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.reasoningEffort': {
    'responses-low': {
      expected: 'Responses reasoning effort low is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/reasoning.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningEffort: 'low' } },
        });

        return {
          requestChecks: {
            'Effort forwarded':
              at(result.request.body, 'reasoning.effort') === 'low',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'chat-low': {
      expected:
        'Chat Completions reasoning_effort low is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/reasoning.ts',
        'packages/openai/src/chat/openai-chat-language-model-options.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningEffort: 'low' } },
        });

        return {
          requestChecks: {
            'Effort forwarded':
              at(result.request.body, 'reasoning_effort') === 'low',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.reasoningEffortUpdate': {
    none: {
      expected:
        'reasoningEffortUpdate none becomes a leading configuration_update item and is accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-none-reasoning-effort-update.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { reasoningEffortUpdate: 'none' } },
        });

        return {
          requestChecks: {
            'Configuration update first':
              at(result.request.body, 'input.0.type') ===
                'configuration_update' &&
              at(result.request.body, 'input.0.reasoning.effort') === 'none',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    low: {
      expected:
        'reasoningEffortUpdate low becomes a leading configuration_update item and is accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-reasoning-effort-update.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { reasoningEffortUpdate: 'low' } },
        });

        return {
          requestChecks: {
            'Configuration update first':
              at(result.request.body, 'input.0.type') ===
                'configuration_update' &&
              at(result.request.body, 'input.0.reasoning.effort') === 'low',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    high: {
      expected:
        'reasoningEffortUpdate high becomes a leading configuration_update item and is accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-reasoning-effort-update.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { reasoningEffortUpdate: 'high' } },
        });

        return {
          requestChecks: {
            'Configuration update first':
              at(result.request.body, 'input.0.type') ===
                'configuration_update' &&
              at(result.request.body, 'input.0.reasoning.effort') === 'high',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.reasoningMode': {
    standard: {
      expected: 'reasoning.mode standard is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-reasoning-pro.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningMode: 'standard' } },
        });

        return {
          requestChecks: {
            'Mode forwarded':
              at(result.request.body, 'reasoning.mode') === 'standard',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    pro: {
      expected: 'reasoning.mode pro is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-reasoning-pro.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningMode: 'pro' } },
        });

        return {
          requestChecks: {
            'Mode forwarded':
              at(result.request.body, 'reasoning.mode') === 'pro',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.reasoningContext': {
    auto: {
      expected: 'reasoning.context auto is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-reasoning-context.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningContext: 'auto' } },
        });

        return {
          requestChecks: {
            'Context forwarded':
              at(result.request.body, 'reasoning.context') === 'auto',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    current_turn: {
      expected:
        'reasoning.context current_turn is forwarded and the response reports the same effective context.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-reasoning-context.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningContext: 'current_turn' } },
        });

        return {
          requestChecks: {
            'Context forwarded':
              at(result.request.body, 'reasoning.context') === 'current_turn',
          },
          behaviorChecks: {
            'Effective context':
              at(result.providerMetadata, 'openai.reasoningContext') ===
              'current_turn',
          },
          observation: result,
        };
      },
    },
    all_turns: {
      expected:
        'reasoning.context all_turns is forwarded and the response reports the same effective context.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-reasoning-context.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningContext: 'all_turns' } },
        });

        return {
          requestChecks: {
            'Context forwarded':
              at(result.request.body, 'reasoning.context') === 'all_turns',
          },
          behaviorChecks: {
            'Effective context':
              at(result.providerMetadata, 'openai.reasoningContext') ===
              'all_turns',
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.reasoningSummary': {
    auto: {
      expected:
        'reasoning.summary auto is forwarded and a reasoning summary returns.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-reasoning-summary.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningSummary: 'auto' } },
        });

        return {
          requestChecks: {
            'Summary forwarded':
              at(result.request.body, 'reasoning.summary') === 'auto',
          },
          behaviorChecks: {
            'Reasoning summary returned':
              (result.reasoningText ?? '').length > 0,
          },
          observation: result,
        };
      },
    },
    detailed: {
      expected:
        'reasoning.summary detailed is forwarded and a reasoning summary returns.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-reasoning-summary.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: { openai: { reasoningSummary: 'detailed' } },
        });

        return {
          requestChecks: {
            'Summary forwarded':
              at(result.request.body, 'reasoning.summary') === 'detailed',
          },
          behaviorChecks: {
            'Reasoning summary returned':
              (result.reasoningText ?? '').length > 0,
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.safetyIdentifier': {
    'audit-identifier': {
      expected: 'safety_identifier is forwarded and accepted.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: {
            openai: { safetyIdentifier: 'ai-sdk-capability-audit' },
          },
        });

        return {
          requestChecks: {
            'Safety identifier forwarded':
              at(result.request.body, 'safety_identifier') ===
              'ai-sdk-capability-audit',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.serviceTier': {
    auto: {
      expected: 'service_tier auto is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-service-tier.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { serviceTier: 'auto' } },
        });

        return {
          requestChecks: {
            'Service tier forwarded':
              at(result.request.body, 'service_tier') === 'auto',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    default: {
      expected: 'service_tier default is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-service-tier.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { serviceTier: 'default' } },
        });

        return {
          requestChecks: {
            'Service tier forwarded':
              at(result.request.body, 'service_tier') === 'default',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    flex: {
      expected:
        'service_tier flex is forwarded and the response reports the flex tier.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-service-tier.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      note: 'Flex requests can be slow or return 429 when capacity is unavailable.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { serviceTier: 'flex' } },
        });

        return {
          requestChecks: {
            'Service tier forwarded':
              at(result.request.body, 'service_tier') === 'flex',
          },
          behaviorChecks: {
            'Response tier':
              at(result.providerMetadata, 'openai.serviceTier') === 'flex',
          },
          observation: result,
        };
      },
    },
    priority: {
      expected:
        'service_tier priority is forwarded and the response reports the priority tier.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-service-tier.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      note: 'Priority processing can require account access.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { serviceTier: 'priority' } },
        });

        return {
          requestChecks: {
            'Service tier forwarded':
              at(result.request.body, 'service_tier') === 'priority',
          },
          behaviorChecks: {
            'Response tier':
              at(result.providerMetadata, 'openai.serviceTier') === 'priority',
          },
          observation: result,
        };
      },
    },
    fast: {
      expected: 'service_tier fast is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-service-tier.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      note: 'fast is the newer name for priority; the reported tier name is not compared.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { serviceTier: 'fast' } },
        });

        return {
          requestChecks: {
            'Service tier forwarded':
              at(result.request.body, 'service_tier') === 'fast',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    ultrafast: {
      expected: 'service_tier ultrafast is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/responses-service-tier.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      note: 'Access-controlled tier; access errors are blocked, not unsupported.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { serviceTier: 'ultrafast' } },
        });

        return {
          requestChecks: {
            'Service tier forwarded':
              at(result.request.body, 'service_tier') === 'ultrafast',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.store': {
    stored: {
      expected: 'store true is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/store-generation.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { store: true } },
        });

        return {
          requestChecks: {
            'Store forwarded': at(result.request.body, 'store') === true,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'not-stored': {
      expected: 'store false is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/store-generation.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { store: false } },
        });

        return {
          requestChecks: {
            'Store forwarded': at(result.request.body, 'store') === false,
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.passThroughUnsupportedFiles': {
    'enabled-csv': {
      expected:
        'The CSV fixture reaches the API as input_file and the model reads the March revenue.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-unsupported-file-type.ts',
        'packages/openai/src/responses/convert-to-openai-responses-input.ts',
        'examples/ai-functions/data/sample.csv',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  data: await readFile(
                    new URL('../../../../data/sample.csv', import.meta.url),
                  ),
                  mediaType: 'text/csv',
                },
                {
                  type: 'text',
                  text: 'What is the March revenue in this CSV? Reply with the number only.',
                },
              ],
            },
          ],
          providerOptions: { openai: { passThroughUnsupportedFiles: true } },
        });

        return {
          requestChecks: {
            'CSV forwarded as input file': items(
              at(result.request.body, 'input.0.content'),
            ).some(part => at(part, 'type') === 'input_file'),
          },
          behaviorChecks: {
            'Correct CSV answer': /15,?200/.test(result.text),
          },
          observation: result,
        };
      },
    },
    'disabled-csv': {
      expected:
        'Without pass-through the SDK decides whether the CSV can be sent; the outcome is recorded.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-unsupported-file-type.ts',
        'packages/openai/src/responses/convert-to-openai-responses-input.ts',
        'examples/ai-functions/data/sample.csv',
      ],
      note: 'An SDK refusal before the request is reported as sdk-interference.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  data: await readFile(
                    new URL('../../../../data/sample.csv', import.meta.url),
                  ),
                  mediaType: 'text/csv',
                },
                {
                  type: 'text',
                  text: 'What is the March revenue in this CSV? Reply with the number only.',
                },
              ],
            },
          ],
          providerOptions: { openai: { passThroughUnsupportedFiles: false } },
        });

        return {
          requestChecks: {
            'CSV forwarded as input file': items(
              at(result.request.body, 'input.0.content'),
            ).some(part => at(part, 'type') === 'input_file'),
          },
          behaviorChecks: {
            'Correct CSV answer': /15,?200/.test(result.text),
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.strictJsonSchema': {
    strict: {
      expected:
        'text.format.strict true is forwarded and a schema-valid object with answer 42 returns.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/output-object.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Return the number 42 in the answer property.',
          output: Output.object({ schema: z.object({ answer: z.number() }) }),
          providerOptions: { openai: { strictJsonSchema: true } },
        });

        return {
          requestChecks: {
            'Strict flag forwarded':
              at(result.request.body, 'text.format.strict') === true,
          },
          behaviorChecks: {
            'Known structured answer': result.output.answer === 42,
          },
          observation: result,
        };
      },
    },
    'non-strict': {
      expected:
        'text.format.strict false is forwarded and a schema-valid object with answer 42 returns.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/output-object.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Return the number 42 in the answer property.',
          output: Output.object({ schema: z.object({ answer: z.number() }) }),
          providerOptions: { openai: { strictJsonSchema: false } },
        });

        return {
          requestChecks: {
            'Strict flag forwarded':
              at(result.request.body, 'text.format.strict') === false,
          },
          behaviorChecks: {
            'Known structured answer': result.output.answer === 42,
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.textVerbosity': {
    'responses-low': {
      expected: 'text.verbosity low is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/gpt5-verbosity.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Explain what an HTTP status code is.',
          providerOptions: { openai: { textVerbosity: 'low' } },
        });

        return {
          requestChecks: {
            'Verbosity forwarded':
              at(result.request.body, 'text.verbosity') === 'low',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'responses-medium': {
      expected: 'text.verbosity medium is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/gpt5-verbosity.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Explain what an HTTP status code is.',
          providerOptions: { openai: { textVerbosity: 'medium' } },
        });

        return {
          requestChecks: {
            'Verbosity forwarded':
              at(result.request.body, 'text.verbosity') === 'medium',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'responses-high': {
      expected: 'text.verbosity high is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/gpt5-verbosity.ts',
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Explain what an HTTP status code is.',
          providerOptions: { openai: { textVerbosity: 'high' } },
        });

        return {
          requestChecks: {
            'Verbosity forwarded':
              at(result.request.body, 'text.verbosity') === 'high',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'chat-low': {
      expected: 'Chat Completions verbosity low is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/gpt-chat-verbosity.ts',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Explain what an HTTP status code is.',
          providerOptions: { openai: { textVerbosity: 'low' } },
        });

        return {
          requestChecks: {
            'Verbosity forwarded':
              at(result.request.body, 'verbosity') === 'low',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.textFormat': {
    text: {
      expected: 'text.format type text is forwarded and accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-text-format-update.ts',
        'packages/openai/src/responses/openai-responses-text-format.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { textFormat: { type: 'text' } } },
        });

        return {
          requestChecks: {
            'Text format forwarded':
              at(result.request.body, 'text.format.type') === 'text',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'json-schema': {
      expected:
        'A request-level json_schema text format is forwarded and the text parses to answer 42.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-text-format-update.ts',
        'packages/openai/src/responses/openai-responses-text-format.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Return the number 42 in the answer property.',
          providerOptions: {
            openai: {
              textFormat: {
                type: 'json_schema',
                name: 'answer',
                strict: true,
                schema: {
                  type: 'object',
                  properties: { answer: { type: 'number' } },
                  required: ['answer'],
                  additionalProperties: false,
                },
              },
            },
          },
        });

        return {
          requestChecks: {
            'JSON schema format forwarded':
              at(result.request.body, 'text.format.type') === 'json_schema' &&
              at(result.request.body, 'text.format.name') === 'answer',
          },
          behaviorChecks: {
            'Known structured answer':
              at(parseJSONText(result.text), 'answer') === 42,
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.truncation': {
    auto: {
      expected: 'truncation auto is forwarded and accepted.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { truncation: 'auto' } },
        });

        return {
          requestChecks: {
            'Truncation forwarded':
              at(result.request.body, 'truncation') === 'auto',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    disabled: {
      expected: 'truncation disabled is forwarded and accepted.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { truncation: 'disabled' } },
        });

        return {
          requestChecks: {
            'Truncation forwarded':
              at(result.request.body, 'truncation') === 'disabled',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.user': {
    'responses-user': {
      expected: 'user is forwarded to the Responses API and accepted.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { user: 'ai-sdk-capability-audit' } },
        });

        return {
          requestChecks: {
            'User forwarded':
              at(result.request.body, 'user') === 'ai-sdk-capability-audit',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'chat-user': {
      expected: 'user is forwarded to Chat Completions and accepted.',
      sources: [
        'packages/openai/src/chat/openai-chat-language-model-options.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          prompt: 'Reply with the word OK.',
          providerOptions: { openai: { user: 'ai-sdk-capability-audit' } },
        });

        return {
          requestChecks: {
            'User forwarded':
              at(result.request.body, 'user') === 'ai-sdk-capability-audit',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.systemMessageMode': {
    'responses-system': {
      expected: 'The instruction is sent with the system role and followed.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/system-message-a.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          instructions: 'Always reply with the single word PINEAPPLE.',
          prompt: 'Name any fruit.',
          providerOptions: { openai: { systemMessageMode: 'system' } },
        });

        return {
          requestChecks: {
            'System role sent':
              at(result.request.body, 'input.0.role') === 'system',
          },
          behaviorChecks: {
            'Instruction followed': /pineapple/i.test(result.text),
          },
          observation: result,
        };
      },
    },
    'responses-developer': {
      expected: 'The instruction is sent with the developer role and followed.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/system-message-a.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          instructions: 'Always reply with the single word PINEAPPLE.',
          prompt: 'Name any fruit.',
          providerOptions: { openai: { systemMessageMode: 'developer' } },
        });

        return {
          requestChecks: {
            'Developer role sent':
              at(result.request.body, 'input.0.role') === 'developer',
          },
          behaviorChecks: {
            'Instruction followed': /pineapple/i.test(result.text),
          },
          observation: result,
        };
      },
    },
    'responses-remove': {
      expected:
        'The instruction is removed before sending and the request is accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/system-message-a.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          instructions: 'Always reply with the single word PINEAPPLE.',
          prompt: 'Name any fruit.',
          providerOptions: { openai: { systemMessageMode: 'remove' } },
        });

        return {
          requestChecks: {
            'Instruction removed': !items(
              at(result.request.body, 'input'),
            ).some(message =>
              ['system', 'developer'].includes(String(at(message, 'role'))),
            ),
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
    'chat-system': {
      expected: 'The instruction is sent with the system role and followed.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/system-message-a.ts',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          instructions: 'Always reply with the single word PINEAPPLE.',
          prompt: 'Name any fruit.',
          providerOptions: { openai: { systemMessageMode: 'system' } },
        });

        return {
          requestChecks: {
            'System role sent':
              at(result.request.body, 'messages.0.role') === 'system',
          },
          behaviorChecks: {
            'Instruction followed': /pineapple/i.test(result.text),
          },
          observation: result,
        };
      },
    },
    'chat-developer': {
      expected: 'The instruction is sent with the developer role and followed.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/system-message-a.ts',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          instructions: 'Always reply with the single word PINEAPPLE.',
          prompt: 'Name any fruit.',
          providerOptions: { openai: { systemMessageMode: 'developer' } },
        });

        return {
          requestChecks: {
            'Developer role sent':
              at(result.request.body, 'messages.0.role') === 'developer',
          },
          behaviorChecks: {
            'Instruction followed': /pineapple/i.test(result.text),
          },
          observation: result,
        };
      },
    },
    'chat-remove': {
      expected:
        'The instruction is removed before sending and the request is accepted.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/system-message-a.ts',
        'packages/openai/src/chat/openai-chat-language-model.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          instructions: 'Always reply with the single word PINEAPPLE.',
          prompt: 'Name any fruit.',
          providerOptions: { openai: { systemMessageMode: 'remove' } },
        });

        return {
          requestChecks: {
            'Instruction removed': !items(
              at(result.request.body, 'messages'),
            ).some(message =>
              ['system', 'developer'].includes(String(at(message, 'role'))),
            ),
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.forceReasoning': {
    enabled: {
      expected:
        'With forceReasoning the reasoning effort is forwarded instead of omitted, and accepted.',
      sources: [
        'packages/openai/src/responses/openai-responses-language-model-options.ts',
        'packages/openai/src/responses/openai-responses-language-model.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Find the smallest positive integer divisible by every integer from 1 to 12. Reply with the number.',
          providerOptions: {
            openai: { forceReasoning: true, reasoningEffort: 'low' },
          },
        });

        return {
          requestChecks: {
            'Reasoning effort forwarded':
              at(result.request.body, 'reasoning.effort') === 'low',
          },
          behaviorChecks: {},
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.contextManagement': {
    'compaction-threshold': {
      expected:
        'Server-side compaction is configured and a compaction item returns for a long prompt.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/compaction.ts',
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
        'examples/ai-functions/data/compaction-data.txt',
      ],
      note: 'Uses the documented threshold and five copies of the example corpus, as in the compaction example.',
      run: async ({ responsesModel }) => {
        const corpus = await readFile(
          new URL('../../../../data/compaction-data.txt', import.meta.url),
          'utf8',
        );
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: `${[1, 2, 3, 4, 5].map(copy => `=== REFERENCE DOCUMENT COPY ${copy} ===\n${corpus}`).join('\n\n')}\n\nIn one sentence, what is this document about?`,
          providerOptions: {
            openai: {
              contextManagement: [
                { type: 'compaction', compactThreshold: 50000 },
              ],
            },
          },
        });

        return {
          requestChecks: {
            'Compaction configured':
              at(
                result.request.body,
                'context_management.0.compact_threshold',
              ) === 50000,
          },
          behaviorChecks: {
            'Compaction item returned': result.content.some(
              part =>
                at(part, 'type') === 'custom' &&
                at(part, 'kind') === 'openai.compaction',
            ),
          },
          observation: result,
        };
      },
    },
  },
  'providerOptions.language.compactionTrigger': {
    'explicit-trigger': {
      expected:
        'A terminal compaction_trigger item is sent and an explicit compaction item streams back.',
      sources: [
        'examples/ai-functions/src/stream-text/openai/explicit-compaction.ts',
        'content/providers/01-ai-sdk-providers/03-openai.mdx',
      ],
      run: async ({ responsesModel }) => {
        const result = streamText({
          model: responsesModel,
          include: { requestBody: true },
          prompt:
            'Summarize the deployment discussion into the minimum context needed for the next turn.',
          providerOptions: { openai: { compactionTrigger: true } },
        });
        const events = [];
        let streamError: unknown;
        for await (const event of result.stream) {
          events.push(event);
          if (event.type === 'error') streamError = event.error;
        }
        if (streamError != null) throw streamError;
        const steps = await result.steps;
        return {
          requestChecks: {
            'Trigger is the last input item':
              items(at(steps[0]?.request.body, 'input')).at(-1) != null &&
              at(items(at(steps[0]?.request.body, 'input')).at(-1), 'type') ===
                'compaction_trigger',
          },
          behaviorChecks: {
            'Compaction item streamed': events.some(
              e => e.type === 'custom' && at(e, 'kind') === 'openai.compaction',
            ),
          },
          observation: { events, steps },
        };
      },
    },
  },
  'providerOptions.language.allowedTools': {
    'mode-auto': {
      expected: 'tool_choice allowed_tools (auto) restricts calls to echo.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-allowed-tools.ts',
        'packages/openai/src/responses/openai-responses-prepare-tools.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Call echo exactly once with value "audit-42".',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
            other: tool({
              description: 'Count something.',
              inputSchema: z.object({ count: z.number() }),
            }),
          },
          providerOptions: {
            openai: { allowedTools: { toolNames: ['echo'], mode: 'auto' } },
          },
        });

        return {
          requestChecks: {
            'Allowed tools forwarded':
              at(result.request.body, 'tool_choice.type') === 'allowed_tools' &&
              at(result.request.body, 'tool_choice.mode') === 'auto',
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
    'mode-required': {
      expected: 'tool_choice allowed_tools (required) restricts calls to echo.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/responses-allowed-tools.ts',
        'packages/openai/src/responses/openai-responses-prepare-tools.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          prompt: 'Call echo exactly once with value "audit-42".',
          tools: {
            echo: tool({
              description: 'Return the supplied value.',
              inputSchema: z.object({ value: z.string() }),
              execute: async ({ value }) => ({ value }),
            }),
            other: tool({
              description: 'Count something.',
              inputSchema: z.object({ count: z.number() }),
            }),
          },
          providerOptions: {
            openai: { allowedTools: { toolNames: ['echo'], mode: 'required' } },
          },
        });

        return {
          requestChecks: {
            'Allowed tools forwarded':
              at(result.request.body, 'tool_choice.type') === 'allowed_tools' &&
              at(result.request.body, 'tool_choice.mode') === 'required',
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
  'requestConfig.language.systemMessageMode': {
    'responses-system-role': {
      expected:
        'An instruction sent with the system role is accepted and followed by the Responses API.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/system-message-a.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      note: 'The catalog value is the SDK default role; each role is tested explicitly instead of relying on that default.',
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          instructions: 'Always reply with the single word PINEAPPLE.',
          prompt: 'Name any fruit.',
          providerOptions: { openai: { systemMessageMode: 'system' } },
        });

        return {
          requestChecks: {
            'System role sent':
              at(result.request.body, 'input.0.role') === 'system',
          },
          behaviorChecks: {
            'Instruction followed': /pineapple/i.test(result.text),
          },
          observation: result,
        };
      },
    },
    'responses-developer-role': {
      expected:
        'An instruction sent with the developer role is accepted and followed by the Responses API.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/system-message-a.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      run: async ({ responsesModel }) => {
        const result = await generateText({
          model: responsesModel,
          include: { requestBody: true },
          instructions: 'Always reply with the single word PINEAPPLE.',
          prompt: 'Name any fruit.',
          providerOptions: { openai: { systemMessageMode: 'developer' } },
        });

        return {
          requestChecks: {
            'Developer role sent':
              at(result.request.body, 'input.0.role') === 'developer',
          },
          behaviorChecks: {
            'Instruction followed': /pineapple/i.test(result.text),
          },
          observation: result,
        };
      },
    },
    'chat-system-role': {
      expected:
        'An instruction sent with the system role is accepted and followed by Chat Completions.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/system-message-a.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          instructions: 'Always reply with the single word PINEAPPLE.',
          prompt: 'Name any fruit.',
          providerOptions: { openai: { systemMessageMode: 'system' } },
        });

        return {
          requestChecks: {
            'System role sent':
              at(result.request.body, 'messages.0.role') === 'system',
          },
          behaviorChecks: {
            'Instruction followed': /pineapple/i.test(result.text),
          },
          observation: result,
        };
      },
    },
    'chat-developer-role': {
      expected:
        'An instruction sent with the developer role is accepted and followed by Chat Completions.',
      sources: [
        'examples/ai-functions/src/generate-text/openai/system-message-a.ts',
        'packages/openai/src/openai-model-catalog.ts',
      ],
      run: async ({ chatModel }) => {
        const result = await generateText({
          model: chatModel,
          include: { requestBody: true },
          instructions: 'Always reply with the single word PINEAPPLE.',
          prompt: 'Name any fruit.',
          providerOptions: { openai: { systemMessageMode: 'developer' } },
        });

        return {
          requestChecks: {
            'Developer role sent':
              at(result.request.body, 'messages.0.role') === 'developer',
          },
          behaviorChecks: {
            'Instruction followed': /pineapple/i.test(result.text),
          },
          observation: result,
        };
      },
    },
  },
} satisfies Record<string, Record<string, CapabilityCase>>;
