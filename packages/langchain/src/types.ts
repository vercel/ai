import type { AIMessageChunk } from '@langchain/core/messages';

export interface LangGraphMessageSeen {
  text?: boolean;
  reasoning?: boolean;
  tool?: Set<string>;
}

/**
 * State for LangGraph event processing
 */
export interface LangGraphEventState {
  /** Tracks which message IDs have been seen */
  messageSeen: Map<string, LangGraphMessageSeen>;
  /** Maps message IDs to the LangGraph namespace that emitted them */
  messageNamespaces: Map<string, string[]>;
  /** Accumulates message chunks for later reference */
  messageConcat: Map<string, AIMessageChunk>;
  /** Tracks message IDs observed in each namespace's current LangGraph step */
  messageIdsInCurrentStepByNamespace: Map<string, Set<string>>;
  /** Tracks which tool call IDs have emitted tool-input-start */
  emittedToolCalls: Set<string>;
  /** Tracks tool-input-start chunks emitted in each namespace's current step */
  emittedToolCallsInCurrentStepByNamespace: Map<string, Set<string>>;
  /** Tracks which tool call IDs have emitted complete tool inputs */
  emittedToolInputs: Set<string>;
  /** Tracks complete tool inputs emitted in each namespace's current step */
  emittedToolInputsInCurrentStepByNamespace: Map<string, Set<string>>;
  /** Tracks message IDs whose terminal tool outputs have been emitted */
  emittedToolOutputMessageIds: Set<string>;
  /** Tracks tool call IDs whose terminal outputs have been emitted */
  emittedToolOutputCallIds: Set<string>;
  /** Tracks terminal tool outputs emitted in each namespace's current step */
  emittedToolOutputsInCurrentStepByNamespace: Map<string, Set<string>>;
  /** Tracks tool calls still awaiting a terminal output in each namespace */
  unfinishedToolCallsByNamespace: Map<string, Set<string>>;
  /** Tracks tool inputs that started but have not yet emitted tool-input-available */
  openToolInputsByNamespace: Map<string, Set<string>>;
  /** Maps image IDs to their message IDs (for chunks that don't include the ID) */
  emittedImages: Set<string>;
  /** Tracks message IDs observed in LangGraph `messages` events during this run */
  streamedMessageIds: Set<string>;
  /** Tracks message IDs and reasoning block IDs for which reasoning has already been emitted */
  reasoningEmittedIds: Set<string>;
  /** Maps streamed message IDs to their reasoning block IDs (for dedup if chunk and values message IDs differ) */
  messageReasoningIds: Map<string, string>;
  /** Tracks message IDs present in each namespace's initial `values` snapshot (input/checkpoint state) */
  inputMessageIdsByNamespace: Map<string, Set<string>>;
  /** Maps message ID + tool call index to tool call info (for streaming chunks without ID) */
  toolCallInfoByIndex: Map<string, Map<number, { id: string; name: string }>>;
  /** Tracks each namespace's current LangGraph step */
  currentStepsByNamespace: Map<string, number>;
  /** Maps tool call key (name:argsJson) to tool call ID for HITL interrupt handling */
  emittedToolCallsByKey: Map<string, string>;
  /** Tracks source IDs already emitted to avoid duplicates across messages/values events */
  emittedSourceIds: Set<string>;
}

/**
 * A LangChain citation projected to the fields the AI SDK source parts can carry.
 */
export interface NormalizedCitation {
  url?: string;
  title?: string;
  source?: string;
  citedText?: string;
  startIndex?: number;
  endIndex?: number;
}

/**
 * Type for reasoning content block from LangChain
 */
export interface ReasoningContentBlock {
  type: 'reasoning';
  reasoning: string;
}

/**
 * Type for thinking content block from LangChain (Anthropic-style)
 */
export interface ThinkingContentBlock {
  type: 'thinking';
  thinking: string;
  signature?: string;
}

/**
 * Type for GPT-5 reasoning output block
 */
export interface GPT5ReasoningOutput {
  id: string;
  type: 'reasoning';
  summary: {
    type: 'summary_text';
    text: string;
  }[];
}

/**
 * Type for image generation tool outputs from LangChain/OpenAI
 */
export interface ImageGenerationOutput {
  id: string;
  type: 'image_generation_call';
  status: string;
  result?: string; // base64 image data
  revised_prompt?: string;
  size?: string;
  output_format?: string;
  quality?: string;
  background?: string;
}
