import type {
  LanguageModelV4CallOptions,
  LanguageModelV4Message,
  LanguageModelV4Prompt,
  LanguageModelV4ToolCallPart,
} from '@ai-sdk/provider';
import { describe, expect, it } from 'vitest';
import { prepareMetaResponsesCallOptions } from './prepare-meta-responses-call-options';

const userMessage: LanguageModelV4Message = {
  role: 'user',
  content: [{ type: 'text', text: 'Fix the bug' }],
};

const toolCall: LanguageModelV4ToolCallPart = {
  type: 'tool-call',
  toolCallId: 'call_1',
  toolName: 'read',
  input: { path: 'a.ts' },
};

function prepare(
  options: Partial<LanguageModelV4CallOptions> = {},
  modelId = 'muse-spark-1.3',
) {
  return prepareMetaResponsesCallOptions({
    modelId,
    options: { prompt: [userMessage], ...options },
  });
}

describe('prepareMetaResponsesCallOptions', () => {
  describe('request options', () => {
    it('applies the Meta defaults under providerOptions.meta', () => {
      const { options, warnings } = prepare();

      expect(options.providerOptions).toEqual({
        meta: {
          forceReasoning: true,
          reasoningSummary: 'detailed',
          store: false,
        },
      });
      expect(warnings).toEqual([]);
    });

    it('keeps the options that the caller set', () => {
      const { options } = prepare({
        providerOptions: {
          meta: {
            forceReasoning: true,
            reasoningEffort: 'high',
            reasoningSummary: 'auto',
            store: true,
            safetyIdentifier: 'user-1',
          },
          gateway: { only: ['meta'] },
        },
      });

      expect(options.providerOptions).toEqual({
        meta: {
          forceReasoning: true,
          reasoningEffort: 'high',
          reasoningSummary: 'auto',
          store: true,
          safetyIdentifier: 'user-1',
        },
        gateway: { only: ['meta'] },
      });
    });

    it('applies the defaults to providerOptions.openai when meta is absent', () => {
      const { options } = prepare({
        providerOptions: { openai: { reasoningEffort: 'low' } },
      });

      expect(options.providerOptions).toEqual({
        openai: {
          forceReasoning: true,
          reasoningEffort: 'low',
          reasoningSummary: 'detailed',
          store: false,
        },
      });
    });

    it('prefers providerOptions.meta over providerOptions.openai', () => {
      const { options } = prepare({
        providerOptions: {
          meta: { reasoningEffort: 'high' },
          openai: { reasoningEffort: 'low' },
        },
      });

      expect(options.providerOptions).toEqual({
        meta: {
          forceReasoning: true,
          reasoningEffort: 'high',
          reasoningSummary: 'detailed',
          store: false,
        },
        openai: { reasoningEffort: 'low' },
      });
    });

    it('keeps a disabled reasoning summary', () => {
      const { options } = prepare({
        providerOptions: { meta: { reasoningSummary: null } },
      });

      expect(options.providerOptions?.meta?.reasoningSummary).toBeNull();
    });

    it('does not add reasoning defaults when reasoning is not forced', () => {
      const { options, warnings } = prepare({
        reasoning: 'none',
        providerOptions: { meta: { forceReasoning: false } },
      });

      expect(options.reasoning).toBe('none');
      expect(options.providerOptions).toEqual({
        meta: { forceReasoning: false, store: false },
      });
      expect(warnings).toEqual([]);
    });

    it('keeps the store default of the API with previousResponseId', () => {
      const { options } = prepare({
        providerOptions: { meta: { previousResponseId: 'resp_1' } },
      });

      expect(options.providerOptions?.meta).not.toHaveProperty('store');
    });
  });

  describe('stored responses', () => {
    const storedTurn: LanguageModelV4Prompt = [
      userMessage,
      {
        role: 'assistant',
        content: [
          {
            type: 'reasoning',
            text: '',
            providerOptions: { meta: { itemId: 'rs_1' } },
          },
          {
            type: 'text',
            text: 'Fixed.',
            providerOptions: { meta: { itemId: 'msg_1' } },
          },
        ],
      },
      userMessage,
    ];

    const storeWarning = {
      type: 'other',
      message: expect.stringContaining(
        'store: true sends earlier assistant text and reasoning as item references',
      ),
    };

    it('warns when store is enabled and earlier Meta items are replayed', () => {
      expect(
        prepare({
          prompt: storedTurn,
          providerOptions: { meta: { store: true } },
        }).warnings,
      ).toEqual([storeWarning]);
    });

    it('warns when store is enabled under providerOptions.openai', () => {
      expect(
        prepare({
          prompt: storedTurn,
          providerOptions: { openai: { store: true } },
        }).warnings,
      ).toEqual([storeWarning]);
    });

    it('does not warn with the store default', () => {
      expect(prepare({ prompt: storedTurn }).warnings).toEqual([]);
    });

    it('does not warn with previousResponseId', () => {
      expect(
        prepare({
          prompt: storedTurn,
          providerOptions: {
            meta: { store: true, previousResponseId: 'resp_1' },
          },
        }).warnings,
      ).toEqual([]);
    });

    it('does not warn when no earlier Meta items are replayed', () => {
      expect(
        prepare({
          prompt: [
            userMessage,
            { role: 'assistant', content: [{ type: 'text', text: 'Fixed.' }] },
            userMessage,
          ],
          providerOptions: { meta: { store: true } },
        }).warnings,
      ).toEqual([]);
    });
  });

  describe('reasoning effort', () => {
    it('sends the "none" provider option as "minimal"', () => {
      const { options, warnings } = prepare({
        providerOptions: { meta: { reasoningEffort: 'none' } },
      });

      expect(options.providerOptions?.meta?.reasoningEffort).toBe('minimal');
      expect(warnings).toEqual([
        {
          type: 'compatibility',
          feature: 'reasoningEffort',
          details:
            'reasoningEffort "none" is not supported by Meta models. mapped to effort "minimal".',
        },
      ]);
    });

    it('maps top-level reasoning "none" to "minimal"', () => {
      const { options, warnings } = prepare({ reasoning: 'none' });

      expect(options.reasoning).toBe('minimal');
      expect(warnings).toEqual([
        {
          type: 'compatibility',
          feature: 'reasoning',
          details:
            'reasoning "none" is not directly supported by this model. mapped to effort "minimal".',
        },
      ]);
    });

    it.each([
      'muse-wonder-1.0',
      'muse-spark-1.3',
      'muse-spark-1.3-contributor',
      'muse-ember-1.1',
      'muse-ember-1.0',
    ])('keeps top-level reasoning "max" for %s', modelId => {
      const { options, warnings } = prepare({ reasoning: 'max' }, modelId);

      expect(options.reasoning).toBe('max');
      expect(warnings).toEqual([]);
    });

    it.each(['muse-spark-1.2', 'muse-spark-1.2-contributor', 'muse-spark-1.1'])(
      'maps top-level reasoning "max" to "xhigh" for %s',
      modelId => {
        const { options, warnings } = prepare({ reasoning: 'max' }, modelId);

        expect(options.reasoning).toBe('xhigh');
        expect(warnings).toEqual([
          {
            type: 'compatibility',
            feature: 'reasoning',
            details:
              'reasoning "max" is not directly supported by this model. mapped to effort "xhigh".',
          },
        ]);
      },
    );

    it('keeps top-level reasoning "max" for unlisted model IDs', () => {
      const { options, warnings } = prepare({ reasoning: 'max' }, 'muse-next');

      expect(options.reasoning).toBe('max');
      expect(warnings).toEqual([]);
    });

    it('keeps the provider default reasoning', () => {
      expect(prepare({ reasoning: 'provider-default' }).options.reasoning).toBe(
        'provider-default',
      );
      expect(prepare().options.reasoning).toBeUndefined();
    });

    it('leaves top-level reasoning alone when the provider option is set', () => {
      const { options, warnings } = prepare({
        reasoning: 'none',
        providerOptions: { meta: { reasoningEffort: 'high' } },
      });

      expect(options.reasoning).toBe('none');
      expect(options.providerOptions?.meta?.reasoningEffort).toBe('high');
      expect(warnings).toEqual([]);
    });
  });

  describe('commentary phase', () => {
    function preparePrompt(prompt: LanguageModelV4Prompt) {
      return prepare({ prompt }).options.prompt;
    }

    it('marks text before a tool call as commentary', () => {
      const prompt = preparePrompt([
        userMessage,
        {
          role: 'assistant',
          content: [{ type: 'text', text: 'Reading the file.' }, toolCall],
        },
      ]);

      expect(prompt[1].content).toEqual([
        {
          type: 'text',
          text: 'Reading the file.',
          providerOptions: { meta: { phase: 'commentary' } },
        },
        toolCall,
      ]);
    });

    it('keeps the other provider options of the text part', () => {
      const prompt = preparePrompt([
        {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'Reading the file.',
              providerOptions: {
                google: { thoughtSignature: 'sig' },
                meta: { itemId: 'msg_1' },
              },
            },
            toolCall,
          ],
        },
      ]);

      expect(prompt[0].content[0]).toMatchObject({
        providerOptions: {
          google: { thoughtSignature: 'sig' },
          meta: { itemId: 'msg_1', phase: 'commentary' },
        },
      });
    });

    it('keeps a phase that the caller set', () => {
      const message: LanguageModelV4Message = {
        role: 'assistant',
        content: [
          {
            type: 'text',
            text: 'Done.',
            providerOptions: { meta: { phase: 'final_answer' } },
          },
          toolCall,
        ],
      };

      expect(preparePrompt([message])[0]).toBe(message);
    });

    it('leaves text without a tool call after it unchanged', () => {
      const messages: LanguageModelV4Prompt = [
        {
          role: 'assistant',
          content: [{ type: 'text', text: 'All done, the tests pass.' }],
        },
        {
          role: 'assistant',
          content: [toolCall, { type: 'text', text: 'Trailing text.' }],
        },
      ];

      const prompt = preparePrompt(messages);

      expect(prompt[0]).toBe(messages[0]);
      expect(prompt[1]).toBe(messages[1]);
    });

    it('uses a phase that was recorded under providerOptions.openai', () => {
      const prompt = preparePrompt([
        {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'The file is fine.',
              providerOptions: { openai: { phase: 'final_answer' } },
            },
            toolCall,
            {
              type: 'text',
              text: 'Checking one more thing.',
              providerOptions: {
                openai: { itemId: 'msg_1', phase: 'commentary' },
              },
            },
          ],
        },
      ]);

      expect(prompt[0].content).toEqual([
        {
          type: 'text',
          text: 'The file is fine.',
          providerOptions: {
            openai: { phase: 'final_answer' },
            meta: { phase: 'final_answer' },
          },
        },
        toolCall,
        {
          type: 'text',
          text: 'Checking one more thing.',
          providerOptions: {
            openai: { itemId: 'msg_1', phase: 'commentary' },
            meta: { phase: 'commentary' },
          },
        },
      ]);
    });

    it('ignores providerOptions.openai for the phase when providerOptions.meta is set', () => {
      const prompt = preparePrompt([
        {
          role: 'assistant',
          content: [
            {
              type: 'text',
              text: 'Reading the file.',
              providerOptions: {
                meta: { itemId: 'msg_1' },
                openai: { phase: 'final_answer' },
              },
            },
            toolCall,
          ],
        },
      ]);

      expect(prompt[0].content[0]).toMatchObject({
        providerOptions: { meta: { itemId: 'msg_1', phase: 'commentary' } },
      });
    });

    it('ignores an unknown phase under providerOptions.openai', () => {
      const message: LanguageModelV4Message = {
        role: 'assistant',
        content: [
          {
            type: 'text',
            text: 'Done.',
            providerOptions: { openai: { phase: 'analysis' } },
          },
        ],
      };

      expect(preparePrompt([message])[0]).toBe(message);
    });

    it('marks every text part before the last tool call', () => {
      const [message] = preparePrompt([
        {
          role: 'assistant',
          content: [
            { type: 'text', text: 'First.' },
            toolCall,
            { type: 'text', text: 'Second.' },
            { ...toolCall, toolCallId: 'call_2' },
            { type: 'text', text: 'After.' },
          ],
        },
      ]);

      if (message.role !== 'assistant') throw new Error('expected assistant');
      expect(
        message.content.map(part =>
          part.type === 'text' ? part.providerOptions?.meta?.phase : part.type,
        ),
      ).toEqual([
        'commentary',
        'tool-call',
        'commentary',
        'tool-call',
        undefined,
      ]);
    });
  });

  describe('reasoning recorded under providerOptions.openai', () => {
    function prepareReasoning(
      providerOptions: Record<string, Record<string, string>>,
    ) {
      const [message] = prepare({
        prompt: [
          {
            role: 'assistant',
            content: [
              { type: 'reasoning', text: '', providerOptions },
              { type: 'text', text: 'Done.' },
            ],
          },
        ],
      }).options.prompt;

      return message.content[0];
    }

    it('adopts reasoning that Meta encrypted', () => {
      expect(
        prepareReasoning({
          openai: {
            itemId: 'rs_1',
            reasoningEncryptedContent: 'Q-PaDgabc',
          },
        }),
      ).toEqual({
        type: 'reasoning',
        text: '',
        providerOptions: {
          openai: {
            itemId: 'rs_1',
            reasoningEncryptedContent: 'Q-PaDgabc',
          },
          meta: {
            itemId: 'rs_1',
            reasoningEncryptedContent: 'Q-PaDgabc',
          },
        },
      });
    });

    it('adopts Meta reasoning without an item ID', () => {
      expect(
        prepareReasoning({
          openai: { reasoningEncryptedContent: 'Q-PaDgabc' },
        }),
      ).toMatchObject({
        providerOptions: {
          meta: { reasoningEncryptedContent: 'Q-PaDgabc' },
        },
      });
    });

    it('adopts every part of a reasoning item that Meta encrypted', () => {
      // A streamed reasoning item with several summary parts carries the
      // encrypted content on its last part only.
      const [message] = prepare({
        prompt: [
          {
            role: 'assistant',
            content: [
              {
                type: 'reasoning',
                text: 'First summary.',
                providerOptions: { openai: { itemId: 'rs_1' } },
              },
              {
                type: 'reasoning',
                text: 'Second summary.',
                providerOptions: {
                  openai: { itemId: 'rs_1', reasoningEncryptedContent: null },
                },
              },
              {
                type: 'reasoning',
                text: 'Third summary.',
                providerOptions: {
                  openai: {
                    itemId: 'rs_1',
                    reasoningEncryptedContent: 'Q-PaDgabc',
                  },
                },
              },
              {
                type: 'reasoning',
                text: 'Summary of another item.',
                providerOptions: { openai: { itemId: 'rs_2' } },
              },
              { type: 'text', text: 'Done.' },
            ],
          },
        ],
      }).options.prompt;

      expect(message.content).toEqual([
        {
          type: 'reasoning',
          text: 'First summary.',
          providerOptions: {
            openai: { itemId: 'rs_1' },
            meta: { itemId: 'rs_1' },
          },
        },
        {
          type: 'reasoning',
          text: 'Second summary.',
          providerOptions: {
            openai: { itemId: 'rs_1', reasoningEncryptedContent: null },
            meta: { itemId: 'rs_1' },
          },
        },
        {
          type: 'reasoning',
          text: 'Third summary.',
          providerOptions: {
            openai: { itemId: 'rs_1', reasoningEncryptedContent: 'Q-PaDgabc' },
            meta: { itemId: 'rs_1', reasoningEncryptedContent: 'Q-PaDgabc' },
          },
        },
        {
          type: 'reasoning',
          text: 'Summary of another item.',
          providerOptions: { openai: { itemId: 'rs_2' } },
        },
        { type: 'text', text: 'Done.' },
      ]);
    });

    it('leaves reasoning from other providers alone', () => {
      const providerOptions = {
        openai: { itemId: 'rs_1', reasoningEncryptedContent: 'gAAAAabc' },
      };

      expect(prepareReasoning(providerOptions)).toEqual({
        type: 'reasoning',
        text: '',
        providerOptions,
      });
    });

    it('prefers reasoning recorded under providerOptions.meta', () => {
      const providerOptions = {
        meta: { reasoningEncryptedContent: 'Q-PaDgnew' },
        openai: { reasoningEncryptedContent: 'Q-PaDgold' },
      };

      expect(prepareReasoning(providerOptions)).toEqual({
        type: 'reasoning',
        text: '',
        providerOptions,
      });
    });
  });

  it('returns messages of other roles unchanged', () => {
    const prompt: LanguageModelV4Prompt = [
      { role: 'system', content: 'You are helpful.' },
      userMessage,
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call_1',
            toolName: 'read',
            output: { type: 'text', value: 'contents' },
          },
        ],
      },
    ];

    const prepared = prepare({ prompt }).options.prompt;

    expect(prepared).toEqual(prompt);
    prepared.forEach((message, index) => expect(message).toBe(prompt[index]));
  });
});
