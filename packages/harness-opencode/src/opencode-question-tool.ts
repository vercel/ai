import {
  HARNESS_V2_QUESTIONS_TOOL_NAME,
  type HarnessV2QuestionsToolInput,
  type HarnessV2QuestionsToolOutput,
} from '@ai-sdk/harness';

/**
 * Native OpenCode tool name for asking the user structured questions.
 */
export const OPENCODE_NATIVE_QUESTION_TOOL_NAME = 'question' as const;

/**
 * Single answer option in OpenCode's native `question` input.
 */
type OpenCodeNativeQuestionOption = {
  /**
   * Display label of the option.
   */
  readonly label: string;

  /**
   * Optional explanation of the option.
   */
  readonly description?: string;
};

/**
 * Single question entry in OpenCode's native `question` input.
 */
type OpenCodeNativeQuestion = {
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
  readonly options?: ReadonlyArray<OpenCodeNativeQuestionOption>;

  /**
   * Whether the user may select more than one option.
   */
  readonly multiple?: boolean;
};

/**
 * Normalized shape of OpenCode's native `question` tool input.
 */
type OpenCodeNativeQuestionInput = {
  /**
   * Questions requested by OpenCode.
   */
  readonly questions: ReadonlyArray<OpenCodeNativeQuestion>;
};

/**
 * Extracts OpenCode's native `question` tool input when it has the expected
 * `questions` array shape.
 */
function asOpenCodeQuestionInput(
  value: unknown,
): OpenCodeNativeQuestionInput | undefined {
  if (typeof value !== 'object' || value == null) return undefined;
  const candidate = value as { questions?: unknown };
  if (!Array.isArray(candidate.questions) || candidate.questions.length === 0) {
    return undefined;
  }
  const questions: OpenCodeNativeQuestion[] = [];
  for (const raw of candidate.questions) {
    if (typeof raw !== 'object' || raw == null) return undefined;
    const item = raw as {
      question?: unknown;
      header?: unknown;
      options?: unknown;
      multiple?: unknown;
    };
    if (typeof item.question !== 'string' || item.question.length === 0) {
      return undefined;
    }
    const options: OpenCodeNativeQuestionOption[] = [];
    if (Array.isArray(item.options)) {
      for (const rawOption of item.options) {
        if (typeof rawOption !== 'object' || rawOption == null) continue;
        const opt = rawOption as { label?: unknown; description?: unknown };
        if (typeof opt.label !== 'string' || opt.label.length === 0) continue;
        const option: { label: string; description?: string } = {
          label: opt.label,
        };
        if (typeof opt.description === 'string') {
          option.description = opt.description;
        }
        options.push(option);
      }
    }
    const question: {
      question: string;
      header?: string;
      options?: ReadonlyArray<OpenCodeNativeQuestionOption>;
      multiple?: boolean;
    } = { question: item.question };
    if (typeof item.header === 'string') {
      question.header = item.header;
    }
    if (options.length > 0) {
      question.options = options;
    }
    if (typeof item.multiple === 'boolean') {
      question.multiple = item.multiple;
    }
    questions.push(question);
  }
  return { questions };
}

/**
 * Translates OpenCode's native `question` tool input into
 * {@link HarnessV2QuestionsToolInput}.
 */
export function toHarnessQuestionsInput(options: {
  /**
   * Raw input passed by OpenCode to its native `question` tool.
   */
  nativeInput: unknown;
}): HarnessV2QuestionsToolInput | undefined {
  const parsed = asOpenCodeQuestionInput(options.nativeInput);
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
          return mappedOption;
        });
      }
      if (question.multiple !== undefined) {
        entry.allowMultiple = question.multiple;
      }
      return entry;
    }),
  };
}

/**
 * Translates a {@link HarnessV2QuestionsToolOutput} client result into the
 * `{ ok, output, content }` / `{ ok: false, message }` result expected by
 * OpenCode's wrapped `question` tool execution.
 */
export function toOpenCodeQuestionResult(options: {
  /**
   * Raw native input originally passed by OpenCode to its `question` tool.
   */
  nativeInput: unknown;

  /**
   * Validated `askUserQuestions` output supplied by the client.
   */
  output: HarnessV2QuestionsToolOutput;
}):
  | {
      readonly ok: true;
      readonly output: { readonly answers: string[][] };
      readonly content: readonly {
        readonly type: 'text';
        readonly text: string;
      }[];
    }
  | { readonly ok: false; readonly message: string } {
  const { nativeInput, output } = options;
  if (output.action === 'declined' || output.action === 'cancelled') {
    return {
      ok: false,
      message: `The user ${output.action} the questions.`,
    };
  }

  const parsed = asOpenCodeQuestionInput(nativeInput);
  const questions = parsed?.questions ?? [];
  const answers: string[][] = [];
  const formattedPairs: string[] = [];

  for (let i = 0; i < questions.length; i++) {
    const question = questions[i];
    const questionId = `question-${i + 1}`;
    const answer = output.answers[questionId];
    const values: string[] = [];

    if (answer != null) {
      for (const optionId of answer.optionIds) {
        const match = /^option-(\d+)$/.exec(optionId);
        if (match == null) continue;
        const optionIndex = Number(match[1]) - 1;
        const option = question.options?.[optionIndex];
        if (option != null) {
          values.push(option.label);
        }
      }
      if (answer.freeform !== undefined && answer.freeform.length > 0) {
        values.push(answer.freeform);
      }
    }

    answers.push(values);
    const formattedAnswer =
      values.length > 0 ? values.join(', ') : 'Unanswered';
    formattedPairs.push(`"${question.question}"="${formattedAnswer}"`);
  }

  return {
    ok: true,
    output: { answers },
    content: [
      {
        type: 'text',
        text: `User has answered your questions: ${formattedPairs.join(', ')}. You can now continue with the user's answers in mind.`,
      },
    ],
  };
}

/**
 * Maps an exposed `HarnessV2` built-in tool name to OpenCode's native tool
 * name (`askUserQuestions` -> `question`).
 */
export function toOpenCodeNativeBuiltinToolName(name: string): string {
  return name === HARNESS_V2_QUESTIONS_TOOL_NAME
    ? OPENCODE_NATIVE_QUESTION_TOOL_NAME
    : name;
}

/**
 * Maps an OpenCode native built-in tool name to its exposed `HarnessV2`
 * built-in tool name (`question` -> `askUserQuestions`).
 */
export function fromOpenCodeNativeBuiltinToolName(name: string): string {
  return name === OPENCODE_NATIVE_QUESTION_TOOL_NAME
    ? HARNESS_V2_QUESTIONS_TOOL_NAME
    : name;
}
