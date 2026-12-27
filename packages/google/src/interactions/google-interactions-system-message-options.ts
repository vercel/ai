import { z } from 'zod/v4';

export const googleInteractionsSystemMessageOptionsSchema = z.object({
  /** Send this message as a system_input, even before the first local user turn. */
  systemInput: z.literal(true).optional(),
  /** Names of registered function tools to add at this point in the conversation. */
  addedTools: z.array(z.string().min(1)).optional(),
  /** Names of registered function tools to remove at this point in the conversation. */
  removedTools: z.array(z.string().min(1)).optional(),
});

/** Per-system-message options for the Gemini Interactions API. */
export type GoogleInteractionsSystemMessageOptions = z.infer<
  typeof googleInteractionsSystemMessageOptionsSchema
>;

export type GoogleInteractionsToolOptions = {
  /**
   * Omit this function from the top-level tools list. Keep it registered in the
   * SDK to validate and execute calls after adding it through addedTools.
   */
  omitFromRequestTools?: boolean;
};
