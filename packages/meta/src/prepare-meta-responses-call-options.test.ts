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
          reasoningSummary: 'detailed',
          systemMessageMode: 'developer',
          store: false,
          include: ['reasoning.encrypted_content'],
        },
      });
      expect(warnings).toEqual([]);
    });

    it('keeps the options that the caller set', () => {
      const { options } = prepare({
        providerOptions: {
          meta: {
            reasoningEffort: 'high',
            reasoningSummary: 'auto',
            systemMessageMode: 'system',
            store: true,
            safetyIdentifier: 'user-1',
          },
          gateway: { only: ['meta'] },
        },
      });

      expect(options.providerOptions).toEqual({
        meta: {
          reasoningEffort: 'high',
          reasoningSummary: 'auto',
          systemMessageMode: 'system',
          store: true,
          safetyIdentifier: 'user-1',
        },
        gateway: { only: ['meta'] },
      });
    });

    it('adopts options from providerOptions.openai when meta is absent', () => {
      const { options } = prepare({
        providerOptions: { openai: { reasoningEffort: 'low' } },
      });

      expect(options.providerOptions).toEqual({
        openai: { reasoningEffort: 'low' },
        meta: {
          reasoningEffort: 'low',
          reasoningSummary: 'detailed',
          systemMessageMode: 'developer',
          store: false,
          include: ['reasoning.encrypted_content'],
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
          reasoningEffort: 'high',
          reasoningSummary: 'detailed',
          systemMessageMode: 'developer',
          store: false,
          include: ['reasoning.encrypted_content'],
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

    it('keeps the store default of the API with previousResponseId and omits encrypted reasoning include', () => {
      const { options } = prepare({
        providerOptions: { meta: { previousResponseId: 'resp_1' } },
      });

      expect(options.providerOptions?.meta).not.toHaveProperty('store');
      expect(options.providerOptions?.meta).not.toHaveProperty('include');
    });

    it('does not auto-add encrypted reasoning include when store is false with previousResponseId', () => {
      const { options } = prepare({
        providerOptions: {
          meta: { store: false, previousResponseId: 'resp_1' },
        },
      });

      expect(options.providerOptions?.meta?.store).toBe(false);
      expect(options.providerOptions?.meta).not.toHaveProperty('include');
    });

    it('preserves explicit include entries without duplicating reasoning.encrypted_content', () => {
      const { options } = prepare({
        providerOptions: {
          meta: {
            include: ['reasoning.encrypted_content'],
          },
        },
      });

      expect(options.providerOptions?.meta?.include).toEqual([
        'reasoning.encrypted_content',
      ]);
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

      expect(options.providerOptions?.meta?.reasoningEffort).toBe('minimal');
      expect(options.reasoning).toBeUndefined();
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

      expect(options.providerOptions?.meta?.reasoningEffort).toBe('max');
      expect(warnings).toEqual([]);
    });

    it.each(['muse-spark-1.2', 'muse-spark-1.2-contributor', 'muse-spark-1.1'])(
      'maps top-level reasoning "max" to "xhigh" for %s',
      modelId => {
        const { options, warnings } = prepare({ reasoning: 'max' }, modelId);

        expect(options.providerOptions?.meta?.reasoningEffort).toBe('xhigh');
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

      expect(options.providerOptions?.meta?.reasoningEffort).toBe('max');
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
      return prepare({
        prompt: [
          {
            role: 'assistant',
            content: [
              { type: 'reasoning', text: '', providerOptions },
              { type: 'text', text: 'Done.' },
            ],
          },
        ],
      });
    }

    it('adopts reasoning that Meta encrypted', () => {
      const result = prepareReasoning({
        openai: {
          itemId: 'rs_1',
          reasoningEncryptedContent: 'Q-PaDgabc',
        },
      });

      expect(result.options.prompt[0].content[0]).toEqual({
        type: 'reasoning',
        text: '',
        providerOptions: {
          openai: {
            itemId: 'rs_1',
            reasoningEncryptedContent: 'Q-PaDgabc',
          },
          meta: {
            itemId: 'rs_1',
            reasoningContent: null,
            reasoningEncryptedContent: 'Q-PaDgabc',
          },
        },
      });
      expect(result.warnings).toEqual([]);
    });

    it('adopts Meta reasoning without an item ID', () => {
      const result = prepareReasoning({
        openai: { reasoningEncryptedContent: 'Q-PaDgabc' },
      });

      expect(result.options.prompt[0].content[0]).toMatchObject({
        providerOptions: {
          meta: {
            reasoningContent: null,
            reasoningEncryptedContent: 'Q-PaDgabc',
          },
        },
      });
      expect(result.warnings).toEqual([]);
    });

    it('adopts every part of a reasoning item that Meta encrypted and skips unrelated reasoning', () => {
      // A streamed reasoning item with several summary parts carries the
      // encrypted content on its last part only.
      const result = prepare({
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
      });

      expect(result.options.prompt[0].content).toEqual([
        {
          type: 'reasoning',
          text: 'First summary.',
          providerOptions: {
            openai: { itemId: 'rs_1' },
            meta: {
              itemId: 'rs_1',
              reasoningContent: null,
              reasoningSummary: [
                { type: 'summary_text', text: 'First summary.' },
              ],
            },
          },
        },
        {
          type: 'reasoning',
          text: 'Second summary.',
          providerOptions: {
            openai: { itemId: 'rs_1', reasoningEncryptedContent: null },
            meta: {
              itemId: 'rs_1',
              reasoningContent: null,
              reasoningSummary: [
                { type: 'summary_text', text: 'Second summary.' },
              ],
            },
          },
        },
        {
          type: 'reasoning',
          text: 'Third summary.',
          providerOptions: {
            openai: { itemId: 'rs_1', reasoningEncryptedContent: 'Q-PaDgabc' },
            meta: {
              itemId: 'rs_1',
              reasoningContent: null,
              reasoningEncryptedContent: 'Q-PaDgabc',
              reasoningSummary: [
                { type: 'summary_text', text: 'Third summary.' },
              ],
            },
          },
        },
        { type: 'text', text: 'Done.' },
      ]);
      expect(result.warnings).toEqual([
        {
          type: 'other',
          message:
            'Skipping reasoning part without Meta encrypted reasoning content.',
        },
      ]);
    });

    it('skips reasoning from other providers with a warning', () => {
      const result = prepareReasoning({
        openai: { itemId: 'rs_1', reasoningEncryptedContent: 'gAAAAabc' },
      });

      expect(result.options.prompt[0].content).toEqual([
        { type: 'text', text: 'Done.' },
      ]);
      expect(result.warnings).toEqual([
        {
          type: 'other',
          message:
            'Skipping reasoning part without Meta encrypted reasoning content.',
        },
      ]);
    });

    it('prefers reasoning recorded under providerOptions.meta', () => {
      const providerOptions = {
        meta: { reasoningEncryptedContent: 'Q-PaDgnew' },
        openai: { reasoningEncryptedContent: 'Q-PaDgold' },
      };

      expect(
        prepareReasoning(providerOptions).options.prompt[0].content[0],
      ).toEqual({
        type: 'reasoning',
        text: '',
        providerOptions: {
          meta: {
            reasoningContent: null,
            reasoningEncryptedContent: 'Q-PaDgnew',
          },
          openai: { reasoningEncryptedContent: 'Q-PaDgold' },
        },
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

    expect(prepare({ prompt }).options.prompt).toEqual(prompt);
  });
});
