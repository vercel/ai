import { z } from 'zod/v4';
import {
  harnessV2BuiltinTool,
  type HarnessV2BuiltinTool,
} from './harness-v2-builtin-tool';

/**
 * Reserved built-in tool name for asking the user one or more questions.
 *
 * Harness adapters that support user questions must declare this tool under
 * this exact name using {@link HARNESS_V2_QUESTIONS_TOOL} rather than exposing
 * their own native tool name or schema, translating native inputs to
 * {@link HarnessV2QuestionsToolInput} and {@link HarnessV2QuestionsToolOutput}
 * back to their native response format.
 */
export const HARNESS_V2_QUESTIONS_TOOL_NAME = 'askUserQuestions' as const;

const harnessV2QuestionOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  preview: z.string().optional(),
});

const harnessV2QuestionSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  header: z.string().optional(),
  options: z.array(harnessV2QuestionOptionSchema).optional(),
  allowMultiple: z.boolean().optional(),
  allowFreeForm: z
    .union([
      z.boolean(),
      z.object({
        secret: z.boolean(),
      }),
    ])
    .optional(),
});

/**
 * Zod schema for the input of {@link HARNESS_V2_QUESTIONS_TOOL}.
 */
export const harnessV2QuestionsToolInputSchema = z.object({
  allowPartialAnswers: z.boolean(),
  questions: z.array(harnessV2QuestionSchema).min(1),
});

const harnessV2QuestionAnswerSchema = z.object({
  optionIds: z.array(z.string()),
  freeform: z.string().optional(),
});

/**
 * Zod schema for the output of {@link HARNESS_V2_QUESTIONS_TOOL}.
 */
export const harnessV2QuestionsToolOutputSchema = z.discriminatedUnion(
  'action',
  [
    z.object({
      action: z.literal('answered'),
      answers: z.record(z.string(), harnessV2QuestionAnswerSchema),
    }),
    z.object({
      action: z.literal('partially-answered'),
      answers: z.record(z.string(), harnessV2QuestionAnswerSchema),
    }),
    z.object({ action: z.literal('declined') }),
    z.object({ action: z.literal('cancelled') }),
  ],
);

/**
 * Input shape for {@link HARNESS_V2_QUESTIONS_TOOL}.
 */
export type HarnessV2QuestionsToolInput = z.infer<
  typeof harnessV2QuestionsToolInputSchema
>;

/**
 * Output shape for {@link HARNESS_V2_QUESTIONS_TOOL}, supplied by the client to
 * resume a suspended question tool call.
 */
export type HarnessV2QuestionsToolOutput = z.infer<
  typeof harnessV2QuestionsToolOutputSchema
>;

/**
 * Shared built-in tool definition for asking the user one or more questions.
 *
 * Harness adapters that support user questions must include this definition in
 * their `builtinTools` under {@link HARNESS_V2_QUESTIONS_TOOL_NAME}
 * (`'askUserQuestions'`), omit `harnessExecuted` when emitting its `tool-call`
 * stream part, and call `executeBuiltinTool()` without an `execute` callback
 * so the turn suspends until the client supplies a
 * {@link HarnessV2QuestionsToolOutput} result.
 */
export const HARNESS_V2_QUESTIONS_TOOL: HarnessV2BuiltinTool<
  HarnessV2QuestionsToolInput,
  HarnessV2QuestionsToolOutput
> = harnessV2BuiltinTool({
  description: 'Ask the user one or more questions',
  inputSchema: harnessV2QuestionsToolInputSchema,
  outputSchema: harnessV2QuestionsToolOutputSchema,
  replay: 'never',
});
