import { readFile } from 'node:fs/promises';
import { generateText, streamText, Output, tool, isStepCount } from 'ai';
import { google } from '@ai-sdk/google';
import { z } from 'zod/v4';
import {
  at,
  findValues,
  PrerequisiteError,
  type Context,
} from './observations';

export type Case = {
  expected: string;
  sources: string[];
  run: (c: Context) => Promise<void>;
  manual?: string;
  requires?: string;
  note?: string;
};

export async function fixture(name: string): Promise<Buffer> {
  return readFile(new URL(`../../../data/${name}`, import.meta.url));
}

// Every case owns its SDK call and settings. Helpers only read/record values.
// No catalog value is used as an eligibility gate.
export const capabilities: Record<string, Record<string, Case>> = {
  'capabilities.language.inputs.image': {
    'generate-inline-png': {
      expected:
        'The PNG reaches inlineData unchanged and the model recognizes a cat.',
      sources: [
        'packages/google/src/convert-to-google-messages.ts',
        'examples/ai-functions/src/generate-text/google/image.ts',
        'examples/ai-functions/data/comic-cat.png',
      ],
      async run(c) {
        const image = await fixture('comic-cat.png');
        const r = await generateText({
          model: c.model,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'What animal is depicted? Answer in one word.',
                },
                { type: 'image', image, mediaType: 'image/png' },
              ],
            },
          ],
        });
        c.capture(r);
        c.request(
          'PNG bytes unchanged',
          findValues(c.body, 'inlineData').some(
            v =>
              at(v, 'mimeType') === 'image/png' &&
              at(v, 'data') === image.toString('base64'),
          ),
        );
        c.behavior('Cat recognized', /\bcat\b/i.test(r.text));
      },
    },
  },
  'capabilities.language.inputs.audio': {
    'generate-inline-mp3': {
      expected:
        'Transcribes the Galileo/Jupiter recording, not an invented audio clip.',
      sources: [
        'packages/google/src/convert-to-google-messages.ts',
        'examples/ai-functions/src/generate-text/google/audio.ts',
        'examples/ai-functions/data/galileo.mp3',
        'packages/mistral/src/__fixtures__/mistral-transcription.json',
      ],
      async run(c) {
        const audio = await fixture('galileo.mp3');
        const r = await generateText({
          model: c.model,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'Transcribe this recording verbatim in English.',
                },
                { type: 'file', data: audio, mediaType: 'audio/mpeg' },
              ],
            },
          ],
        });
        c.capture(r);
        c.request(
          'MP3 bytes unchanged',
          findValues(c.body, 'inlineData').some(
            v =>
              at(v, 'mimeType') === 'audio/mpeg' &&
              at(v, 'data') === audio.toString('base64'),
          ),
        );
        c.behavior(
          'Recording content recognized',
          /Galileo/i.test(r.text) && /Jupiter/i.test(r.text),
        );
      },
    },
  },
  'capabilities.language.inputs.externalFileUrls': {
    'generate-https-png': {
      expected:
        'External HTTPS URI stays fileData, not SDK download/inline conversion; cat recognized.',
      sources: [
        'packages/google/src/google-provider.ts',
        'packages/google/src/convert-to-google-messages.ts',
        'examples/ai-functions/src/generate-text/google/image-url.ts',
      ],
      async run(c) {
        const url =
          'https://raw.githubusercontent.com/vercel/ai/2052b77ab22e6a6f86389752557e260db939d152/examples/ai-functions/data/comic-cat.png';
        const r = await generateText({
          model: c.model,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'What animal is depicted? Answer in one word.',
                },
                { type: 'file', mediaType: 'image/png', data: new URL(url) },
              ],
            },
          ],
        });
        c.capture(r);
        c.request(
          'External file URI unchanged',
          findValues(c.body, 'fileData').some(
            v => at(v, 'fileUri') === url && at(v, 'mimeType') === 'image/png',
          ),
        );
        c.behavior('Cat recognized', /\bcat\b/i.test(r.text));
      },
    },
  },
  'capabilities.language.objectGeneration': {
    'generate-native-json': {
      expected:
        'Native responseJsonSchema and application/json, with schema-valid value 7.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/generate-text/google/output-object.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          output: Output.object({ schema: z.object({ value: z.number() }) }),
          prompt: 'Return an object with value equal to 7.',
        });
        c.capture(r);
        c.request(
          'Native schema, no substitute tool',
          c.wire('generationConfig.responseMimeType') === 'application/json' &&
            c.wire(
              'generationConfig.responseJsonSchema.properties.value.type',
            ) === 'number' &&
            !findValues(c.body, 'functionDeclarations').length,
        );
        c.behavior(
          'Schema-valid seven',
          z.object({ value: z.literal(7) }).safeParse(r.output).success,
        );
      },
    },
    'stream-native-json': {
      expected:
        'Native JSON encoding plus text-delta events and assembled schema-valid output.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/stream-text/google/output-object.ts',
      ],
      async run(c) {
        const r = streamText({
          model: c.model,
          onError() {},
          output: Output.object({ schema: z.object({ value: z.number() }) }),
          prompt: 'Return an object with value equal to 7.',
        });
        let delta = false;
        for await (const event of r.stream) {
          if (event.type === 'error') throw event.error;
          if (event.type === 'text-delta') delta = true;
        }
        c.request(
          'Native schema unchanged',
          c.wire('generationConfig.responseMimeType') === 'application/json' &&
            c.wire(
              'generationConfig.responseJsonSchema.properties.value.type',
            ) === 'number',
        );
        c.behavior(
          'Streamed JSON satisfies schema',
          delta &&
            z.object({ value: z.literal(7) }).safeParse(await r.output).success,
        );
      },
    },
  },
  'capabilities.language.tools.usage': {
    'generate-function-call': {
      expected:
        'Forced function call has schema-valid input and deterministic local result.',
      sources: [
        'packages/google/src/google-prepare-tools.ts',
        'examples/ai-functions/src/generate-text/google/tool-call.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          tools: {
            echo: tool({
              inputSchema: z.object({ value: z.literal(7) }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          toolChoice: { type: 'tool', toolName: 'echo' },
          prompt: 'Call echo with value 7.',
        });
        c.capture(r);
        c.request(
          'Declaration and forced selection',
          findValues(c.body, 'functionDeclarations').some(
            v =>
              at(v, '0.name') === 'echo' &&
              at(v, '0.parametersJsonSchema.properties.value.const') === 7,
          ) &&
            c.wire(
              'toolConfig.functionCallingConfig.allowedFunctionNames.0',
            ) === 'echo',
        );
        c.behavior(
          'Validated call and result',
          r.toolCalls.some(
            v => z.object({ value: z.literal(7) }).safeParse(v.input).success,
          ) &&
            r.toolResults.some(
              v =>
                z.object({ value: z.literal(7) }).safeParse(v.output).success,
            ),
        );
      },
    },
  },
  'capabilities.language.tools.streaming': {
    'stream-function-call': {
      expected:
        'Tool input streaming events plus fully assembled schema-valid call.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/stream-text/google/function-call-id.ts',
      ],
      async run(c) {
        const r = streamText({
          model: c.model,
          onError() {},
          tools: {
            echo: tool({ inputSchema: z.object({ value: z.literal(7) }) }),
          },
          toolChoice: { type: 'tool', toolName: 'echo' },
          prompt: 'Call echo with value 7.',
        });
        const events: string[] = [];
        let valid = false;
        for await (const event of r.stream) {
          if (event.type === 'error') throw event.error;
          events.push(event.type);
          if (event.type === 'tool-call')
            valid = z
              .object({ value: z.literal(7) })
              .safeParse(event.input).success;
        }
        c.request(
          'Function schema and choice',
          findValues(c.body, 'functionDeclarations').some(
            v => at(v, '0.parametersJsonSchema.properties.value.const') === 7,
          ) &&
            c.wire(
              'toolConfig.functionCallingConfig.allowedFunctionNames.0',
            ) === 'echo',
        );
        c.behavior(
          'Streamed tool events and valid input',
          events.includes('tool-input-start') &&
            events.includes('tool-input-delta') &&
            events.includes('tool-input-end') &&
            valid,
        );
      },
    },
  },
  'capabilities.language.tools.providerTools': {
    'generate-code-execution': {
      expected: 'Native codeExecution runs and returns an execution result.',
      sources: [
        'packages/google/src/google-prepare-tools.ts',
        'packages/google/src/tool/code-execution.ts',
        'examples/ai-functions/src/generate-text/google/code-execution-tool-object.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          tools: { code_execution: google.tools.codeExecution({}) },
          prompt:
            'Use Python code execution to print the sum of integers from 1 to 100. Do not calculate without the tool.',
        });
        c.capture(r);
        c.request(
          'Native code execution sent',
          findValues(c.body, 'codeExecution').length === 1,
        );
        c.behavior(
          'Code executed',
          r.toolResults.some(v => /5050/.test(JSON.stringify(v.output))),
        );
      },
    },
  },
  'capabilities.language.tools.googleSearch': {
    'generate-search-grounding': {
      expected: 'Native googleSearch and grounded URL sources.',
      sources: [
        'packages/google/src/google-prepare-tools.ts',
        'examples/ai-functions/src/stream-text/google/grounding.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          tools: { google_search: google.tools.googleSearch({}) },
          prompt:
            'Search the web for the official Vercel AI SDK documentation. Give its title and cite the source.',
        });
        c.capture(r);
        c.request(
          'Native search sent',
          findValues(c.body, 'googleSearch').length === 1,
        );
        c.behavior(
          'Grounded source observed',
          // Google may return opaque grounding redirect URLs.
          r.sources.some(v => v.sourceType === 'url' && v.url.length > 0),
        );
      },
    },
  },
  'capabilities.language.tools.urlContext': {
    'generate-url-context': {
      expected:
        'Native urlContext and successful retrieval metadata for supplied URL.',
      sources: [
        'packages/google/src/google-prepare-tools.ts',
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/stream-text/google/url-context.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          tools: { url_context: google.tools.urlContext({}) },
          prompt:
            'Use URL context to read https://ai-sdk.dev/docs/introduction and summarize what the AI SDK is.',
        });
        c.capture(r);
        c.request(
          'Native URL context sent',
          findValues(c.body, 'urlContext').length === 1,
        );
        c.behavior(
          'Successful URL retrieval',
          findValues(r.providerMetadata, 'urlRetrievalStatus').some(
            v => v === 'URL_RETRIEVAL_STATUS_SUCCESS',
          ) && r.text.length > 0,
        );
      },
    },
  },
  'capabilities.language.tools.fileSearch': {
    'generate-file-search-store': {
      expected:
        'Native File Search retrieves grounding chunks from an operator-owned store.',
      requires: 'GOOGLE_AUDIT_FILE_SEARCH_STORE (populated File Search store)',
      sources: [
        'packages/google/src/tool/file-search.ts',
        'packages/google/src/google-prepare-tools.ts',
        'content/providers/01-ai-sdk-providers/15-google.mdx',
      ],
      async run(c) {
        const store = process.env.GOOGLE_AUDIT_FILE_SEARCH_STORE;
        if (!store)
          throw new PrerequisiteError(
            'Set GOOGLE_AUDIT_FILE_SEARCH_STORE to a populated store available to this model.',
          );
        const r = await generateText({
          model: c.model,
          tools: {
            file_search: google.tools.fileSearch({
              fileSearchStoreNames: [store],
            }),
          },
          prompt:
            'Search the supplied file store and summarize a document with citations.',
        });
        c.capture(r);
        c.request(
          'Store unchanged',
          findValues(c.body, 'fileSearch').some(
            v => at(v, 'fileSearchStoreNames.0') === store,
          ),
        );
        c.behavior(
          'Retrieved grounding chunks',
          findValues(r.providerMetadata, 'groundingChunks').some(
            v => Array.isArray(v) && v.length > 0,
          ),
        );
      },
    },
  },
  'capabilities.language.tools.mixed': {
    'generate-function-and-search': {
      expected: 'Function and native search coexist and both execute.',
      sources: [
        'packages/google/src/google-prepare-tools.ts',
        'examples/ai-functions/src/stream-text/google/tool-combination.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          tools: {
            echo: tool({
              inputSchema: z.object({ value: z.literal(7) }),
              execute: async ({ value }) => ({ value }),
            }),
            google_search: google.tools.googleSearch({}),
          },
          stopWhen: isStepCount(3),
          prompt:
            'First call echo with value 7, then search the web for the official Vercel AI SDK documentation and cite its URL. Use both tools.',
        });
        c.capture(r);
        c.request(
          'Both tools coexist in initial request',
          findValues(c.traces[0]?.request, 'googleSearch').length === 1 &&
            findValues(c.traces[0]?.request, 'functionDeclarations').some(
              v => at(v, '0.name') === 'echo',
            ),
        );
        c.behavior(
          'Function execution and grounding',
          r.steps.some(s =>
            s.toolResults.some(
              v =>
                v.toolName === 'echo' &&
                z.object({ value: z.literal(7) }).safeParse(v.output).success,
            ),
          ) && r.steps.some(s => s.sources.length > 0),
        );
      },
    },
  },
  'capabilities.language.tools.functionResponseParts': {
    'generate-image-function-response': {
      expected:
        'Image is nested inside functionResponse.parts and the next turn recognizes the cat.',
      sources: [
        'packages/google/src/convert-to-google-messages.ts',
        'examples/ai-functions/src/stream-text/google/image-tool-result-base64.ts',
        'examples/ai-functions/data/comic-cat.png',
      ],
      async run(c) {
        const image = await fixture('comic-cat.png');
        const r = await generateText({
          model: c.model,
          tools: {
            readImage: tool({
              inputSchema: z.object({}),
              execute: async () => ({ image: image.toString('base64') }),
              toModelOutput: ({ output }) => ({
                type: 'content',
                value: [
                  {
                    type: 'file',
                    mediaType: 'image/png',
                    data: { type: 'data', data: output.image },
                  },
                ],
              }),
            }),
          },
          stopWhen: isStepCount(2),
          prompt:
            'Call readImage, then identify the animal in that image in one word.',
        });
        c.capture(r);
        c.request(
          'Image tool declared',
          findValues(c.traces[0]?.request, 'functionDeclarations').some(
            v => at(v, '0.name') === 'readImage',
          ),
        );
        if (c.traces.length < 2 || !r.steps[0]?.toolResults.length) {
          c.behavior('No completed image tool response round', false);
          return;
        }
        c.request(
          'Image stays in function response',
          c.traces
            .slice(1)
            .some(t =>
              findValues(t.request, 'functionResponse').some(v =>
                findValues(v, 'inlineData').some(
                  p => at(p, 'data') === image.toString('base64'),
                ),
              ),
            ),
        );
        c.behavior(
          'Image from tool understood',
          r.steps.some(s => s.toolResults.length > 0) &&
            /\bcat\b/i.test(r.text),
        );
      },
    },
    'generate-csv-function-response': {
      expected:
        'CSV file remains in functionResponse.parts; model reads January revenue from the file.',
      sources: [
        'packages/google/src/convert-to-google-messages.ts',
        'examples/ai-functions/src/generate-text/google/pdf-tool-results-base64.ts',
        'examples/ai-functions/data/sample.csv',
      ],
      async run(c) {
        const csv = await fixture('sample.csv');
        const r = await generateText({
          model: c.model,
          tools: {
            readTable: tool({
              inputSchema: z.object({}),
              execute: async () => ({ data: csv.toString('base64') }),
              toModelOutput: ({ output }) => ({
                type: 'content',
                value: [
                  {
                    type: 'file',
                    mediaType: 'text/csv',
                    data: { type: 'data', data: output.data },
                  },
                ],
              }),
            }),
          },
          stopWhen: isStepCount(2),
          prompt:
            'Call readTable, then report January revenue from the table. Return just the number.',
        });
        c.capture(r);
        c.request(
          'Table tool declared',
          findValues(c.traces[0]?.request, 'functionDeclarations').some(
            v => at(v, '0.name') === 'readTable',
          ),
        );
        if (c.traces.length < 2 || !r.steps[0]?.toolResults.length) {
          c.behavior('No completed table tool response round', false);
          return;
        }
        c.request(
          'CSV stays inside function response',
          c.traces
            .slice(1)
            .some(t =>
              findValues(t.request, 'functionResponse').some(v =>
                findValues(v, 'inlineData').some(
                  p =>
                    at(p, 'mimeType') === 'text/csv' &&
                    at(p, 'data') === csv.toString('base64'),
                ),
              ),
            ),
        );
        c.behavior(
          'File content understood',
          r.steps.some(s => s.toolResults.length > 0) && /12,?500/.test(r.text),
        );
      },
    },
  },
  'capabilities.language.tools.thoughtSignatures': {
    'generate-replay-real-signature': {
      expected:
        'An actual returned thought signature is replayed unchanged; no fabricated signature.',
      sources: [
        'packages/google/src/convert-to-google-messages.ts',
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/stream-text/google/reasoning-with-tools.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          tools: {
            echo: tool({
              inputSchema: z.object({ value: z.literal(7) }),
              execute: async ({ value }) => ({ value }),
            }),
          },
          providerOptions: {
            google: { thinkingConfig: { includeThoughts: true } },
          },
          stopWhen: isStepCount(2),
          prompt: 'Call echo with value 7, then report its result.',
        });
        c.capture(r);
        const signature = findValues(
          r.steps[0]?.content,
          'thoughtSignature',
        ).find(v => typeof v === 'string' && v.length > 0);
        c.request(
          'Thought output requested',
          at(
            c.traces[0]?.request,
            'generationConfig.thinkingConfig.includeThoughts',
          ) === true,
        );
        if (typeof signature !== 'string') {
          c.behavior(
            'Provider did not return an observable thought signature',
            false,
          );
          return;
        }
        c.request(
          'Real signature replayed',
          typeof signature === 'string' &&
            c.traces
              .slice(1)
              .some(t =>
                findValues(t.request, 'thoughtSignature').includes(signature),
              ),
        );
        c.behavior(
          'Replay completed with valid tool result',
          r.steps.length === 2 &&
            r.steps[0].toolResults.some(
              v =>
                z.object({ value: z.literal(7) }).safeParse(v.output).success,
            ) &&
            /7/.test(r.text),
        );
      },
    },
  },
  'capabilities.language.reasoning.support': {
    'generate-thought-content': {
      expected:
        'includeThoughts reaches the API and reasoning content is returned.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/stream-text/google/reasoning.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: { thinkingConfig: { includeThoughts: true } },
          },
          prompt: 'Prove that the square root of 2 is irrational.',
        });
        c.capture(r);
        c.request(
          'Thought output requested',
          c.wire('generationConfig.thinkingConfig.includeThoughts') === true,
        );
        c.behavior('Reasoning emitted', (r.reasoningText?.length ?? 0) > 0);
      },
    },
    'stream-thought-content': {
      expected: 'Reasoning stream events and nonempty reasoning deltas.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/stream-text/google/reasoning.ts',
      ],
      async run(c) {
        const r = streamText({
          model: c.model,
          onError() {},
          providerOptions: {
            google: { thinkingConfig: { includeThoughts: true } },
          },
          prompt: 'Prove that the square root of 2 is irrational.',
        });
        let start = false;
        let delta = false;
        let end = false;
        for await (const event of r.stream) {
          if (event.type === 'error') throw event.error;
          if (event.type === 'reasoning-start') start = true;
          if (event.type === 'reasoning-delta' && event.text.length > 0)
            delta = true;
          if (event.type === 'reasoning-end') end = true;
        }
        c.request(
          'Thought output requested',
          c.wire('generationConfig.thinkingConfig.includeThoughts') === true,
        );
        c.behavior('Reasoning stream events', start && delta && end);
      },
    },
  },
  'capabilities.language.reasoning.efforts': {
    minimal: {
      expected:
        'Explicit minimal thinkingLevel is accepted unchanged (not proof of effort effect).',
      sources: [
        'packages/google/src/google-language-model-options.ts',
        'packages/google/src/google-language-model.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: { thinkingConfig: { thinkingLevel: 'minimal' } },
          },
          prompt: 'What is 2+2?',
        });
        c.capture(r);
        c.request(
          'minimal level unchanged',
          c.wire('generationConfig.thinkingConfig.thinkingLevel') === 'minimal',
        );
      },
    },
    low: {
      expected: 'Explicit low thinkingLevel is accepted unchanged.',
      sources: [
        'packages/google/src/google-language-model-options.ts',
        'packages/google/src/google-language-model.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: { thinkingConfig: { thinkingLevel: 'low' } },
          },
          prompt: 'What is 2+2?',
        });
        c.capture(r);
        c.request(
          'low level unchanged',
          c.wire('generationConfig.thinkingConfig.thinkingLevel') === 'low',
        );
      },
    },
    medium: {
      expected: 'Explicit medium thinkingLevel is accepted unchanged.',
      sources: [
        'packages/google/src/google-language-model-options.ts',
        'packages/google/src/google-language-model.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: { thinkingConfig: { thinkingLevel: 'medium' } },
          },
          prompt: 'What is 2+2?',
        });
        c.capture(r);
        c.request(
          'medium level unchanged',
          c.wire('generationConfig.thinkingConfig.thinkingLevel') === 'medium',
        );
      },
    },
    high: {
      expected: 'Explicit high thinkingLevel is accepted unchanged.',
      sources: [
        'packages/google/src/google-language-model-options.ts',
        'packages/google/src/google-language-model.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: { thinkingConfig: { thinkingLevel: 'high' } },
          },
          prompt: 'What is 2+2?',
        });
        c.capture(r);
        c.request(
          'high level unchanged',
          c.wire('generationConfig.thinkingConfig.thinkingLevel') === 'high',
        );
      },
    },
    xhigh: {
      expected:
        'Explicit xhigh thinkingLevel is accepted unchanged; runs even when not advertised.',
      sources: [
        'packages/google/src/google-language-model-options.ts',
        'packages/google/src/google-language-model.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: { thinkingConfig: { thinkingLevel: 'xhigh' } },
          },
          prompt: 'What is 2+2?',
        });
        c.capture(r);
        c.request(
          'xhigh level unchanged',
          c.wire('generationConfig.thinkingConfig.thinkingLevel') === 'xhigh',
        );
      },
    },
  },
  'capabilities.language.reasoning.minBudget': {
    'generate-minimum-budget': {
      expected:
        'Catalog minimum budget is transmitted unchanged; acceptance only.',
      sources: [
        'packages/google/src/google-model-catalog.ts',
        'packages/google/src/google-language-model.ts',
      ],
      async run(c) {
        if (typeof c.expected !== 'number')
          throw new Error('Catalog minimum is not numeric.');
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: { thinkingConfig: { thinkingBudget: c.expected } },
          },
          prompt: 'What is 2+2?',
        });
        c.capture(r);
        c.request(
          'Exact minimum budget',
          c.wire('generationConfig.thinkingConfig.thinkingBudget') ===
            c.expected,
        );
      },
    },
  },
  'capabilities.language.reasoning.maxBudget': {
    'generate-maximum-budget': {
      expected:
        'Catalog maximum budget is transmitted unchanged; acceptance only.',
      sources: [
        'packages/google/src/google-model-catalog.ts',
        'packages/google/src/google-language-model.ts',
      ],
      async run(c) {
        if (typeof c.expected !== 'number')
          throw new Error('Catalog maximum is not numeric.');
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: { thinkingConfig: { thinkingBudget: c.expected } },
          },
          prompt: 'What is 2+2?',
        });
        c.capture(r);
        c.request(
          'Exact maximum budget',
          c.wire('generationConfig.thinkingConfig.thinkingBudget') ===
            c.expected,
        );
      },
    },
  },
  'capabilities.language.sampling.temperature': {
    'generate-temperature-default-reasoning': {
      expected: 'Temperature 0.2 is accepted unchanged with default reasoning.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'content/providers/01-ai-sdk-providers/15-google.mdx',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          temperature: 0.2,
          prompt: 'Name a primary color.',
        });
        c.capture(r);
        c.request(
          'Exact temperature',
          c.wire('generationConfig.temperature') === 0.2,
        );
      },
    },
    'generate-temperature-thinking-off': {
      expected:
        'Temperature is accepted with an explicit zero thinking budget; independent combination.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'packages/google/src/google-language-model-options.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          temperature: 0.2,
          providerOptions: {
            google: { thinkingConfig: { thinkingBudget: 0 } },
          },
          prompt: 'Name a primary color.',
        });
        c.capture(r);
        c.request(
          'Exact temperature and zero budget',
          c.wire('generationConfig.temperature') === 0.2 &&
            c.wire('generationConfig.thinkingConfig.thinkingBudget') === 0,
        );
      },
    },
    'generate-temperature-thinking-on': {
      expected:
        'Temperature is accepted with an explicit nonzero thinking budget.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'packages/google/src/google-language-model-options.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          temperature: 0.2,
          providerOptions: {
            google: { thinkingConfig: { thinkingBudget: 1024 } },
          },
          prompt: 'Name a primary color.',
        });
        c.capture(r);
        c.request(
          'Exact temperature and budget',
          c.wire('generationConfig.temperature') === 0.2 &&
            c.wire('generationConfig.thinkingConfig.thinkingBudget') === 1024,
        );
      },
    },
  },
  'capabilities.language.sampling.topP': {
    'generate-top-p': {
      expected:
        'topP 0.8 accepted unchanged; distribution effect needs review.',
      sources: ['packages/google/src/google-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.model,
          topP: 0.8,
          prompt: 'Name a primary color.',
        });
        c.capture(r);
        c.request('Exact topP', c.wire('generationConfig.topP') === 0.8);
      },
    },
    'generate-top-p-thinking-off': {
      expected: 'topP and explicit zero thinking budget accepted unchanged.',
      sources: ['packages/google/src/google-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.model,
          topP: 0.8,
          providerOptions: {
            google: { thinkingConfig: { thinkingBudget: 0 } },
          },
          prompt: 'Name a primary color.',
        });
        c.capture(r);
        c.request(
          'Exact topP and zero budget',
          c.wire('generationConfig.topP') === 0.8 &&
            c.wire('generationConfig.thinkingConfig.thinkingBudget') === 0,
        );
      },
    },
    'generate-top-p-thinking-on': {
      expected: 'topP and explicit nonzero thinking budget accepted unchanged.',
      sources: ['packages/google/src/google-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.model,
          topP: 0.8,
          providerOptions: {
            google: { thinkingConfig: { thinkingBudget: 1024 } },
          },
          prompt: 'Name a primary color.',
        });
        c.capture(r);
        c.request(
          'Exact topP and thinking budget',
          c.wire('generationConfig.topP') === 0.8 &&
            c.wire('generationConfig.thinkingConfig.thinkingBudget') === 1024,
        );
      },
    },
  },
  'capabilities.language.sampling.topK': {
    'generate-top-k': {
      expected: 'topK 8 accepted unchanged; distribution effect needs review.',
      sources: ['packages/google/src/google-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.model,
          topK: 8,
          prompt: 'Name a primary color.',
        });
        c.capture(r);
        c.request('Exact topK', c.wire('generationConfig.topK') === 8);
      },
    },
    'generate-top-k-thinking-off': {
      expected: 'topK and explicit zero thinking budget accepted unchanged.',
      sources: ['packages/google/src/google-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.model,
          topK: 8,
          providerOptions: {
            google: { thinkingConfig: { thinkingBudget: 0 } },
          },
          prompt: 'Name a primary color.',
        });
        c.capture(r);
        c.request(
          'Exact topK and zero budget',
          c.wire('generationConfig.topK') === 8 &&
            c.wire('generationConfig.thinkingConfig.thinkingBudget') === 0,
        );
      },
    },
    'generate-top-k-thinking-on': {
      expected: 'topK and explicit nonzero thinking budget accepted unchanged.',
      sources: ['packages/google/src/google-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.model,
          topK: 8,
          providerOptions: {
            google: { thinkingConfig: { thinkingBudget: 1024 } },
          },
          prompt: 'Name a primary color.',
        });
        c.capture(r);
        c.request(
          'Exact topK and thinking budget',
          c.wire('generationConfig.topK') === 8 &&
            c.wire('generationConfig.thinkingConfig.thinkingBudget') === 1024,
        );
      },
    },
  },
  'capabilities.language.sampling.logprobs': {
    'no-public-logprobs-option': {
      expected: 'Manual review of absent public SDK surface.',
      sources: [
        'packages/google/src/google-language-model-options.ts',
        'packages/google/src/google-language-model.ts',
      ],
      manual:
        'The Google language provider has no public logprobs request option or token logprob output. Cannot probe this through a public SDK call.',
      async run() {},
    },
  },
  'capabilities.language.sampling.penalties': {
    'generate-presence-penalty': {
      expected:
        'presencePenalty 0.2 accepted unchanged; not proof of distribution effect.',
      sources: ['packages/google/src/google-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.model,
          presencePenalty: 0.2,
          prompt: 'Write a sentence about color.',
        });
        c.capture(r);
        c.request(
          'Exact presence penalty',
          c.wire('generationConfig.presencePenalty') === 0.2,
        );
      },
    },
    'generate-frequency-penalty': {
      expected:
        'frequencyPenalty 0.2 accepted unchanged; independent from presence penalty.',
      sources: ['packages/google/src/google-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.model,
          frequencyPenalty: 0.2,
          prompt: 'Write a sentence about color.',
        });
        c.capture(r);
        c.request(
          'Exact frequency penalty',
          c.wire('generationConfig.frequencyPenalty') === 0.2,
        );
      },
    },
    'generate-presence-penalty-thinking-off': {
      expected:
        'Presence penalty with explicit zero thinking budget accepted unchanged.',
      sources: ['packages/google/src/google-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.model,
          presencePenalty: 0.2,
          providerOptions: {
            google: { thinkingConfig: { thinkingBudget: 0 } },
          },
          prompt: 'Write a sentence about color.',
        });
        c.capture(r);
        c.request(
          'Exact presence penalty and zero budget',
          c.wire('generationConfig.presencePenalty') === 0.2 &&
            c.wire('generationConfig.thinkingConfig.thinkingBudget') === 0,
        );
      },
    },
    'generate-presence-penalty-thinking-on': {
      expected:
        'Presence penalty with explicit nonzero thinking budget accepted unchanged.',
      sources: ['packages/google/src/google-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.model,
          presencePenalty: 0.2,
          providerOptions: {
            google: { thinkingConfig: { thinkingBudget: 1024 } },
          },
          prompt: 'Write a sentence about color.',
        });
        c.capture(r);
        c.request(
          'Exact presence penalty and thinking budget',
          c.wire('generationConfig.presencePenalty') === 0.2 &&
            c.wire('generationConfig.thinkingConfig.thinkingBudget') === 1024,
        );
      },
    },
    'generate-frequency-penalty-thinking-off': {
      expected:
        'Frequency penalty with explicit zero thinking budget accepted unchanged.',
      sources: ['packages/google/src/google-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.model,
          frequencyPenalty: 0.2,
          providerOptions: {
            google: { thinkingConfig: { thinkingBudget: 0 } },
          },
          prompt: 'Write a sentence about color.',
        });
        c.capture(r);
        c.request(
          'Exact frequency penalty and zero budget',
          c.wire('generationConfig.frequencyPenalty') === 0.2 &&
            c.wire('generationConfig.thinkingConfig.thinkingBudget') === 0,
        );
      },
    },
    'generate-frequency-penalty-thinking-on': {
      expected:
        'Frequency penalty with explicit nonzero thinking budget accepted unchanged.',
      sources: ['packages/google/src/google-language-model.ts'],
      async run(c) {
        const r = await generateText({
          model: c.model,
          frequencyPenalty: 0.2,
          providerOptions: {
            google: { thinkingConfig: { thinkingBudget: 1024 } },
          },
          prompt: 'Write a sentence about color.',
        });
        c.capture(r);
        c.request(
          'Exact frequency penalty and thinking budget',
          c.wire('generationConfig.frequencyPenalty') === 0.2 &&
            c.wire('generationConfig.thinkingConfig.thinkingBudget') === 1024,
        );
      },
    },
  },
  'capabilities.language.structuredOutput.withFunctionTools': {
    'generate-native-json-auto-tools': {
      expected:
        'Native JSON schema coexists with function declarations (no synthetic JSON tool).',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/generate-text/google/output-object.ts',
        'packages/google/src/google-language-model.test.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          output: Output.object({ schema: z.object({ value: z.number() }) }),
          tools: {
            echo: tool({ inputSchema: z.object({ value: z.number() }) }),
          },
          toolChoice: 'auto',
          prompt: 'Do not call echo. Return JSON with value equal to 7.',
        });
        c.capture(r);
        c.request(
          'Native schema with function tools',
          c.wire(
            'generationConfig.responseJsonSchema.properties.value.type',
          ) === 'number' &&
            findValues(c.body, 'functionDeclarations').some(
              v =>
                Array.isArray(v) &&
                v.length === 1 &&
                at(v, '0.name') === 'echo',
            ),
        );
        c.behavior(
          'Schema-valid output',
          z.object({ value: z.literal(7) }).safeParse(r.output).success,
        );
      },
    },
  },
  'providerOptions.language.responseModalities': {
    'generate-text-modality': {
      expected: 'TEXT modality accepted unchanged with text output.',
      sources: [
        'packages/google/src/google-language-model-options.ts',
        'packages/google/src/google-language-model.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: { google: { responseModalities: ['TEXT'] } },
          prompt: 'Say hello.',
        });
        c.capture(r);
        c.request(
          'TEXT unchanged',
          JSON.stringify(c.wire('generationConfig.responseModalities')) ===
            '["TEXT"]',
        );
        c.behavior('Text output', r.text.length > 0 && r.files.length === 0);
      },
    },
    'generate-image-modality': {
      expected: 'IMAGE response modality produces actual image data.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/generate-text/google/image-output.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: { google: { responseModalities: ['IMAGE'] } },
          prompt: 'Generate a simple red square on a white background.',
        });
        c.capture(r);
        c.request(
          'IMAGE unchanged',
          JSON.stringify(c.wire('generationConfig.responseModalities')) ===
            '["IMAGE"]',
        );
        c.behavior(
          'Image returned',
          r.files.some(
            f => f.mediaType.startsWith('image/') && f.uint8Array.length > 0,
          ),
        );
      },
    },
    'generate-text-and-image-modalities': {
      expected:
        'Combined TEXT and IMAGE modalities produce a decodable image; independent from IMAGE-only.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/generate-text/google/image-output.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: { responseModalities: ['TEXT', 'IMAGE'] },
          },
          prompt:
            'Generate a red square on a white background and briefly describe it.',
        });
        c.capture(r);
        c.request(
          'Combined modalities unchanged',
          JSON.stringify(c.wire('generationConfig.responseModalities')) ===
            '["TEXT","IMAGE"]',
        );
        const image = r.files.find(f => f.mediaType.startsWith('image/'));
        const sharp = (await import('sharp')).default;
        const metadata = image
          ? await sharp(image.uint8Array).metadata()
          : undefined;
        c.behavior(
          'Decodable image output',
          !!metadata?.width && !!metadata.height,
        );
      },
    },
    'stream-audio-modality': {
      expected:
        'AUDIO response modality produces file events and nonempty audio.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/stream-text/google/audio-output.ts',
      ],
      async run(c) {
        const r = streamText({
          model: c.model,
          onError() {},
          providerOptions: { google: { responseModalities: ['AUDIO'] } },
          prompt: 'Say hello in a friendly voice.',
        });
        let audio = false;
        for await (const event of r.stream) {
          if (event.type === 'error') throw event.error;
          if (event.type === 'file')
            audio =
              event.file.mediaType.startsWith('audio/') &&
              event.file.uint8Array.length > 0;
        }
        c.request(
          'AUDIO unchanged',
          JSON.stringify(c.wire('generationConfig.responseModalities')) ===
            '["AUDIO"]',
        );
        c.behavior('Audio file event', audio);
      },
    },
  },
  'providerOptions.language.thinkingConfig': {
    'generate-budget-and-thoughts': {
      expected:
        'Explicit thinkingBudget and includeThoughts accepted unchanged; reasoning visible.',
      sources: [
        'packages/google/src/google-language-model-options.ts',
        'examples/ai-functions/src/stream-text/google/reasoning.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: {
              thinkingConfig: { thinkingBudget: 1024, includeThoughts: true },
            },
          },
          prompt: 'Prove that sqrt(2) is irrational.',
        });
        c.capture(r);
        c.request(
          'Budget and thoughts unchanged',
          c.wire('generationConfig.thinkingConfig.thinkingBudget') === 1024 &&
            c.wire('generationConfig.thinkingConfig.includeThoughts') === true,
        );
        c.behavior('Reasoning visible', (r.reasoningText?.length ?? 0) > 0);
      },
    },
    'generate-level-and-thoughts': {
      expected:
        'Explicit thinkingLevel and includeThoughts accepted unchanged; reasoning visible.',
      sources: [
        'packages/google/src/google-language-model-options.ts',
        'examples/ai-functions/src/stream-text/google/reasoning.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: {
              thinkingConfig: { thinkingLevel: 'high', includeThoughts: true },
            },
          },
          prompt: 'Prove that sqrt(2) is irrational.',
        });
        c.capture(r);
        c.request(
          'Level and thoughts unchanged',
          c.wire('generationConfig.thinkingConfig.thinkingLevel') === 'high' &&
            c.wire('generationConfig.thinkingConfig.includeThoughts') === true,
        );
        c.behavior('Reasoning visible', (r.reasoningText?.length ?? 0) > 0);
      },
    },
    'generate-disable-budget': {
      expected:
        'Explicit zero budget accepted unchanged; absence of thoughts alone does not prove disabled thinking.',
      sources: [
        'packages/google/src/google-language-model-options.ts',
        'packages/google/src/google-language-model.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: { thinkingConfig: { thinkingBudget: 0 } },
          },
          prompt: 'What is 2+2?',
        });
        c.capture(r);
        c.request(
          'Zero budget unchanged',
          c.wire('generationConfig.thinkingConfig.thinkingBudget') === 0,
        );
      },
    },
    'generate-hide-thoughts': {
      expected:
        'includeThoughts false accepted unchanged; absence of thoughts does not prove a causal effect.',
      sources: [
        'packages/google/src/google-language-model-options.ts',
        'packages/google/src/google-language-model.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: { thinkingConfig: { includeThoughts: false } },
          },
          prompt: 'What is 2+2?',
        });
        c.capture(r);
        c.request(
          'False includeThoughts unchanged',
          c.wire('generationConfig.thinkingConfig.includeThoughts') === false,
        );
      },
    },
  },
  'providerOptions.language.cachedContent': {
    'generate-existing-cache': {
      expected:
        'A real cache name is accepted unchanged; cache effect needs operator review.',
      requires:
        'GOOGLE_AUDIT_CACHED_CONTENT (compatible existing cachedContents resource)',
      sources: [
        'content/providers/01-ai-sdk-providers/15-google.mdx',
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/stream-text/google/caching.ts',
      ],
      async run(c) {
        const cache = process.env.GOOGLE_AUDIT_CACHED_CONTENT;
        if (!cache)
          throw new PrerequisiteError(
            'Set GOOGLE_AUDIT_CACHED_CONTENT to an existing cache compatible with this model.',
          );
        const r = await generateText({
          model: c.model,
          providerOptions: { google: { cachedContent: cache } },
          prompt: 'Summarize the cached context in one sentence.',
        });
        c.capture(r);
        c.request('Cache name unchanged', c.wire('cachedContent') === cache);
      },
    },
  },
  'providerOptions.language.structuredOutputs': {
    'generate-schema-enabled': {
      expected: 'structuredOutputs true sends native schema; output validates.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'content/providers/01-ai-sdk-providers/15-google.mdx',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: { google: { structuredOutputs: true } },
          output: Output.object({ schema: z.object({ value: z.number() }) }),
          prompt: 'Return JSON with value 7.',
        });
        c.capture(r);
        c.request(
          'Schema present with JSON MIME',
          c.wire('generationConfig.responseMimeType') === 'application/json' &&
            c.wire(
              'generationConfig.responseJsonSchema.properties.value.type',
            ) === 'number',
        );
        c.behavior(
          'Valid structured output',
          z.object({ value: z.literal(7) }).safeParse(r.output).success,
        );
      },
    },
    'generate-schema-disabled': {
      expected:
        'structuredOutputs false omits schema but retains JSON MIME; returned JSON validates.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'content/providers/01-ai-sdk-providers/15-google.mdx',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: { google: { structuredOutputs: false } },
          output: Output.object({ schema: z.object({ value: z.number() }) }),
          prompt: 'Return JSON with value 7.',
        });
        c.capture(r);
        c.request(
          'Schema absent but JSON MIME retained',
          c.wire('generationConfig.responseMimeType') === 'application/json' &&
            c.wire('generationConfig.responseJsonSchema') === undefined,
        );
        c.behavior(
          'Valid JSON output',
          z.object({ value: z.literal(7) }).safeParse(r.output).success,
        );
      },
    },
  },
  'providerOptions.language.safetySettings': {
    'generate-explicit-safety-category': {
      expected:
        'Exact safety category/threshold accepted; benign prompt cannot prove safety enforcement.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'content/providers/01-ai-sdk-providers/15-google.mdx',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: {
              safetySettings: [
                {
                  category: 'HARM_CATEGORY_HARASSMENT',
                  threshold: 'BLOCK_ONLY_HIGH',
                },
              ],
            },
          },
          prompt: 'Say hello.',
        });
        c.capture(r);
        c.request(
          'Exact safety settings',
          JSON.stringify(c.wire('safetySettings')) ===
            '[{"category":"HARM_CATEGORY_HARASSMENT","threshold":"BLOCK_ONLY_HIGH"}]',
        );
      },
    },
  },
  'providerOptions.language.threshold': {
    'generate-default-safety-threshold': {
      expected:
        'Standalone threshold expands to all four configurable safety categories.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'content/providers/01-ai-sdk-providers/15-google.mdx',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: { google: { threshold: 'BLOCK_ONLY_HIGH' } },
          prompt: 'Say hello.',
        });
        c.capture(r);
        const settings = c.wire('safetySettings');
        c.request(
          'All safety categories unchanged',
          Array.isArray(settings) &&
            settings.length === 4 &&
            [
              'HARM_CATEGORY_HATE_SPEECH',
              'HARM_CATEGORY_DANGEROUS_CONTENT',
              'HARM_CATEGORY_HARASSMENT',
              'HARM_CATEGORY_SEXUALLY_EXPLICIT',
            ].every(category =>
              settings.some(
                s =>
                  at(s, 'category') === category &&
                  at(s, 'threshold') === 'BLOCK_ONLY_HIGH',
              ),
            ),
        );
      },
    },
  },
  'providerOptions.language.audioTimestamp': {
    'generate-audio-timestamps': {
      expected:
        'audioTimestamp true with actual MP3 accepted; timestamp accuracy needs review.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/generate-text/google/audio.ts',
        'examples/ai-functions/data/galileo.mp3',
      ],
      async run(c) {
        const audio = await fixture('galileo.mp3');
        const r = await generateText({
          model: c.model,
          providerOptions: { google: { audioTimestamp: true } },
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'Transcribe this recording with timestamps for each sentence.',
                },
                { type: 'file', mediaType: 'audio/mpeg', data: audio },
              ],
            },
          ],
        });
        c.capture(r);
        c.request(
          'Timestamp setting and MP3 unchanged',
          c.wire('generationConfig.audioTimestamp') === true &&
            findValues(c.body, 'inlineData').some(
              v => at(v, 'data') === audio.toString('base64'),
            ),
        );
      },
    },
  },
  'providerOptions.language.labels': {
    'vertex-billing-labels': {
      expected: 'Manual Vertex billing review.',
      sources: [
        'packages/google/src/google-language-model-options.ts',
        'packages/google/src/google-model-catalog.ts',
      ],
      manual:
        'Billing labels are Vertex-only; @ai-sdk/google uses Gemini API credentials and cannot verify Vertex billing reports.',
      async run() {},
    },
  },
  'providerOptions.language.mediaResolution': {
    'generate-low-resolution-image-input': {
      expected:
        'MEDIA_RESOLUTION_LOW accepted with actual image bytes; internal resolution effect needs review.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/generate-text/google/image.ts',
        'examples/ai-functions/data/comic-cat.png',
      ],
      async run(c) {
        const image = await fixture('comic-cat.png');
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: { mediaResolution: 'MEDIA_RESOLUTION_LOW' },
          },
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: 'Describe the image.' },
                { type: 'image', image, mediaType: 'image/png' },
              ],
            },
          ],
        });
        c.capture(r);
        c.request(
          'Resolution and image unchanged',
          c.wire('generationConfig.mediaResolution') ===
            'MEDIA_RESOLUTION_LOW' &&
            findValues(c.body, 'inlineData').some(
              v => at(v, 'data') === image.toString('base64'),
            ),
        );
      },
    },
  },
  'providerOptions.language.imageConfig': {
    'generate-aspect-ratio': {
      expected: '1:1 aspect ratio produces a decodable square image.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/generate-text/google/image-size.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: {
              responseModalities: ['TEXT', 'IMAGE'],
              imageConfig: { aspectRatio: '1:1' },
            },
          },
          prompt: 'Generate a red square on a white background.',
        });
        c.capture(r);
        c.request(
          'Exact image configuration',
          c.wire('generationConfig.imageConfig.aspectRatio') === '1:1' &&
            JSON.stringify(c.wire('generationConfig.responseModalities')) ===
              '["TEXT","IMAGE"]',
        );
        const file = r.files.find(f => f.mediaType.startsWith('image/'));
        const sharp = (await import('sharp')).default;
        const metadata = file
          ? await sharp(file.uint8Array).metadata()
          : undefined;
        c.behavior(
          'Decoded square image',
          !!metadata?.width && metadata.width === metadata.height,
        );
      },
    },
    'generate-image-size': {
      expected:
        '1K image size accepted unchanged; exact dimension effects need operator review.',
      sources: [
        'packages/google/src/google-language-model-options.ts',
        'examples/ai-functions/src/generate-text/google/image-size.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: {
            google: {
              responseModalities: ['TEXT', 'IMAGE'],
              imageConfig: { imageSize: '1K' },
            },
          },
          prompt: 'Generate a red square on white.',
        });
        c.capture(r);
        c.request(
          'Exact image size',
          c.wire('generationConfig.imageConfig.imageSize') === '1K' &&
            JSON.stringify(c.wire('generationConfig.responseModalities')) ===
              '["TEXT","IMAGE"]',
        );
      },
    },
  },
  'providerOptions.language.retrievalConfig': {
    'generate-grounding-location': {
      expected:
        'latLng reaches grounding toolConfig unchanged; localization effect needs review.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'content/providers/01-ai-sdk-providers/15-google.mdx',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          tools: { google_search: google.tools.googleSearch({}) },
          providerOptions: {
            google: {
              retrievalConfig: {
                latLng: { latitude: 34.090199, longitude: -117.881081 },
              },
            },
          },
          prompt: 'Search for parks near this location.',
        });
        c.capture(r);
        c.request(
          'Exact location and native grounding',
          c.wire('toolConfig.retrievalConfig.latLng.latitude') === 34.090199 &&
            c.wire('toolConfig.retrievalConfig.latLng.longitude') ===
              -117.881081 &&
            findValues(c.body, 'googleSearch').length === 1,
        );
      },
    },
  },
  'providerOptions.language.streamFunctionCallArguments': {
    'vertex-partial-arguments': {
      expected: 'Manual Vertex streaming transport check.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/stream-text/google/vertex-stream-function-call-args.ts',
      ],
      manual:
        'Incremental partialArgs are Vertex-only. @ai-sdk/google explicitly ignores this setting on the Gemini API; this audit does not substitute @ai-sdk/google-vertex.',
      async run() {},
    },
  },
  'providerOptions.language.serviceTier': {
    standard: {
      expected:
        'Gemini standard tier accepted unchanged; actual scheduling cannot be independently verified.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/stream-text/google/service-tier.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: { google: { serviceTier: 'standard' } },
          prompt: 'Say hello.',
        });
        c.capture(r);
        c.request('Exact standard tier', c.wire('serviceTier') === 'standard');
      },
    },
    flex: {
      expected: 'Gemini flex tier accepted unchanged.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/stream-text/google/service-tier.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: { google: { serviceTier: 'flex' } },
          prompt: 'Say hello.',
        });
        c.capture(r);
        c.request('Exact flex tier', c.wire('serviceTier') === 'flex');
      },
    },
    priority: {
      expected: 'Gemini priority tier accepted unchanged.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'examples/ai-functions/src/stream-text/google/service-tier.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          providerOptions: { google: { serviceTier: 'priority' } },
          prompt: 'Say hello.',
        });
        c.capture(r);
        c.request('Exact priority tier', c.wire('serviceTier') === 'priority');
      },
    },
  },
  'providerOptions.language.continuationToken': {
    'generate-real-continuation': {
      expected:
        'Resume a real MAX_TOKENS response with its actual token and increased cumulative budget.',
      sources: [
        'packages/google/src/google-language-model-options.ts',
        'examples/ai-functions/src/generate-text/google/gemini-4-argon-continuation.ts',
      ],
      async run(c) {
        const first = await generateText({
          model: c.model,
          maxOutputTokens: 64,
          prompt:
            'Print every integer from 1 to 1000, separated by commas. No commentary.',
        });
        c.capture(first);
        const token = at(first.providerMetadata, 'google.continuationToken');
        if (first.finishReason !== 'length' || typeof token !== 'string')
          throw new PrerequisiteError(
            'The initial bounded response did not supply a MAX_TOKENS continuation token; resume could not be tested.',
          );
        const r = await generateText({
          model: c.model,
          maxOutputTokens: 128,
          providerOptions: { google: { continuationToken: token } },
          prompt:
            'Print every integer from 1 to 1000, separated by commas. No commentary.',
        });
        c.capture(r);
        c.request(
          'Exact token and increased cumulative budget',
          c.wire('continuationToken') === token &&
            c.wire('generationConfig.maxOutputTokens') === 128,
        );
        const initial = first.text.split(',').slice(0, -1);
        const resumed = (first.text + r.text).split(',').slice(0, -1);
        c.behavior(
          'Resumed integer sequence extends initial output without restarting',
          r.text.length > 0 &&
            resumed.length > initial.length &&
            resumed.every(
              (value, index) =>
                /^\d+$/.test(value.trim()) &&
                Number(value.trim()) === index + 1,
            ),
        );
      },
    },
  },
  'providerOptions.language.sharedRequestType': {
    'vertex-paygo-tier': {
      expected: 'Manual Vertex routing verification.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'packages/google/src/google-language-model-options.ts',
      ],
      manual:
        'Shared PayGo tier is a Vertex-only header and is deliberately omitted by @ai-sdk/google on Gemini API. Requires a separate Vertex provider/transport.',
      async run() {},
    },
  },
  'providerOptions.language.requestType': {
    'vertex-request-routing': {
      expected: 'Manual Vertex routing verification.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'packages/google/src/google-language-model-options.ts',
      ],
      manual:
        'Request routing is a Vertex-only header and is deliberately omitted by @ai-sdk/google on Gemini API. Cannot validate Provisioned Throughput routing here.',
      async run() {},
    },
  },
  'requestConfig.language.systemInstruction': {
    'generate-system-instruction-location': {
      expected:
        'SDK uses the catalog-declared system/user location and the model follows the instruction.',
      sources: [
        'packages/google/src/convert-to-google-messages.ts',
        'examples/ai-functions/src/generate-text/google/gemma-system-instructions.ts',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          system: 'Always answer with exactly AUDIT_SYSTEM_OK.',
          prompt: 'Hello.',
        });
        c.capture(r);
        c.request(
          'Correct system prompt location',
          c.expected === 'user'
            ? c.wire('systemInstruction') === undefined &&
                c.wire('contents.0.role') === 'user' &&
                findValues(c.wire('contents.0'), 'text').includes(
                  'Always answer with exactly AUDIT_SYSTEM_OK.',
                )
            : findValues(c.wire('systemInstruction'), 'text').includes(
                'Always answer with exactly AUDIT_SYSTEM_OK.',
              ),
        );
        c.behavior(
          'System instruction followed',
          r.text.trim() === 'AUDIT_SYSTEM_OK',
        );
      },
    },
  },
  'requestConfig.language.thinkingFormat': {
    'generate-unified-reasoning-format': {
      expected:
        'Unified reasoning high resolves to declared level or budget format.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'packages/google/src/google-model-catalog.ts',
        'content/providers/01-ai-sdk-providers/15-google.mdx',
      ],
      async run(c) {
        const r = await generateText({
          model: c.model,
          reasoning: 'high',
          prompt: 'Prove sqrt(2) is irrational.',
        });
        c.capture(r);
        c.request(
          'Declared reasoning format',
          c.expected === 'level'
            ? c.wire('generationConfig.thinkingConfig.thinkingLevel') ===
                'high' &&
                c.wire('generationConfig.thinkingConfig.thinkingBudget') ===
                  undefined
            : typeof c.wire(
                'generationConfig.thinkingConfig.thinkingBudget',
              ) === 'number' &&
                c.wire('generationConfig.thinkingConfig.thinkingLevel') ===
                  undefined,
        );
      },
    },
  },
  'requestConfig.language.reasoningMaxOutputTokens': {
    'sdk-reasoning-output-guidance': {
      expected:
        'Manual review of SDK configuration guidance, not a model capability.',
      sources: [
        'packages/google/src/google-model-catalog.ts',
        'packages/google/src/google-language-model.ts',
      ],
      manual:
        'reasoningMaxOutputTokens is SDK catalog guidance, not a provider parameter. Sending that number would only test a user-specified token cap, not the truth of this metadata.',
      async run() {},
    },
  },
  'requestConfig.language.jsonResponseTool': {
    'generate-synthetic-json-tool': {
      expected:
        'Forced tools with structured output use the explicit synthetic json response tool, separately from native JSON.',
      sources: [
        'packages/google/src/google-language-model.ts',
        'packages/google/src/google-language-model.test.ts',
        'packages/ai/src/generate-text/generate-text.ts',
      ],
      note: 'At this revision core can reject the provider-converted JSON text as a required-tool violation. That is SDK interference, not provider non-support.',
      async run(c) {
        try {
          const r = await generateText({
            model: c.model,
            tools: {
              echo: tool({ inputSchema: z.object({ value: z.number() }) }),
            },
            toolChoice: 'required',
            output: Output.object({ schema: z.object({ value: z.number() }) }),
            prompt:
              'Use the json response tool to return value 7. Do not call echo.',
          });
          c.capture(r);
          c.behavior(
            'Synthetic output validated',
            z.object({ value: z.literal(7) }).safeParse(r.output).success,
          );
        } finally {
          if (c.traces.length)
            c.request(
              'Explicit synthetic schema and no native schema',
              c.wire('generationConfig.responseJsonSchema') === undefined &&
                findValues(c.body, 'functionDeclarations').some(
                  v =>
                    Array.isArray(v) &&
                    v.some(
                      d =>
                        at(d, 'name') === 'json' &&
                        at(d, 'parametersJsonSchema.properties.value.type') ===
                          'number',
                    ),
                ) &&
                c.wire('toolConfig.functionCallingConfig.mode') === 'ANY',
            );
        }
      },
    },
  },
};
