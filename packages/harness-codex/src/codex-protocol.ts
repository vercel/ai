import { z } from 'zod/v4';
import { codexTokenUsageSchema } from './codex-usage';

/**
 * Fields that identify the thread and turn of a notification.
 */
const turnScopeSchema = z.object({
  threadId: z.string(),
  turnId: z.string(),
});

/**
 * Item of a Codex thread, with the fields the adapter reads. Other item types
 * keep only their type and ID.
 */
export const codexItemSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('agentMessage'),
    id: z.string(),
    text: z.string(),
  }),
  z.object({
    type: z.literal('reasoning'),
    id: z.string(),
    summary: z.array(z.string()),
  }),
  z.object({
    type: z.literal('commandExecution'),
    id: z.string(),
    command: z.string(),
    cwd: z.string(),
    status: z.string(),
    processId: z.string().nullish(),
    aggregatedOutput: z.string().nullish(),
    exitCode: z.number().nullish(),
  }),
  z.object({
    type: z.literal('collabAgentToolCall'),
    id: z.string(),
    tool: z.string(),
    senderThreadId: z.string(),
    receiverThreadIds: z.array(z.string()),
    status: z.string(),
    prompt: z.string().nullish(),
  }),
  z.object({
    type: z.literal('subAgentActivity'),
    id: z.string(),
    agentThreadId: z.string(),
    agentPath: z.string(),
    kind: z.string(),
  }),
  z.object({
    type: z.literal('fileChange'),
    id: z.string(),
    changes: z.array(
      z.object({
        path: z.string(),
        kind: z.unknown(),
        diff: z.string().optional(),
      }),
    ),
    status: z.string(),
  }),
  z.object({
    type: z.literal('dynamicToolCall'),
    id: z.string(),
    namespace: z.string().nullish(),
    tool: z.string(),
    arguments: z.unknown(),
    status: z.string(),
  }),
  z.object({
    type: z.literal('webSearch'),
    id: z.string(),
    query: z.string().optional(),
  }),
  z.object({ type: z.literal('contextCompaction'), id: z.string() }),
  z.object({ type: z.literal('mcpToolCall'), id: z.string() }),
  z.object({ type: z.literal('userMessage'), id: z.string() }),
]);

/**
 * Item of a Codex thread.
 */
export type CodexItem = z.infer<typeof codexItemSchema>;

/**
 * Parameters of `item/started` and `item/completed`. Items of types the
 * adapter does not read fail validation and are skipped.
 */
export const codexItemNotificationSchema = turnScopeSchema.extend({
  item: codexItemSchema,
});

/**
 * Parameters of `item/agentMessage/delta`.
 */
export const codexTextDeltaSchema = turnScopeSchema.extend({
  itemId: z.string(),
  delta: z.string(),
});

/**
 * Parameters of `item/reasoning/summaryTextDelta`.
 */
export const codexReasoningDeltaSchema = turnScopeSchema.extend({
  itemId: z.string(),
  delta: z.string(),
  summaryIndex: z.number(),
});

/**
 * Parameters of `thread/tokenUsage/updated`.
 */
export const codexTokenUsageNotificationSchema = turnScopeSchema.extend({
  tokenUsage: z.object({ last: codexTokenUsageSchema }),
});

/**
 * Parameters of `item/tool/call`, a call of a dynamic tool.
 */
export const codexToolCallSchema = turnScopeSchema.extend({
  callId: z.string(),
  namespace: z.string().nullish(),
  tool: z.string(),
  arguments: z.unknown(),
});

/**
 * Parameters of an approval request of a command or a file change.
 */
export const codexApprovalRequestSchema = turnScopeSchema.extend({
  itemId: z.string(),
  approvalId: z.string().nullish(),
  kind: z.string().nullish(),
  command: z.string().nullish(),
  cwd: z.string().nullish(),
});

/**
 * One question sent by Codex in `item/tool/requestUserInput`.
 */
export const codexRequestUserInputQuestionSchema = z.object({
  id: z.string(),
  header: z.string(),
  question: z.string(),
  isOther: z.boolean(),
  isSecret: z.boolean(),
  options: z
    .array(
      z.object({
        label: z.string(),
        description: z.string(),
      }),
    )
    .nullish(),
});

/**
 * One question sent by Codex in `item/tool/requestUserInput`.
 */
export type CodexRequestUserInputQuestion = z.infer<
  typeof codexRequestUserInputQuestionSchema
>;

/**
 * Parameters of `item/tool/requestUserInput`.
 */
export const codexRequestUserInputSchema = turnScopeSchema.extend({
  itemId: z.string(),
  questions: z.array(codexRequestUserInputQuestionSchema),
});

/**
 * Parameters of `item/tool/requestUserInput`.
 */
export type CodexRequestUserInputParams = z.infer<
  typeof codexRequestUserInputSchema
>;

/**
 * Turn of a Codex thread, with the fields the adapter reads.
 */
const codexTurnSchema = z.object({
  id: z.string(),
  status: z.enum(['completed', 'interrupted', 'failed', 'inProgress']),
  error: z.object({ message: z.string() }).nullish(),
});

/**
 * Parameters of `turn/started` and `turn/completed`.
 */
export const codexTurnNotificationSchema = z.object({
  threadId: z.string(),
  turn: codexTurnSchema,
});

/**
 * Result of `thread/start` and `thread/resume`.
 */
export const codexThreadResponseSchema = z.object({
  thread: z.object({ id: z.string() }),
  model: z.string(),
});

/**
 * Result of `skills/list`: the skills Codex loaded for each working
 * directory, by the canonical path of their `SKILL.md`.
 */
export const codexSkillsListResponseSchema = z.object({
  data: z.array(
    z.object({
      skills: z.array(
        z.object({ name: z.string(), path: z.string(), enabled: z.boolean() }),
      ),
    }),
  ),
});

/**
 * Result of `model/list`: the models that Codex knows and the reasoning
 * efforts they support.
 */
export const codexModelListResponseSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      model: z.string(),
      supportedReasoningEfforts: z.array(
        z.object({ reasoningEffort: z.string() }),
      ),
    }),
  ),
});

/**
 * Result of `turn/start`.
 */
export const codexTurnResponseSchema = z.object({
  turn: z.object({ id: z.string() }),
});
