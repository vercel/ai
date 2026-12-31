import type {
  HarnessV2QuestionsToolInput,
  HarnessV2QuestionsToolOutput,
} from '@ai-sdk/harness';
import type { CodexRequestUserInputQuestion } from './codex-protocol';

/**
 * Native tool name that Codex uses when requesting multiple-choice or
 * free-form input from the user.
 */
export const CODEX_NATIVE_QUESTION_TOOL_NAME = 'request_user_input' as const;

/**
 * Response payload sent back to Codex for `item/tool/requestUserInput`.
 */
export type CodexUserInputResponse = {
  /**
   * Answers keyed by question ID.
   */
  answers: Record<
    string,
    {
      /**
       * Selected option labels and/or free-form text for the question.
       */
      answers: string[];
    }
  >;
};

/**
 * Translates Codex's `item/tool/requestUserInput` questions into the shared
 * `askUserQuestions` built-in tool input shape.
 */
export function toHarnessQuestionsInput(options: {
  questions: ReadonlyArray<CodexRequestUserInputQuestion>;
}): HarnessV2QuestionsToolInput {
  return {
    allowPartialAnswers: true,
    questions: options.questions.map(question => {
      const mappedOptions =
        question.options != null && question.options.length > 0
          ? question.options.map((option, index) => ({
              id: `option-${index + 1}`,
              label: option.label,
              ...(option.description.length > 0 && {
                description: option.description,
              }),
            }))
          : undefined;

      return {
        id: question.id,
        question: question.question,
        ...(question.header.length > 0 && { header: question.header }),
        ...(mappedOptions != null && { options: mappedOptions }),
        allowMultiple: false,
        allowFreeForm: question.isSecret ? { secret: true } : question.isOther,
      };
    }),
  };
}

/**
 * Translates the client's `askUserQuestions` output back into Codex's
 * `ToolRequestUserInputResponse` payload.
 */
export function toCodexUserInputResponse(options: {
  input: HarnessV2QuestionsToolInput;
  output: HarnessV2QuestionsToolOutput;
}): CodexUserInputResponse {
  const { input, output } = options;
  if (output.action === 'declined' || output.action === 'cancelled') {
    return { answers: {} };
  }

  const answers: CodexUserInputResponse['answers'] = Object.create(null);
  for (const question of input.questions) {
    const answer = output.answers[question.id];
    if (answer == null) continue;

    const optionLabels = new Map(
      (question.options ?? []).map(option => [option.id, option.label]),
    );
    const values: string[] = [];
    for (const optionId of answer.optionIds) {
      const label = optionLabels.get(optionId);
      if (label != null) values.push(label);
    }
    if (answer.freeform != null && answer.freeform.length > 0) {
      values.push(answer.freeform);
    }
    answers[question.id] = { answers: values };
  }

  return { answers };
}
