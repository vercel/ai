import { generateText, streamText, Output, tool } from 'ai';
import { z } from 'zod/v4';
import { at, fixture, tokenLogprobs, type Mapping } from './observations';
import { imageMapping } from './capabilities-image';
import { speechMapping } from './capabilities-speech';
import { transcriptionMapping } from './capabilities-transcription';

// No capability value controls scheduling. In particular, false cells get real probes.
export const mapping: Mapping = {
  ...imageMapping,
  ...speechMapping,
  ...transcriptionMapping,
  'capabilities.language.inputs.image': {
    'responses-cat-image': {
      expected: 'Inline PNG reaches input_image; answer identifies the cat.',
      sources: [
        'packages/xai/src/responses/convert-to-xai-responses-input.ts',
        'examples/ai-functions/data/comic-cat.png',
        'examples/ai-functions/src/generate-text/xai/responses-image.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'What animal is shown? Answer with its common English name.',
                },
                { type: 'image', image: await fixture('comic-cat.png') },
              ],
            },
          ],
        });
        c.capture(r);
        return c.check(
          [
            String(at(c.body, 'input.0.content.1.image_url')).startsWith(
              'data:image/png;base64,',
            ),
          ],
          [/\bcat\b/i.test(r.text)],
        );
      },
    },
  },
  'capabilities.language.inputs.audio': {
    'responses-audio-file-url': {
      expected:
        'MP3 URL reaches input_file unchanged using the public download override; acceptance only, transcript accuracy needs review.',
      sources: [
        'packages/xai/src/responses/convert-to-xai-responses-input.ts',
        'examples/ai-functions/data/galileo.mp3',
        'content/providers/01-ai-sdk-providers/01-xai.mdx',
        'packages/ai/src/util/download/download-function.ts',
      ],
      note: 'Independent from inline audio. Default supportedUrls excludes audio, so the public download override deliberately retains the URL instead of downloading unsupported inline bytes. Provider-side retrieval restrictions remain reviewable.',
      async run(c) {
        const url =
          'https://raw.githubusercontent.com/vercel/ai/52a423fb060fb6526ca0d53655c2508aa33f3564/examples/ai-functions/data/galileo.mp3';
        const r = await generateText({
          model: c.provider.responses(c.model),
          experimental_download: async requested => requested.map(() => null),
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'Transcribe the spoken words in this recording.',
                },
                { type: 'file', data: new URL(url), mediaType: 'audio/mpeg' },
              ],
            },
          ],
        });
        c.capture(r);
        // A fluent refusal is not transcript evidence. Accuracy needs review
        // without a reference transcript, so this probe is acceptance-only.
        return c.check([
          c.sent('input.0.content.1.type', 'input_file'),
          c.sent('input.0.content.1.file_url', url),
        ]);
      },
    },
    'responses-inline-audio': {
      expected: 'Inline MP3 is encoded without substitution and transcribed.',
      sources: [
        'packages/xai/src/responses/convert-to-xai-responses-input.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      note: 'Current Responses converter refuses inline non-image files; preserve SDK refusal rather than infer provider support.',
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: 'Transcribe this recording.' },
                {
                  type: 'file',
                  data: await fixture('galileo.mp3'),
                  mediaType: 'audio/mpeg',
                },
              ],
            },
          ],
        });
        c.capture(r);
        return c.check(
          [JSON.stringify(c.body).includes('audio')],
          [r.text.trim().length > 0],
        );
      },
    },
  },
  'capabilities.language.objectGeneration': {
    'responses-native-json-schema': {
      expected:
        'Native strict json_schema encoding and schema-valid exact answer.',
      sources: [
        'packages/xai/src/responses/xai-responses-language-model.ts',
        'examples/ai-functions/src/generate-text/xai/responses-output-object.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Return the number 7 as the value of answer.',
          output: Output.object({ schema: z.object({ answer: z.literal(7) }) }),
        });
        c.capture(r);
        return c.check(
          [
            c.sent('text.format.type', 'json_schema'),
            c.sent('text.format.strict', true),
            c.sent('text.format.schema.properties.answer.const', 7),
          ],
          [r.output.answer === 7],
        );
      },
    },
    'responses-stream-native-json-schema': {
      expected:
        'Native strict schema, streaming deltas and valid assembled output.',
      sources: [
        'packages/xai/src/responses/xai-responses-language-model.ts',
        'packages/ai/src/generate-text/stream-text.ts',
      ],
      async run(c) {
        const r = streamText({
          model: c.provider.responses(c.model),
          abortSignal: AbortSignal.timeout(120000),
          onError: () => {},
          prompt: 'Return the number 7 as the value of answer.',
          output: Output.object({ schema: z.object({ answer: z.literal(7) }) }),
        });
        let deltas = 0;
        for await (const part of r.fullStream) {
          c.event(part);
          if (part.type === 'text-delta') deltas++;
          if (part.type === 'error') throw part.error;
        }
        const output = await r.output;
        c.capture({ text: await r.text, output, warnings: await r.warnings });
        return c.check(
          [
            c.sent('stream', true),
            c.sent('text.format.type', 'json_schema'),
            c.sent('text.format.strict', true),
            c.sent('text.format.schema.properties.answer.const', 7),
          ],
          [deltas > 0, output.answer === 7],
        );
      },
    },
  },
  'capabilities.language.tools.usage': {
    'responses-function-call': {
      expected:
        'Required function encoding, schema-valid tool input and executed result.',
      sources: [
        'packages/xai/src/responses/xai-responses-prepare-tools.ts',
        'examples/ai-functions/src/generate-text/xai/responses-tool-call.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Call echo with value 7.',
          toolChoice: { type: 'tool', toolName: 'echo' },
          tools: {
            echo: tool({
              inputSchema: z.object({ value: z.literal(7) }),
              execute: async ({ value }) => ({ echoed: value }),
            }),
          },
        });
        c.capture(r);
        return c.check(
          [
            c.sent('tools.0.type', 'function'),
            c.sent('tool_choice', { type: 'function', name: 'echo' }),
            c.sent('tools.0.parameters.properties.value.const', 7),
          ],
          [
            r.toolCalls.length > 0 &&
              r.toolCalls.every(
                t => t.toolName === 'echo' && at(t.input, 'value') === 7,
              ),
            r.toolResults.length > 0 &&
              r.toolResults.every(t => at(t.output, 'echoed') === 7),
          ],
        );
      },
    },
  },
  'capabilities.language.tools.streaming': {
    'responses-stream-function-call': {
      expected:
        'Tool input start/delta/end stream events and valid assembled call/results.',
      sources: [
        'packages/xai/src/responses/xai-responses-language-model.ts',
        'packages/ai/src/generate-text/stream-text.ts',
      ],
      async run(c) {
        const r = streamText({
          model: c.provider.responses(c.model),
          abortSignal: AbortSignal.timeout(120000),
          onError: () => {},
          prompt: 'Call echo with value 7.',
          toolChoice: { type: 'tool', toolName: 'echo' },
          tools: {
            echo: tool({
              inputSchema: z.object({ value: z.literal(7) }),
              execute: async ({ value }) => ({ echoed: value }),
            }),
          },
        });
        const seen = new Set<string>();
        for await (const part of r.fullStream) {
          c.event(part);
          seen.add(part.type);
          if (part.type === 'error') throw part.error;
        }
        const calls = await r.toolCalls;
        const results = await r.toolResults;
        c.capture({
          text: await r.text,
          toolCalls: calls,
          toolResults: results,
          warnings: await r.warnings,
        });
        return c.check(
          [
            c.sent('stream', true),
            c.sent('tools.0.type', 'function'),
            c.sent('tool_choice.name', 'echo'),
          ],
          [
            seen.has('tool-input-start'),
            seen.has('tool-input-delta'),
            seen.has('tool-input-end'),
            calls.length > 0 &&
              calls.every(
                t => t.toolName === 'echo' && at(t.input, 'value') === 7,
              ),
            results.length > 0 &&
              results.every(t => at(t.output, 'echoed') === 7),
          ],
        );
      },
    },
  },
  'capabilities.language.reasoning.support': {
    'responses-default-reasoning': {
      expected: 'Default request returns explicit nonempty reasoning content.',
      sources: [
        'packages/xai/src/responses/xai-responses-language-model.ts',
        'examples/ai-functions/src/generate-text/xai/responses-reasoning.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt:
            'Find the smallest positive integer divisible by 12, 15 and 28. Work it out carefully.',
        });
        c.capture(r);
        return c.check(
          [c.sent('model', c.model)],
          [(r.reasoningText?.trim().length ?? 0) > 0, /\b420\b/.test(r.text)],
        );
      },
    },
    'responses-stream-default-reasoning': {
      expected:
        'Explicit reasoning-delta and text-delta events with correct final answer.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = streamText({
          model: c.provider.responses(c.model),
          abortSignal: AbortSignal.timeout(120000),
          onError: () => {},
          prompt:
            'Find the smallest positive integer divisible by 12, 15 and 28. Work it out carefully.',
        });
        let reasoning = 0;
        let text = 0;
        for await (const part of r.fullStream) {
          c.event(part);
          if (part.type === 'reasoning-delta') reasoning++;
          if (part.type === 'text-delta') text++;
          if (part.type === 'error') throw part.error;
        }
        c.capture({
          text: await r.text,
          reasoningText: await r.reasoningText,
          warnings: await r.warnings,
        });
        return c.check(
          [c.sent('model', c.model), c.sent('stream', true)],
          [reasoning > 0, text > 0, /\b420\b/.test(await r.text)],
        );
      },
    },
  },
  'capabilities.language.reasoning.efforts': {
    'responses-effort-none': {
      expected:
        'Explicit provider effort none preserved and accepted (does not prove internal reasoning disabled).',
      sources: [
        'packages/xai/src/responses/xai-responses-language-model-options.ts',
        'packages/xai/src/responses/xai-responses-language-model.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'What is 17 times 19?',
          providerOptions: { xai: { reasoningEffort: 'none' } },
        });
        c.capture(r);
        return c.check([c.sent('reasoning.effort', 'none')]);
      },
    },
    'responses-effort-low': {
      expected: 'Explicit provider effort low preserved and accepted.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'What is 17 times 19?',
          providerOptions: { xai: { reasoningEffort: 'low' } },
        });
        c.capture(r);
        return c.check([c.sent('reasoning.effort', 'low')]);
      },
    },
    'responses-effort-medium': {
      expected: 'Explicit provider effort medium preserved and accepted.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'What is 17 times 19?',
          providerOptions: { xai: { reasoningEffort: 'medium' } },
        });
        c.capture(r);
        return c.check([c.sent('reasoning.effort', 'medium')]);
      },
    },
    'responses-effort-high': {
      expected: 'Explicit provider effort high preserved and accepted.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'What is 17 times 19?',
          providerOptions: { xai: { reasoningEffort: 'high' } },
        });
        c.capture(r);
        return c.check([c.sent('reasoning.effort', 'high')]);
      },
    },
    'responses-effort-xhigh': {
      expected: 'Explicit provider effort xhigh preserved and accepted.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'What is 17 times 19?',
          providerOptions: { xai: { reasoningEffort: 'xhigh' } },
        });
        c.capture(r);
        return c.check([c.sent('reasoning.effort', 'xhigh')]);
      },
    },
  },
  'capabilities.language.reasoning.portableEfforts': {
    'responses-portable-none': {
      expected:
        'Portable none maps unchanged to provider none; downgrade is SDK interference.',
      sources: [
        'packages/xai/src/responses/xai-responses-language-model.ts',
        'packages/provider-utils/src/map-reasoning-to-provider.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'What is 17 times 19?',
          reasoning: 'none',
        });
        c.capture(r);
        return c.check([c.sent('reasoning.effort', 'none')]);
      },
    },
    'responses-portable-low': {
      expected: 'Portable low maps unchanged to provider low.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'What is 17 times 19?',
          reasoning: 'low',
        });
        c.capture(r);
        return c.check([c.sent('reasoning.effort', 'low')]);
      },
    },
    'responses-portable-medium': {
      expected: 'Portable medium maps unchanged to provider medium.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'What is 17 times 19?',
          reasoning: 'medium',
        });
        c.capture(r);
        return c.check([c.sent('reasoning.effort', 'medium')]);
      },
    },
    'responses-portable-high': {
      expected: 'Portable high maps unchanged to provider high.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'What is 17 times 19?',
          reasoning: 'high',
        });
        c.capture(r);
        return c.check([c.sent('reasoning.effort', 'high')]);
      },
    },
    'responses-portable-xhigh': {
      expected: 'Portable xhigh maps unchanged to provider xhigh.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'What is 17 times 19?',
          reasoning: 'xhigh',
        });
        c.capture(r);
        return c.check([c.sent('reasoning.effort', 'xhigh')]);
      },
    },
  },
  'capabilities.language.sampling.temperature': {
    'responses-temperature-default-reasoning': {
      expected: 'temperature 0.2 preserved; stochastic effect requires review.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Name a fruit.',
          temperature: 0.2,
        });
        c.capture(r);
        return c.check([c.sent('temperature', 0.2)]);
      },
    },
    'responses-temperature-reasoning-none': {
      expected:
        'temperature with explicit reasoning none preserved independently.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Name a fruit.',
          temperature: 0.2,
          providerOptions: { xai: { reasoningEffort: 'none' } },
        });
        c.capture(r);
        return c.check([
          c.sent('temperature', 0.2),
          c.sent('reasoning.effort', 'none'),
        ]);
      },
    },
    'responses-temperature-reasoning-low': {
      expected:
        'temperature with explicit reasoning low preserved independently.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Name a fruit.',
          temperature: 0.2,
          providerOptions: { xai: { reasoningEffort: 'low' } },
        });
        c.capture(r);
        return c.check([
          c.sent('temperature', 0.2),
          c.sent('reasoning.effort', 'low'),
        ]);
      },
    },
  },
  'capabilities.language.sampling.topP': {
    'responses-top-p-default-reasoning': {
      expected: 'top_p 0.8 preserved and accepted.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Name a fruit.',
          topP: 0.8,
        });
        c.capture(r);
        return c.check([c.sent('top_p', 0.8)]);
      },
    },
    'responses-top-p-reasoning-none': {
      expected: 'top_p with reasoning none preserved independently.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Name a fruit.',
          topP: 0.8,
          providerOptions: { xai: { reasoningEffort: 'none' } },
        });
        c.capture(r);
        return c.check([
          c.sent('top_p', 0.8),
          c.sent('reasoning.effort', 'none'),
        ]);
      },
    },
    'responses-top-p-reasoning-low': {
      expected: 'top_p with reasoning low preserved independently.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Name a fruit.',
          topP: 0.8,
          providerOptions: { xai: { reasoningEffort: 'low' } },
        });
        c.capture(r);
        return c.check([
          c.sent('top_p', 0.8),
          c.sent('reasoning.effort', 'low'),
        ]);
      },
    },
  },
  'capabilities.language.sampling.logprobs': {
    'responses-logprobs-raw-evidence': {
      expected:
        'logprobs true reaches provider and public response.body contains token log probabilities.',
      sources: [
        'packages/xai/src/responses/xai-responses-language-model.ts',
        'examples/ai-functions/src/generate-text/xai/logprobs.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Say hello.',
          include: { responseBody: true },
          providerOptions: { xai: { logprobs: true } },
        });
        c.capture(r);
        const logprobs = tokenLogprobs(r.response.body);
        c.record({ text: r.text, logprobs });
        return c.check(
          [c.sent('logprobs', true)],
          [
            logprobs.length > 0,
            logprobs.every(
              p =>
                typeof at(p, 'token') === 'string' &&
                typeof at(p, 'logprob') === 'number' &&
                Number.isFinite(at(p, 'logprob')),
            ),
          ],
        );
      },
    },
  },
  'providerOptions.language.reasoningEffort': {
    'responses-provider-effort-low': {
      expected:
        'Provider option low is transmitted unchanged, including on false catalog cells.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'What is 17 times 19?',
          providerOptions: { xai: { reasoningEffort: 'low' } },
        });
        c.capture(r);
        return c.check([c.sent('reasoning.effort', 'low')]);
      },
    },
  },
  'providerOptions.language.reasoningSummary': {
    'responses-deprecated-summary': {
      expected:
        'Requested concise summary must reach provider; omission is SDK interference, not unsupported.',
      sources: [
        'packages/xai/src/responses/xai-responses-language-model-options.ts',
        'packages/xai/src/responses/xai-responses-language-model.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'What is 17 times 19?',
          providerOptions: { xai: { reasoningSummary: 'concise' } },
        });
        c.capture(r);
        return c.check([c.sent('reasoning.summary', 'concise')]);
      },
    },
  },
  'providerOptions.language.logprobs': {
    'responses-provider-logprobs': {
      expected:
        'logprobs true transmitted and token log probabilities available through public response.body.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Say hello.',
          include: { responseBody: true },
          providerOptions: { xai: { logprobs: true } },
        });
        c.capture(r);
        const logprobs = tokenLogprobs(r.response.body);
        c.record({ text: r.text, logprobs });
        return c.check(
          [c.sent('logprobs', true)],
          [
            logprobs.length > 0,
            logprobs.every(
              p =>
                typeof at(p, 'token') === 'string' &&
                typeof at(p, 'logprob') === 'number' &&
                Number.isFinite(at(p, 'logprob')),
            ),
          ],
        );
      },
    },
  },
  'providerOptions.language.topLogprobs': {
    'responses-top-logprobs': {
      expected:
        'top_logprobs 2 and enabled logprobs reach wire; public response.body contains up to two numeric alternatives per token.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Say hello.',
          include: { responseBody: true },
          providerOptions: { xai: { topLogprobs: 2 } },
        });
        c.capture(r);
        const logprobs = tokenLogprobs(r.response.body);
        c.record({ text: r.text, logprobs });
        return c.check(
          [c.sent('top_logprobs', 2), c.sent('logprobs', true)],
          [
            logprobs.length > 0,
            logprobs.every(p => {
              const top = at(p, 'top_logprobs');
              return (
                Array.isArray(top) &&
                top.length > 0 &&
                top.length <= 2 &&
                top.every(
                  t =>
                    typeof at(t, 'token') === 'string' &&
                    typeof at(t, 'logprob') === 'number',
                )
              );
            }),
          ],
        );
      },
    },
  },
  'providerOptions.language.minP': {
    'responses-min-p-reasoning-none': {
      expected:
        'min_p 0.05 with explicit reasoning none preserved independently.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Name a fruit.',
          providerOptions: { xai: { minP: 0.05, reasoningEffort: 'none' } },
        });
        c.capture(r);
        return c.check([
          c.sent('min_p', 0.05),
          c.sent('reasoning.effort', 'none'),
        ]);
      },
    },
    'responses-min-p-reasoning-low': {
      expected:
        'min_p 0.05 with explicit reasoning low preserved independently.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Name a fruit.',
          providerOptions: { xai: { minP: 0.05, reasoningEffort: 'low' } },
        });
        c.capture(r);
        return c.check([
          c.sent('min_p', 0.05),
          c.sent('reasoning.effort', 'low'),
        ]);
      },
    },
    'responses-min-p': {
      expected: 'min_p 0.05 preserved; stochastic effect not inferred.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Name a fruit.',
          providerOptions: { xai: { minP: 0.05 } },
        });
        c.capture(r);
        return c.check([c.sent('min_p', 0.05)]);
      },
    },
  },
  'providerOptions.language.maxTurns': {
    'responses-agentic-turn-limit': {
      expected:
        'max_turns 1 with a server-side code tool is accepted; enforcement requires review.',
      sources: [
        'packages/xai/src/responses/xai-responses-language-model.ts',
        'packages/xai/src/tool/code-execution.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Use Python to compute 17 times 19.',
          tools: { code_execution: c.provider.tools.codeExecution() },
          providerOptions: { xai: { maxTurns: 1 } },
        });
        c.capture(r);
        return c.check([
          c.sent('max_turns', 1),
          c.sent('tools.0.type', 'code_interpreter'),
        ]);
      },
    },
  },
  'providerOptions.language.parallelToolCalls': {
    'responses-disable-parallel-tools': {
      expected:
        'parallel_tool_calls false preserved with an available function; acceptance does not prove serialization.',
      sources: [
        'packages/xai/src/responses/xai-responses-language-model.ts',
        'packages/xai/src/responses/xai-responses-prepare-tools.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Call echo with value 7.',
          tools: {
            echo: tool({
              inputSchema: z.object({ value: z.literal(7) }),
              execute: async ({ value }) => ({ echoed: value }),
            }),
          },
          toolChoice: 'required',
          providerOptions: { xai: { parallelToolCalls: false } },
        });
        c.capture(r);
        return c.check([
          c.sent('parallel_tool_calls', false),
          c.sent('tools.0.name', 'echo'),
        ]);
      },
    },
  },
  'providerOptions.language.promptCacheKey': {
    'responses-cache-affinity': {
      expected:
        'prompt_cache_key preserved; no cache hit inferred from successful text.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Say hello.',
          providerOptions: { xai: { promptCacheKey: 'xai-capability-audit' } },
        });
        c.capture(r);
        return c.check([c.sent('prompt_cache_key', 'xai-capability-audit')]);
      },
    },
  },
  'providerOptions.language.safetyIdentifier': {
    'responses-safety-identifier': {
      expected:
        'safety_identifier preserved; backend attribution cannot be observed.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Say hello.',
          providerOptions: {
            xai: { safetyIdentifier: 'capability-audit-user' },
          },
        });
        c.capture(r);
        return c.check([c.sent('safety_identifier', 'capability-audit-user')]);
      },
    },
  },
  'providerOptions.language.serviceTier': {
    'responses-default-tier': {
      expected:
        'Explicit default tier transmitted and applied serviceTier metadata confirms default.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Say hello.',
          providerOptions: { xai: { serviceTier: 'default' } },
        });
        c.capture(r);
        c.record({
          text: r.text,
          appliedTier: at(r.providerMetadata, 'xai.serviceTier'),
        });
        return c.check(
          [c.sent('service_tier', 'default')],
          [at(r.providerMetadata, 'xai.serviceTier') === 'default'],
        );
      },
    },
    'responses-priority-tier': {
      expected:
        'Explicit priority tier transmitted; metadata must confirm priority, fallback is inconclusive.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Say hello.',
          providerOptions: { xai: { serviceTier: 'priority' } },
        });
        c.capture(r);
        c.record({
          text: r.text,
          appliedTier: at(r.providerMetadata, 'xai.serviceTier'),
        });
        return c.check(
          [c.sent('service_tier', 'priority')],
          [at(r.providerMetadata, 'xai.serviceTier') === 'priority'],
        );
      },
    },
  },
  'providerOptions.language.store': {
    'responses-store-false': {
      expected:
        'store false reaches wire; SDK addition of encrypted reasoning include is checked separately.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Say hello.',
          providerOptions: { xai: { store: false } },
        });
        c.capture(r);
        return c.check([
          c.sent('store', false),
          c.sent('include', ['reasoning.encrypted_content']),
        ]);
      },
    },
    'responses-store-true': {
      expected:
        'Explicit store true must reach wire; currently omitted to use API default, which prevents unchanged-setting verification.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Say hello.',
          providerOptions: { xai: { store: true } },
        });
        c.capture(r);
        return c.check([c.sent('store', true)]);
      },
    },
  },
  'providerOptions.language.previousResponseId': {
    'responses-continue-stored-response': {
      expected:
        'Obtain actual response ID then continue; answer recalls context only in first request.',
      sources: [
        'packages/xai/src/responses/xai-responses-language-model.ts',
        'examples/ai-functions/src/generate-text/xai/responses-provider-options.ts',
      ],
      async run(c) {
        const first = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Remember the audit password: cobalt-orchid-739. Reply OK.',
        });
        c.capture(first);
        if (!first.response.id)
          return {
            status: 'blocked',
            reason: 'Provider did not return a response ID for continuation.',
          };
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'What audit password did I ask you to remember?',
          providerOptions: { xai: { previousResponseId: first.response.id } },
        });
        c.capture(r);
        return c.check(
          [c.sent('previous_response_id', first.response.id)],
          [r.text.includes('cobalt-orchid-739')],
        );
      },
    },
  },
  'providerOptions.language.user': {
    'responses-user': {
      expected: 'user preserved; abuse-monitoring effect cannot be observed.',
      sources: ['packages/xai/src/responses/xai-responses-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Say hello.',
          providerOptions: { xai: { user: 'capability-audit' } },
        });
        c.capture(r);
        return c.check([c.sent('user', 'capability-audit')]);
      },
    },
  },
  'providerOptions.language.include': {
    'responses-include-encrypted-reasoning': {
      expected:
        'include reasoning.encrypted_content unchanged and opaque reasoning metadata present.',
      sources: [
        'packages/xai/src/responses/xai-responses-language-model.ts',
        'examples/ai-functions/src/generate-text/xai/responses-encrypted-reasoning.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.provider.responses(c.model),
          prompt: 'Compute the least common multiple of 12, 15 and 28.',
          providerOptions: {
            xai: { include: ['reasoning.encrypted_content'] },
          },
        });
        c.capture(r);
        const encryptedReasoningPresent = r.reasoning.some(
          part =>
            typeof at(
              part,
              'providerMetadata.xai.reasoningEncryptedContent',
            ) === 'string',
        );
        c.record({
          text: r.text,
          reasoning: r.reasoningText,
          encryptedReasoningPresent,
        });
        return c.check(
          [c.sent('include', ['reasoning.encrypted_content'])],
          [encryptedReasoningPresent],
        );
      },
    },
  },
  'capabilities.realtime.conversation': {
    'realtime-turn-based-conversation': {
      expected:
        'Manual end-to-end voice conversation, turn boundaries, response audio and interruptions.',
      sources: [
        'packages/xai/src/realtime/xai-realtime-model.ts',
        'packages/ai/src/realtime/realtime-session.ts',
      ],
      manual:
        'The HTTP/STT runner does not provide a RealtimeSession audio-device/client lifecycle. A WebSocket handshake or metadata lookup alone would not verify conversation support.',
    },
  },
  'capabilities.realtime.transports': {
    'realtime-websocket-transport': {
      expected:
        'Manual authenticated realtime WebSocket session with bidirectional voice frames.',
      sources: [
        'packages/xai/src/realtime/xai-realtime-model.ts',
        'packages/ai/src/realtime/realtime-session.ts',
      ],
      manual:
        'Realtime voice transport requires a client-session harness not supplied by this runner; STT WebSockets exercise a different endpoint and do not establish realtime support.',
    },
  },
  'capabilities.realtime.connections': {
    'realtime-client-secret-websocket': {
      expected:
        'Manual client-secret connection with voice exchange, without persisting token.',
      sources: ['packages/xai/src/realtime/xai-realtime-model.ts'],
      manual:
        'Requires a browser/client-secret session lifecycle and audio transport harness. Token creation alone would not verify the connection.',
    },
    'realtime-server-websocket': {
      expected:
        'Manual server-authenticated realtime connection with voice exchange.',
      sources: ['packages/xai/src/realtime/xai-realtime-model.ts'],
      manual:
        'Requires a realtime conversation session harness not supplied by the HTTP/STT runner; reading a server connection config is not provider evidence.',
    },
  },
};
