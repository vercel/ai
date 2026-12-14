import {
  type LanguageModelV4CallOptions,
  type LanguageModelV4Prompt,
  type SharedV4ProviderOptions,
  type SharedV4Warning,
} from '@ai-sdk/provider';
import { convertReadableStreamToArray } from '@ai-sdk/provider-utils/test';
import { createTestServer } from '@ai-sdk/test-server/with-vitest';
import { describe, expect, it } from 'vitest';
import { OpenAIResponsesLanguageModel } from './openai-responses-language-model';
import type {
  OpenAILanguageModelResponsesOptions,
  OpenAIResponsesSystemMessageOptions,
} from './openai-responses-language-model-options';

const url = 'https://api.openai.com/v1/responses';
const user: LanguageModelV4Prompt[number] = {
  role: 'user',
  content: [{ type: 'text', text: 'Question' }],
};
const wireUser = {
  role: 'user',
  content: [{ type: 'input_text', text: 'Question' }],
};
const update = (
  effort: OpenAIResponsesSystemMessageOptions['reasoningEffortUpdate'],
  content = '',
): LanguageModelV4Prompt[number] => ({
  role: 'system',
  content,
  providerOptions: {
    openai: { reasoningEffortUpdate: effort },
  },
});
const wireUpdate = (effort: string) => ({
  type: 'configuration_update',
  reasoning: { effort },
});

