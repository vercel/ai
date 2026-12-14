import { describe, expect, it } from 'vitest';
import {
  toClaudeCodeNativeBuiltinToolName,
  toClaudeCodeQuestionResult,
  toHarnessQuestionsInput,
} from './claude-code-question-tool';

describe('claude-code-question-tool', () => {
  const nativeInput = {
    questions: [
      {
        header: 'Framework',
        question: 'Which framework do you prefer?',
        options: [
          {
            label: 'React',
            description: 'Component library',
            preview: '<App />',
          },
          { label: 'Vue', description: 'Progressive framework' },
        ],
        multiSelect: true,
      },
      {
        header: 'Runtime',
        question: 'Which runtime?',
        options: [{ label: 'Node.js', description: 'Standard runtime' }],
        multiSelect: false,
      },
    ],
  };

  it('translates Claude Code AskUserQuestion input into HarnessV2QuestionsToolInput', () => {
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
              preview: '<App />',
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
          header: 'Runtime',
          question: 'Which runtime?',
          options: [
            {
              id: 'option-1',
              label: 'Node.js',
              description: 'Standard runtime',
            },
          ],
          allowMultiple: false,
          allowFreeForm: true,
        },
      ],
    });
  });

  it('translates answered output into updatedInput with answers and annotations', () => {
    expect(
      toClaudeCodeQuestionResult({
        nativeInput,
        output: {
          action: 'answered',
          answers: {
            'question-1': {
              optionIds: ['option-1', 'option-2'],
              freeform: 'Prefer React for large apps',
            },
            'question-2': {
              optionIds: [],
              freeform: 'Bun',
            },
          },
        },
      }),
    ).toEqual({
      behavior: 'allow',
      updatedInput: {
        ...nativeInput,
        answers: {
          'Which framework do you prefer?': 'React, Vue',
          'Which runtime?': 'Bun',
        },
        annotations: {
          'Which framework do you prefer?': {
            notes: 'Prefer React for large apps',
          },
        },
      },
    });
  });

  it('translates declined and cancelled outputs into deny decisions', () => {
    expect(
      toClaudeCodeQuestionResult({
        nativeInput,
        output: { action: 'declined' },
      }),
    ).toEqual({
      behavior: 'deny',
      message: 'The user declined the questions.',
    });
    expect(
      toClaudeCodeQuestionResult({
        nativeInput,
        output: { action: 'cancelled' },
      }),
    ).toEqual({
      behavior: 'deny',
      message: 'The user cancelled the questions.',
    });
  });

  it('maps askUserQuestions to AskUserQuestion', () => {
    expect(toClaudeCodeNativeBuiltinToolName('askUserQuestions')).toBe(
      'AskUserQuestion',
    );
    expect(toClaudeCodeNativeBuiltinToolName('Bash')).toBe('Bash');
  });
});
