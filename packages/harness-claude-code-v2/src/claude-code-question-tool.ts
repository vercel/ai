import {
  HARNESS_V2_QUESTIONS_TOOL_NAME,
  type HarnessV2QuestionsToolInput,
  type HarnessV2QuestionsToolOutput,
} from '@ai-sdk/harness';

/**
 * Native Claude Code tool name for asking the user structured questions.
 */
export const CLAUDE_CODE_NATIVE_QUESTION_TOOL_NAME = 'AskUserQuestion' as const;

/**
 * Single answer option in Claude Code's native `AskUserQuestion` input.
 */
type ClaudeCodeNativeQuestionOption = {
  /**
   * Display label of the option.
   */
  readonly label: string;

  /**
   * Optional explanation of the option.
   */
  readonly description?: string;

  /**
   * Optional preview snippet for the option.
   */
  readonly preview?: string;
};

/**
 * Single question entry in Claude Code's native `AskUserQuestion` input.
 */
type ClaudeCodeNativeQuestion = {
  /**
   * Question text shown to the user.
   */
  readonly question: string;

  /**
   * Optional short header for the question.
   */
  readonly header?: string;

  /**
   * Optional list of selectable options.
   */
  readonly options?: ReadonlyArray<ClaudeCodeNativeQuestionOption>;

  /**
   * Whether the user may select more than one option.
   */
  readonly multiSelect?: boolean;
};

/**
 * Normalized shape of Claude Code's native `AskUserQuestion` tool input.
 */
type ClaudeCodeNativeQuestionInput = {
  /**
   * Questions requested by Claude Code.
   */
  readonly questions: ReadonlyArray<ClaudeCodeNativeQuestion>;
  readonly [key: string]: unknown;
};

/**
 * Decision returned to Claude Code (`PreToolUse` / `canUseTool`) for an
 * `AskUserQuestion` tool call.
 */
export type ClaudeCodeQuestionResult =
  | {
      /**
       * Allows `AskUserQuestion` to complete with the user's answers.
       */
      readonly behavior: 'allow';

      /**
       * Updated native input carrying `answers` and optional `annotations`.
       */
      readonly updatedInput: Record<string, unknown>;
    }
  | {
      /**
       * Denies `AskUserQuestion` when the user declined or cancelled.
       */
      readonly behavior: 'deny';

      /**
       * Denial message reported to Claude Code.
       */
      readonly message: string;
    };

/**
 * Extracts Claude Code's native `AskUserQuestion` input when it has the
 * expected `questions` array shape.
 */
function asClaudeCodeQuestionInput(
  value: unknown,
): ClaudeCodeNativeQuestionInput | undefined {
  if (typeof value !== 'object' || value == null) return undefined;
  const candidate = value as { questions?: unknown };
  if (!Array.isArray(candidate.questions) || candidate.questions.length === 0) {
    return undefined;
  }
  const questions: ClaudeCodeNativeQuestion[] = [];
  for (const raw of candidate.questions) {
    if (typeof raw !== 'object' || raw == null) return undefined;
    const item = raw as {
      question?: unknown;
      header?: unknown;
      options?: unknown;
      multiSelect?: unknown;
    };
    if (typeof item.question !== 'string' || item.question.length === 0) {
      return undefined;
    }
    const options: ClaudeCodeNativeQuestionOption[] = [];
    if (Array.isArray(item.options)) {
      for (const rawOption of item.options) {
        if (typeof rawOption !== 'object' || rawOption == null) continue;
        const opt = rawOption as {
          label?: unknown;
          description?: unknown;
          preview?: unknown;
        };
        if (typeof opt.label !== 'string' || opt.label.length === 0) continue;
        const option: {
          label: string;
          description?: string;
          preview?: string;
        } = { label: opt.label };
        if (typeof opt.description === 'string') {
          option.description = opt.description;
        }
        if (typeof opt.preview === 'string') {
          option.preview = opt.preview;
        }
        options.push(option);
      }
    }
    const question: {
      question: string;
      header?: string;
      options?: ReadonlyArray<ClaudeCodeNativeQuestionOption>;
      multiSelect?: boolean;
    } = { question: item.question };
    if (typeof item.header === 'string') {
      question.header = item.header;
    }
    if (options.length > 0) {
      question.options = options;
    }
    if (typeof item.multiSelect === 'boolean') {
      question.multiSelect = item.multiSelect;
    }
    questions.push(question);
  }
  return {
    ...(value as Record<string, unknown>),
    questions,
  };
}

