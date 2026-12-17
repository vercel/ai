import type {
  OutputInterface as Output,
  StreamTextResult as CoreStreamTextResult,
} from '@ai-sdk/core';
import type { Context, ToolSet } from '@ai-sdk/provider-utils';
import type {
  StreamTextUIResponseMethods,
  UIMessageStreamOptions,
} from './stream-text-response';

export type { UIMessageStreamOptions };
export type { TextStreamPart } from '@ai-sdk/core';
export type { TextStreamTextEndPart } from '@ai-sdk/core/internal';

/**
 * A result object for accessing different stream types and additional information.
 */
export interface StreamTextResult<
  TOOLS extends ToolSet,
  RUNTIME_CONTEXT extends Context,
  OUTPUT extends Output,
>
  extends
    CoreStreamTextResult<TOOLS, RUNTIME_CONTEXT, OUTPUT>,
    StreamTextUIResponseMethods {}
