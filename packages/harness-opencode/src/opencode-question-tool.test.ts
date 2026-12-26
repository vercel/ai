import { describe, expect, it } from 'vitest';
import {
  fromOpenCodeNativeBuiltinToolName,
  toHarnessQuestionsInput,
  toOpenCodeNativeBuiltinToolName,
  toOpenCodeQuestionResult,
} from './opencode-question-tool';

describe('opencode-question-tool', () => {
  const nativeInput = {
    questions: [
      {
        header: 'Framework',
        question: 'Which framework do you prefer?',
        options: [
          { label: 'React', description: 'Component library' },
          { label: 'Vue', description: 'Progressive framework' },
        ],
        multiple: true,
      },
      {
        header: 'Style',
        question: 'Which styling tool?',
        options: [{ label: 'Tailwind', description: 'Utility-first CSS' }],
      },
    ],
  };

  it('translates OpenCode native question input into HarnessV2QuestionsToolInput', () => {
    expect(toHarnessQuestionsInput({ nativeInput })).toEqual({
      allowPartialAnswers: true,
      questions: [
        {
          id: 'question-1',
          header: 'Framework',
          question: 'Which framework do you prefer?',
          options: [
            {
              id: 'option-1',
              label: 'React',
              description: 'Component library',
            },
            {
              id: 'option-2',
              label: 'Vue',
              description: 'Progressive framework',
            },
          ],
          allowMultiple: true,
          allowFreeForm: true,
        },
        {
          id: 'question-2',
          header: 'Style',
          question: 'Which styling tool?',
          options: [
            {
              id: 'option-1',
              label: 'Tailwind',
              description: 'Utility-first CSS',
            },
          ],
          allowFreeForm: true,
        },
      ],
    });
  });

  it('translates answered output back into OpenCode answers and content', () => {
    expect(
      toOpenCodeQuestionResult({
        nativeInput,
        output: {
          action: 'answered',
          answers: {
            'question-1': { optionIds: ['option-1'], freeform: 'Solid' },
            'question-2': { optionIds: ['option-1'] },
          },
        },
      }),
    ).toEqual({
      ok: true,
      output: {
        answers: [['React', 'Solid'], ['Tailwind']],
      },
      content: [
        {
          type: 'text',
          text: 'User has answered your questions: "Which framework do you prefer?"="React, Solid", "Which styling tool?"="Tailwind". You can now continue with the user\'s answers in mind.',
        },
      ],
    });
  });

  it('translates declined and cancelled outputs into OpenCode errors', () => {
    expect(
      toOpenCodeQuestionResult({
        nativeInput,
        output: { action: 'declined' },
      }),
    ).toEqual({
      ok: false,
      message: 'The user declined the questions.',
    });
    expect(
      toOpenCodeQuestionResult({
        nativeInput,
        output: { action: 'cancelled' },
      }),
    ).toEqual({
      ok: false,
      message: 'The user cancelled the questions.',
    });
  });

  it('maps between askUserQuestions and question built-in tool names', () => {
    expect(toOpenCodeNativeBuiltinToolName('askUserQuestions')).toBe(
      'question',
    );
    expect(toOpenCodeNativeBuiltinToolName('read')).toBe('read');
    expect(fromOpenCodeNativeBuiltinToolName('question')).toBe(
      'askUserQuestions',
    );
    expect(fromOpenCodeNativeBuiltinToolName('read')).toBe('read');
  });
});