/**
 * Translates Claude Code's native `AskUserQuestion` tool input into
 * {@link HarnessV2QuestionsToolInput}.
 */
export function toHarnessQuestionsInput(options: {
  /**
   * Raw input passed by Claude Code to its native `AskUserQuestion` tool.
   */
  nativeInput: unknown;
}): HarnessV2QuestionsToolInput | undefined {
  const parsed = asClaudeCodeQuestionInput(options.nativeInput);
  if (parsed == null) return undefined;

  return {
    allowPartialAnswers: true,
    questions: parsed.questions.map((question, questionIndex) => {
      const entry: HarnessV2QuestionsToolInput['questions'][number] = {
        id: `question-${questionIndex + 1}`,
        question: question.question,
        allowFreeForm: true,
      };
      if (question.header !== undefined) {
        entry.header = question.header;
      }
      if (question.options !== undefined) {
        entry.options = question.options.map((option, optionIndex) => {
          const mappedOption: NonNullable<
            HarnessV2QuestionsToolInput['questions'][number]['options']
          >[number] = {
            id: `option-${optionIndex + 1}`,
            label: option.label,
          };
          if (option.description !== undefined) {
            mappedOption.description = option.description;
          }
          if (option.preview !== undefined) {
            mappedOption.preview = option.preview;
          }
          return mappedOption;
        });
      }
      if (question.multiSelect !== undefined) {
        entry.allowMultiple = question.multiSelect;
      }
      return entry;
    }),
  };
}

/**
 * Translates a {@link HarnessV2QuestionsToolOutput} client result into the
 * `allow` (`updatedInput`) or `deny` decision expected by Claude Code's
 * `AskUserQuestion` hook / permission prompt.
 */
export function toClaudeCodeQuestionResult(options: {
  /**
   * Raw native input originally passed by Claude Code to `AskUserQuestion`.
   */
  nativeInput: unknown;

  /**
   * Validated `askUserQuestions` output supplied by the client.
   */
  output: HarnessV2QuestionsToolOutput;
}): ClaudeCodeQuestionResult {
  const { nativeInput, output } = options;
  if (output.action === 'declined' || output.action === 'cancelled') {
    return {
      behavior: 'deny',
      message: `The user ${output.action} the questions.`,
    };
  }

  const parsed = asClaudeCodeQuestionInput(nativeInput);
  const questions = parsed?.questions ?? [];
  const answers: Record<string, string> = Object.create(null);
  const annotations: Record<string, { notes: string }> = Object.create(null);

  for (let i = 0; i < questions.length; i++) {
    const question = questions[i];
    const questionId = `question-${i + 1}`;
    const answer = output.answers[questionId];
    if (answer == null) continue;

    const selectedLabels: string[] = [];
    for (const optionId of answer.optionIds) {
      const match = /^option-(\d+)$/.exec(optionId);
      if (match == null) continue;
      const optionIndex = Number(match[1]) - 1;
      const option = question.options?.[optionIndex];
      if (option != null) {
        selectedLabels.push(option.label);
      }
    }

    const freeform =
      answer.freeform !== undefined && answer.freeform.length > 0
        ? answer.freeform
        : undefined;

    if (selectedLabels.length > 0) {
      answers[question.question] = question.multiSelect
        ? selectedLabels.join(', ')
        : selectedLabels[0];
      if (freeform !== undefined) {
        annotations[question.question] = { notes: freeform };
      }
    } else if (freeform !== undefined) {
      answers[question.question] = freeform;
    }
  }

  const baseInput =
    typeof nativeInput === 'object' && nativeInput != null
      ? (nativeInput as Record<string, unknown>)
      : {};
  const updatedInput: Record<string, unknown> = Object.assign(
    Object.create(null),
    baseInput,
    { answers },
  );
  if (Object.keys(annotations).length > 0) {
    updatedInput.annotations = annotations;
  }

  return {
    behavior: 'allow',
    updatedInput,
  };
}

/**
 * Maps an exposed `HarnessV2` built-in tool name to Claude Code's native tool
 * name (`askUserQuestions` -> `AskUserQuestion`).
 */
export function toClaudeCodeNativeBuiltinToolName(name: string): string {
  return name === HARNESS_V2_QUESTIONS_TOOL_NAME
    ? CLAUDE_CODE_NATIVE_QUESTION_TOOL_NAME
    : name;
}
