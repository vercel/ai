import type { ModelMessage } from '@ai-sdk/provider-utils';
import { isSummaryMessage } from 'ai';
import { describe, expect, it } from 'vitest';
import {
  buildCompactionSummarizationPrompt,
  createCompactionSummaryMessage,
  estimateContextTokens,
  estimateInstructionsTokens,
  estimateMessagesTokens,
  estimateMessageTokens,
  estimateTextTokens,
  serializeMessagesForSummary,
} from './ai-sdk-compaction';

describe('ai-sdk-compaction', () => {
  describe('token estimation', () => {
    it('estimates plain text with 4-char ceiling heuristic', () => {
      expect(estimateTextTokens({ text: '' })).toBe(0);
      expect(estimateTextTokens({ text: 'a' })).toBe(1);
      expect(estimateTextTokens({ text: 'abcd' })).toBe(1);
      expect(estimateTextTokens({ text: 'abcde' })).toBe(2);
    });

    it('estimates multi-part messages including images, tool calls, and tool results', () => {
      const userWithImage: ModelMessage = {
        role: 'user',
        content: [
          { type: 'text', text: '12345678' },
          { type: 'file', data: 'base64data', mediaType: 'image/png' },
        ],
      };
      expect(estimateMessageTokens({ message: userWithImage })).toBe(2 + 1_200);

      const toolMessage: ModelMessage = {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'bash',
            output: { type: 'text', value: 'x'.repeat(400) },
          },
        ],
      };
      expect(estimateMessageTokens({ message: toolMessage })).toBe(100);
    });

    it('uses hybrid provider usage when available and falls back to full estimation after compaction', () => {
      const history: ModelMessage[] = [
        { role: 'user', content: 'a'.repeat(400) },
        { role: 'assistant', content: 'b'.repeat(400) },
      ];
      const trailing: ModelMessage[] = [
        { role: 'user', content: 'c'.repeat(80) },
      ];

      expect(
        estimateContextTokens({
          instructions: 'i'.repeat(40),
          messages: history,
          trailingMessages: trailing,
          lastStepContextTokens: 50_000,
        }),
      ).toBe(50_020);

      expect(
        estimateContextTokens({
          instructions: 'i'.repeat(40),
          messages: history,
          trailingMessages: trailing,
          lastStepContextTokens: undefined,
        }),
      ).toBe(10 + 200 + 20);
    });

    it('estimates instructions across string and system message shapes', () => {
      expect(estimateInstructionsTokens({ instructions: undefined })).toBe(0);
      expect(estimateInstructionsTokens({ instructions: '12345678' })).toBe(2);
      expect(
        estimateInstructionsTokens({
          instructions: [{ role: 'system', content: '12345678' }],
        }),
      ).toBe(2);
      expect(
        estimateMessagesTokens({
          messages: [{ role: 'user', content: '1234' }],
        }),
      ).toBe(1);
    });
  });

  describe('serialization and summarization prompts', () => {
    it('marks summary messages with AI SDK summary marker and strips them when requested', () => {
      const priorSummary = createCompactionSummaryMessage({
        summary: '## Goal\nOld goal',
      });
      expect(isSummaryMessage(priorSummary)).toBe(true);

      const messages: ModelMessage[] = [
        priorSummary,
        { role: 'user', content: 'Run tests' },
        {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: 'secret chain of thought' },
            { type: 'text', text: 'Running bash now.' },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'bash',
              input: { command: 'pnpm test' },
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: 'call-1',
              toolName: 'bash',
              output: { type: 'text', value: 'z'.repeat(3_500) },
            },
          ],
        },
      ];

      const serialized = serializeMessagesForSummary({
        messages,
        stripPriorSummary: true,
      });

      expect(serialized).not.toContain('Old goal');
      expect(serialized).not.toContain('secret chain of thought');
      expect(serialized).toContain('[User]: Run tests');
      expect(serialized).toContain('[Assistant]: Running bash now.');
      expect(serialized).toContain('[Assistant tool calls]: bash(');
      expect(serialized).toContain('[Tool result (bash)]:');
      expect(serialized).toContain('[... 1500 more characters truncated]');
    });

    it('builds initial vs iterative summarization prompts with optional custom instructions', () => {
      const olderMessages: ModelMessage[] = [
        { role: 'user', content: 'Build feature X' },
        { role: 'assistant', content: 'Working on X' },
      ];

      const initial = buildCompactionSummarizationPrompt({
        olderMessages,
        customInstructions: 'Preserve exact SQL table names.',
      });
      expect(initial.system).toContain('context summarization assistant');
      expect(initial.prompt).toContain('<conversation>');
      expect(initial.prompt).not.toContain('<previous-summary>');
      expect(initial.prompt).toContain(
        'Additional focus: Preserve exact SQL table names.',
      );

      const iterative = buildCompactionSummarizationPrompt({
        olderMessages: [
          createCompactionSummaryMessage({ summary: '## Goal\nOld' }),
          ...olderMessages,
        ],
        previousSummary: '## Goal\nOld',
      });
      expect(iterative.prompt).toContain(
        '<previous-summary>\n## Goal\nOld\n</previous-summary>',
      );
      expect(iterative.prompt).toContain('Update the previous summary');
      expect(iterative.prompt).not.toContain(
        'The conversation history before this point was compacted',
      );
    });
  });
});
