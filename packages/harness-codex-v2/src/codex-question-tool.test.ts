import { describe, expect, test } from 'vitest';
import {
  toCodexUserInputResponse,
  toHarnessQuestionsInput,
} from './codex-question-tool';

describe('toHarnessQuestionsInput', () => {
  test('translates Codex questions with options, freeform, and secret flags', () => {
    const input = toHarnessQuestionsInput({
      questions: [
        {
          id: 'pkg_manager',
          header: 'Package Mgr',
          question: 'Which package manager should we use?',
          isOther: true,
          isSecret: false,
          options: [
            { label: 'pnpm (Recommended)', description: 'Fast and strict.' },
            { label: 'npm', description: '' },
          ],
        },
        {
          id: 'api_token',
          header: '',
          question: 'Enter the token.',
          isOther: true,
          isSecret: true,
          options: null,
        },
      ],
    });

    expect(input).toMatchInlineSnapshot(`
      {
        "allowPartialAnswers": true,
        "questions": [
          {
            "allowFreeForm": true,
            "allowMultiple": false,
            "header": "Package Mgr",
            "id": "pkg_manager",
            "options": [
              {
                "description": "Fast and strict.",
                "id": "option-1",
                "label": "pnpm (Recommended)",
              },
              {
                "id": "option-2",
                "label": "npm",
              },
            ],
            "question": "Which package manager should we use?",
          },
          {
            "allowFreeForm": {
              "secret": true,
            },
            "allowMultiple": false,
            "id": "api_token",
            "question": "Enter the token.",
          },
        ],
      }
    `);
  });
});

describe('toCodexUserInputResponse', () => {
  const input = toHarnessQuestionsInput({
    questions: [
      {
        id: 'framework',
        header: 'Framework',
        question: 'Which framework?',
        isOther: true,
        isSecret: false,
        options: [
          { label: 'Next.js', description: 'React meta-framework' },
          { label: 'Vite', description: 'Build tool' },
        ],
      },
      {
        id: 'notes',
        header: 'Notes',
        question: 'Any extra notes?',
        isOther: true,
        isSecret: false,
        options: [{ label: 'None', description: 'No notes' }],
      },
    ],
  });

  test('maps option IDs to option labels and includes freeform text', () => {
    expect(
      toCodexUserInputResponse({
        input,
        output: {
          action: 'answered',
          answers: {
            framework: { optionIds: ['option-1', 'unknown-id'] },
            notes: { optionIds: [], freeform: 'Use TypeScript strict mode.' },
          },
        },
      }),
    ).toMatchInlineSnapshot(`
      {
        "answers": {
          "framework": {
            "answers": [
              "Next.js",
            ],
          },
          "notes": {
            "answers": [
              "Use TypeScript strict mode.",
            ],
          },
        },
      }
    `);
  });

  test('preserves partial answers and omits unanswered questions', () => {
    expect(
      toCodexUserInputResponse({
        input,
        output: {
          action: 'partially-answered',
          answers: {
            framework: { optionIds: ['option-2'] },
          },
        },
      }),
    ).toMatchInlineSnapshot(`
      {
        "answers": {
          "framework": {
            "answers": [
              "Vite",
            ],
          },
        },
      }
    `);
  });

  test('returns empty answers when declined or cancelled', () => {
    expect(toCodexUserInputResponse({ input, output: { action: 'declined' } }))
      .toMatchInlineSnapshot(`
      {
        "answers": {},
      }
    `);
    expect(toCodexUserInputResponse({ input, output: { action: 'cancelled' } }))
      .toMatchInlineSnapshot(`
      {
        "answers": {},
      }
    `);
  });
});
