import type { JSONObject } from '@ai-sdk/provider';
import type { ToolResultPart } from './content-part';
import type { ProviderOptions } from './provider-options';
import type { ToolApprovalResponse } from './tool-approval-response';

/**
 * A tool message. It contains the result of one or more tool calls.
 */
export type ToolModelMessage = {
  role: 'tool';
  content: ToolContent;

  /**
   * Additional provider-specific metadata. They are passed through
   * to the provider from the AI SDK and enable provider-specific
   * functionality that can be fully encapsulated in the provider.
   */
  providerOptions?: ProviderOptions;

  /**
   * Additional application-level metadata attached to the message (for example,
   * compaction summary markers or persistence flags). Not forwarded to providers.
   */
  metadata?: JSONObject;
};

/**
 * Content of a tool message. It is an array of tool result parts.
 */
export type ToolContent = Array<ToolResultPart | ToolApprovalResponse>;