describe.each(['generate', 'stream'] as const)(
  'positioned reasoning effort updates (%s)',
  method => {
    const server = createTestServer({ [url]: {} });

    async function request(
      prompt: LanguageModelV4Prompt,
      options: OpenAILanguageModelResponsesOptions = {},
      modelId = 'gpt-6-astra',
      provider = 'openai.responses',
      settings: Pick<LanguageModelV4CallOptions, 'temperature' | 'topP'> = {},
    ) {
      const model = new OpenAIResponsesLanguageModel(modelId, {
        provider,
        url: () => url,
        headers: () => ({}),
      });
      const response = {
        id: 'resp_test',
        created_at: 0,
        model: modelId,
        output: [],
      };
      server.urls[url].response =
        method === 'generate'
          ? { type: 'json-value', body: response }
          : {
              type: 'stream-chunks',
              chunks: [
                `data: ${JSON.stringify({ type: 'response.completed', response })}\n\n`,
                'data: [DONE]\n\n',
              ],
            };
      const args = {
        ...settings,
        prompt,
        providerOptions: { openai: options },
      };
      let warnings: SharedV4Warning[];
      if (method === 'generate') {
        warnings = (await model.doGenerate(args)).warnings;
      } else {
        const { stream } = await model.doStream(args);
        const parts = await convertReadableStreamToArray(stream);
        expect(parts.filter(part => part.type === 'error')).toEqual([]);
        warnings = parts.find(part => part.type === 'stream-start')!.warnings;
      }
      const body = await server.calls[0].requestBodyJson;
      expect(body.stream).toBe(method === 'stream' ? true : undefined);
      return { body, warnings };
    }

    it.each(['gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna'])(
      'retains multiple updates among messages for %s',
      async modelId => {
        const { body, warnings } = await request(
          [
            user,
            { role: 'assistant', content: [{ type: 'text', text: 'Answer' }] },
            update('high'),
            user,
            update('low'),
            user,
          ],
          { reasoningEffort: 'medium', store: false },
          modelId,
        );
        expect(body.input).toEqual([
          wireUser,
          {
            role: 'assistant',
            content: 'Answer',
          },
          wireUpdate('high'),
          wireUser,
          wireUpdate('low'),
          wireUser,
        ]);
        expect(body.reasoning.effort).toBe('medium');
        expect(warnings).toEqual([]);
      },
    );

    describe.each(['gpt-6-sol', 'gpt-6-luna'])(
      'non-reasoning updates for %s',
      modelId => {
        it.each([
          {
            name: 'request update enables reasoning',
            prompt: [user],
            options: { reasoningEffort: 'none', reasoningEffortUpdate: 'low' },
            samplingSupported: false,
          },
          {
            name: 'request update disables reasoning',
            prompt: [user],
            options: { reasoningEffort: 'low', reasoningEffortUpdate: 'none' },
            samplingSupported: true,
          },
          {
            name: 'positioned update enables reasoning',
            prompt: [user, update('low'), user],
            options: { reasoningEffort: 'none' },
            samplingSupported: false,
          },
          {
            name: 'last positioned update disables reasoning',
            prompt: [user, update('low'), user, update('none'), user],
            options: { reasoningEffort: 'none' },
            samplingSupported: true,
          },
          {
            name: 'positioned update overrides prepended request update',
            prompt: [user, update('low'), user],
            options: { reasoningEffort: 'low', reasoningEffortUpdate: 'none' },
            samplingSupported: false,
          },
          {
            name: 'positioned update disables default reasoning',
            prompt: [update('none'), user],
            options: {},
            samplingSupported: true,
          },
        ] as const)(
          'handles sampling and logprobs when $name',
          async ({ prompt, options, samplingSupported }) => {
            const { body, warnings } = await request(
              [...prompt],
              {
                ...options,
                reasoningSummary: null,
                logprobs: 2,
                include: [
                  'message.output_text.logprobs',
                  'reasoning.encrypted_content',
                ],
              },
              modelId,
              'openai.responses',
              { temperature: 0, topP: 0.9 },
            );
            expect(body.reasoning?.effort).toBe(
              'reasoningEffort' in options
                ? options.reasoningEffort
                : undefined,
            );
            expect(body.temperature).toBe(samplingSupported ? 0 : undefined);
            expect(body.top_p).toBe(samplingSupported ? 0.9 : undefined);
            expect(body.top_logprobs).toBe(samplingSupported ? 2 : undefined);
            expect(body.include).toEqual(
              samplingSupported
                ? [
                    'message.output_text.logprobs',
                    'reasoning.encrypted_content',
                  ]
                : ['reasoning.encrypted_content'],
            );
            expect(warnings).toEqual(
              samplingSupported
                ? []
                : ['temperature', 'topP', 'logprobs'].map(feature => ({
                    type: 'unsupported',
                    feature,
                    details: `${feature} is not supported for reasoning models`,
                  })),
            );
          },
        );

        it('preserves positioned none updates and the initial reasoning effort', async () => {
          const prompt = [user, update('none'), user, update('low'), user];
          const original = structuredClone(prompt);
          const { body, warnings } = await request(
            prompt,
            { reasoningEffort: 'low', reasoningSummary: null },
            modelId,
          );
          expect(body.input).toEqual([
            wireUser,
            wireUpdate('none'),
            wireUser,
            wireUpdate('low'),
            wireUser,
          ]);
          expect(body.reasoning).toEqual({ effort: 'low' });
          expect(warnings).toEqual([]);
          expect(prompt).toEqual(original);
        });

        it('prepends a request-level none update', async () => {
          const { body, warnings } = await request(
            [user],
            { reasoningEffort: 'low', reasoningEffortUpdate: 'none' },
            modelId,
          );
          expect(body.input).toEqual([wireUpdate('none'), wireUser]);
          expect(body.reasoning.effort).toBe('low');
          expect(warnings).toEqual([]);
        });

        it('deduplicates matching request-level and first positioned none updates', async () => {
          const { body, warnings } = await request(
            [update('none'), user],
            { reasoningEffortUpdate: 'none' },
            modelId,
          );
          expect(body.input).toEqual([wireUpdate('none'), wireUser]);
          expect(warnings).toEqual([]);
        });
      },
    );

    it('rejects historical none updates for Astra before sending', async () => {
      const prompt = [user, update('none'), user];
      const original = structuredClone(prompt);
      await expect(request(prompt)).rejects.toMatchObject({
        name: 'AI_UnsupportedFunctionalityError',
        functionality: 'Message-level reasoningEffortUpdate',
        message:
          'gpt-6-astra only supports the following reasoning efforts: low, medium, high, xhigh, max',
      });
      expect(server.calls).toHaveLength(0);
      expect(prompt).toEqual(original);
    });

    it('warns and omits request-level none updates for Astra while retaining valid history', async () => {
      const { body, warnings } = await request([user, update('low'), user], {
        reasoningEffort: 'medium',
        reasoningEffortUpdate: 'none',
      });
      expect(body.input).toEqual([wireUser, wireUpdate('low'), wireUser]);
      expect(body.reasoning.effort).toBe('medium');
      expect(warnings).toEqual([
        {
          type: 'unsupported',
          feature: 'reasoningEffortUpdate',
          details:
            'gpt-6-astra only supports the following reasoning efforts: low, medium, high, xhigh, max',
        },
      ]);
    });

    it.each<{
      name: string;
      providerOptions: SharedV4ProviderOptions;
      expected: unknown;
    }>([
      {
        name: 'Azure options',
        providerOptions: { azure: { reasoningEffortUpdate: 'high' } },
        expected: wireUpdate('high'),
      },
      {
        name: 'OpenAI options fallback',
        providerOptions: { openai: { reasoningEffortUpdate: 'high' } },
        expected: wireUpdate('high'),
      },
      {
        name: 'Azure options taking precedence',
        providerOptions: {
          azure: { reasoningEffortUpdate: 'low' },
          openai: { reasoningEffortUpdate: 'high' },
        },
        expected: wireUpdate('low'),
      },
      {
        name: 'explicit empty Azure options',
        providerOptions: {
          azure: {},
          openai: { reasoningEffortUpdate: 'high' },
        },
        expected: { role: 'developer', content: '' },
      },
    ])(
      'supports $name on Azure messages',
      async ({ providerOptions, expected }) => {
        const { body } = await request(
          [user, { role: 'system', content: '', providerOptions }, user],
          {},
          'gpt-6-astra',
          'azure.responses',
        );
        expect(body.input).toEqual([wireUser, expected, wireUser]);
      },
    );

    it('rejects unsupported Azure configurations when using OpenAI message options', async () => {
      await expect(
        request(
          [user, update('high'), user],
          { truncation: 'auto' },
          'gpt-6-astra',
          'azure.responses',
        ),
      ).rejects.toMatchObject({
        name: 'AI_UnsupportedFunctionalityError',
        functionality: 'Message-level reasoningEffortUpdate',
      });
      expect(server.calls).toHaveLength(0);
    });

    it('keeps the request-level update prepended and historical updates positioned', async () => {
      const { body, warnings } = await request([user, update('high'), user], {
        reasoningEffort: 'low',
        reasoningEffortUpdate: 'medium',
      });
      expect(body.input).toEqual([
        wireUpdate('medium'),
        wireUser,
        wireUpdate('high'),
        wireUser,
      ]);
      expect(body.reasoning.effort).toBe('low');
      expect(warnings).toEqual([]);
    });

    it('uses an identical first historical update without prepending a duplicate', async () => {
      const prompt = [update('high'), user];
      const original = structuredClone(prompt);
      const { body, warnings } = await request(prompt, {
        reasoningEffort: 'low',
        reasoningSummary: 'concise',
        reasoningEffortUpdate: 'high',
      });
      expect(body.input).toEqual([wireUpdate('high'), wireUser]);
      expect(body.reasoning).toEqual({ effort: 'low', summary: 'concise' });
      expect(warnings).toEqual([]);
      expect(prompt).toEqual(original);
    });

    it('checks the first item after system text has been removed', async () => {
      const { body, warnings } = await request(
        [{ role: 'system', content: 'Removed' }, update('high'), user],
        { reasoningEffortUpdate: 'high', systemMessageMode: 'remove' },
      );
      expect(body.input).toEqual([wireUpdate('high'), wireUser]);
      expect(warnings).toEqual([
        {
          type: 'other',
          message: 'system messages are removed for this model',
        },
      ]);
    });

    it('prepends when an identical historical update is not the first item', async () => {
      const { body, warnings } = await request([user, update('high'), user], {
        reasoningEffortUpdate: 'high',
      });
      expect(body.input).toEqual([
        wireUpdate('high'),
        wireUser,
        wireUpdate('high'),
        wireUser,
      ]);
      expect(warnings).toEqual([]);
    });

    it('preserves request-level continuation behavior', async () => {
      const { body, warnings } = await request([user], {
        previousResponseId: 'resp_previous',
        reasoningEffort: 'low',
        reasoningEffortUpdate: 'high',
      });
      expect(body.input).toEqual([wireUpdate('high'), wireUser]);
      expect(body.previous_response_id).toBe('resp_previous');
      expect(body.reasoning.effort).toBe('low');
      expect(warnings).toEqual([]);
    });

    describe.each([
      {
        options: { previousResponseId: 'resp_previous' },
        field: 'previous_response_id',
        value: 'resp_previous',
      },
      {
        options: { conversation: 'conv_test' },
        field: 'conversation',
        value: 'conv_test',
      },
    ])(
      'message-level continuation with $field',
      ({ options, field, value }) => {
        const previousReasoning: LanguageModelV4Prompt[number] = {
          role: 'assistant',
          content: [
            {
              type: 'reasoning',
              text: 'Earlier reasoning',
              providerOptions: { openai: { itemId: 'rs_previous' } },
            },
          ],
        };

        it('preserves an update after filtering reasoning already stored in history', async () => {
          const { body, warnings } = await request(
            [previousReasoning, update('high'), user],
            { ...options, reasoningEffort: 'low' },
          );

          expect(body[field]).toBe(value);
          expect(body.input).toEqual([wireUpdate('high'), wireUser]);
          expect(body.reasoning.effort).toBe('low');
          expect(warnings).toEqual([]);
        });

        it('rejects updates made adjacent by filtering stored reasoning', async () => {
          await expect(
            request(
              [update('high'), previousReasoning, update('low'), user],
              options,
            ),
          ).rejects.toMatchObject({
            name: 'AI_UnsupportedFunctionalityError',
            functionality: 'Adjacent configuration updates',
          });
          expect(server.calls).toHaveLength(0);
        });
      },
    );

    describe.each([
      { model: 'gpt-5.5', options: {} },
      { model: 'custom-model', options: { forceReasoning: true } },
      { model: 'gpt-6-astra', options: { reasoningMode: 'pro' } },
      { model: 'gpt-6-astra', options: { truncation: 'auto' } },
      {
        model: 'gpt-6-astra',
        options: {
          contextManagement: [{ type: 'compaction', compactThreshold: 1000 }],
        },
      },
      { model: 'gpt-6-astra', options: { contextManagement: [] } },
    ] satisfies Array<{
      model: string;
      options: OpenAILanguageModelResponsesOptions;
    }>)('unsupported configuration: $model $options', ({ model, options }) => {
      it('rejects historical updates before sending and preserves caller input', async () => {
        const prompt = [update('high'), user];
        const providerOptions = { ...options };
        const original = structuredClone({ prompt, providerOptions });
        await expect(
          request(prompt, providerOptions, model),
        ).rejects.toMatchObject({
          name: 'AI_UnsupportedFunctionalityError',
          functionality: 'Message-level reasoningEffortUpdate',
        });
        expect(server.calls).toHaveLength(0);
        expect({ prompt, providerOptions }).toEqual(original);
      });

      it('preserves legacy request-level warn-and-omit behavior', async () => {
        const { body, warnings } = await request(
          [user],
          { ...options, reasoningEffortUpdate: 'low' },
          model,
        );
        expect(body.input).toEqual([wireUser]);
        expect(
          warnings.filter(
            w =>
              w.type === 'unsupported' && w.feature === 'reasoningEffortUpdate',
          ),
        ).toHaveLength(1);
      });
    });

    it.each(['Instructions', ' '])(
      'rejects mixed text %j before sending',
      async content => {
        await expect(
          request([update('high', content), user]),
        ).rejects.toMatchObject({
          name: 'AI_UnsupportedFunctionalityError',
          functionality: 'Message-level reasoningEffortUpdate',
          message:
            'Message-level reasoningEffortUpdate requires empty system message content.',
        });
        expect(server.calls).toHaveLength(0);
      },
    );

    it.each(['system', 'developer', 'remove'] as const)(
      'emits controls independently of systemMessageMode=%s',
      async systemMessageMode => {
        const { body, warnings } = await request([update('high'), user], {
          systemMessageMode,
        });
        expect(body.input).toEqual([wireUpdate('high'), wireUser]);
        expect(warnings).toEqual([]);
      },
    );

    it('preserves ordinary empty system messages', async () => {
      const { body } = await request([{ role: 'system', content: '' }, user]);
      expect(body.input).toEqual([
        { role: 'developer', content: '' },
        wireUser,
      ]);
    });

    it('allows explicit compaction with standard mode and disabled truncation', async () => {
      const { body, warnings } = await request([update('high'), user], {
        reasoningMode: 'standard',
        truncation: 'disabled',
        compactionTrigger: true,
      });
      expect(body.input).toEqual([
        wireUpdate('high'),
        wireUser,
        { type: 'compaction_trigger' },
      ]);
      expect(warnings).toEqual([]);
    });

    it.each([
      { prompt: [update('high'), update('low'), user], options: {} },
      { prompt: [update('high'), update('high'), user], options: {} },
      {
        prompt: [update('high'), update('high'), user],
        options: { reasoningEffortUpdate: 'high' },
      },
      {
        prompt: [update('high'), user],
        options: { reasoningEffortUpdate: 'low' },
      },
      {
        prompt: [
          update('high'),
          { role: 'system', content: 'Removed' },
          update('low'),
          user,
        ],
        options: { systemMessageMode: 'remove' },
      },
      {
        prompt: [
          update('high'),
          { role: 'system', content: 'Removed' },
          update('high'),
          user,
        ],
        options: { systemMessageMode: 'remove' },
      },
    ] satisfies Array<{
      prompt: LanguageModelV4Prompt;
      options: OpenAILanguageModelResponsesOptions;
    }>)(
      'rejects adjacent serialized updates before sending: $options',
      async ({ prompt, options }) => {
        await expect(request(prompt, options)).rejects.toMatchObject({
          name: 'AI_UnsupportedFunctionalityError',
          functionality: 'Adjacent configuration updates',
        });
        expect(server.calls).toHaveLength(0);
      },
    );

    it('rejects minimal message-level updates even on Luna', async () => {
      await expect(
        request(
          [
            {
              role: 'system',
              content: '',
              providerOptions: { openai: { reasoningEffortUpdate: 'minimal' } },
            },
            user,
          ],
          {},
          'gpt-6-luna',
        ),
      ).rejects.toMatchObject({
        name: 'AI_UnsupportedFunctionalityError',
        functionality: 'Message-level reasoningEffortUpdate',
      });
      expect(server.calls).toHaveLength(0);
    });

    it('warns and omits minimal request-level updates on Luna', async () => {
      const { body, warnings } = await request(
        [user],
        {
          // @ts-expect-error minimal is not a supported update effort.
          reasoningEffortUpdate: 'minimal',
        },
        'gpt-6-luna',
      );
      expect(body.input).toEqual([wireUser]);
      expect(warnings).toMatchObject([
        { type: 'unsupported', feature: 'reasoningEffortUpdate' },
      ]);
    });
  },
);
