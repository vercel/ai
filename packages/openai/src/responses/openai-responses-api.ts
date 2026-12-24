import type { JSONObject, JSONSchema7, JSONValue } from '@ai-sdk/provider';
import {
  isRecord,
  lazySchema,
  zodSchema,
  type InferSchema,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';
import type { OpenAIResponsesToolResultOptions } from './openai-responses-language-model-options';
import type { OpenAIResponsesTextFormat } from './openai-responses-text-format';

let cachedJsonValueSchema: z.ZodType<JSONValue> | undefined;
const jsonValueSchema = (): z.ZodType<JSONValue> =>
  (cachedJsonValueSchema ??= z.lazy(() =>
    z.union([
      z.string(),
      z.number(),
      z.boolean(),
      z.null(),
      z.array(jsonValueSchema()),
      z.record(z.string(), jsonValueSchema().optional()),
    ]),
  ));

const jsonObjectSchema = () =>
  z.record(z.string(), jsonValueSchema().optional());

const openaiResponsesInputTransformationSchema = () =>
  z.object({
    id: z.string().nullish(),
    type: z.string(),
    action: z.string(),
    reason: z.string(),
  });

export type OpenAIResponsesInputTransformation = z.infer<
  ReturnType<typeof openaiResponsesInputTransformationSchema>
>;

const openaiResponsesPromptCacheDiagnosticsSchema = () =>
  z.object({
    type: z.string(),
    reason: z.string().nullish(),
    cache_missed_tokens: z.number().nullish(),
    comparison_reusable_tokens: z.number().nullish(),
  });

export type OpenAIResponsesPromptCacheDiagnostics = z.infer<
  ReturnType<typeof openaiResponsesPromptCacheDiagnosticsSchema>
>;

const openaiResponsesUsageSchema = () =>
  z.intersection(
    jsonObjectSchema(),
    z.object({
      input_tokens: z.number(),
      input_tokens_details: z
        .intersection(
          jsonObjectSchema(),
          z.object({
            cached_tokens: z.number().nullish(),
            cache_write_tokens: z.number().nullish(),
            cache_write_tokens_details: z
              .intersection(
                jsonObjectSchema(),
                z.object({
                  ttl_30m_tokens: z.number().nullish(),
                  ttl_12h_tokens: z.number().nullish(),
                }),
              )
              .nullish(),
            orchestration_input_tokens: z.number().nullish(),
            orchestration_input_cached_tokens: z.number().nullish(),
          }),
        )
        .nullish(),
      output_tokens: z.number(),
      output_tokens_details: z
        .intersection(
          jsonObjectSchema(),
          z.object({
            reasoning_tokens: z.number().nullish(),
            orchestration_output_tokens: z.number().nullish(),
          }),
        )
        .nullish(),
      total_tokens: z.number().optional(),
    }),
  );

const openaiResponsesComputerSafetyCheckSchema = () =>
  z.object({
    id: z.string(),
    code: z.string().nullish(),
    message: z.string().nullish(),
  });

const openaiResponsesComputerActionSchema = () =>
  z.discriminatedUnion('type', [
    z.object({
      type: z.literal('click'),
      button: z.enum(['left', 'right', 'wheel', 'back', 'forward']),
      x: z.number(),
      y: z.number(),
      keys: z.array(z.string()).nullish(),
    }),
    z.object({
      type: z.literal('double_click'),
      x: z.number(),
      y: z.number(),
      keys: z.array(z.string()).nullish(),
    }),
    z.object({
      type: z.literal('drag'),
      path: z.array(z.object({ x: z.number(), y: z.number() })),
      keys: z.array(z.string()).nullish(),
    }),
    z.object({
      type: z.literal('keypress'),
      keys: z.array(z.string()),
    }),
    z.object({
      type: z.literal('move'),
      x: z.number(),
      y: z.number(),
      keys: z.array(z.string()).nullish(),
    }),
    z.object({
      type: z.literal('screenshot'),
    }),
    z.object({
      type: z.literal('scroll'),
      x: z.number(),
      y: z.number(),
      scroll_x: z.number(),
      scroll_y: z.number(),
      keys: z.array(z.string()).nullish(),
    }),
    z.object({
      type: z.literal('type'),
      text: z.string(),
    }),
    z.object({
      type: z.literal('wait'),
    }),
  ]);

const openaiResponsesComputerCallSchema = () =>
  z.object({
    type: z.literal('computer_call'),
    id: z.string(),
    call_id: z.string().nullish(),
    status: z.enum(['in_progress', 'completed', 'incomplete']),
    action: openaiResponsesComputerActionSchema().nullish(),
    actions: z.array(openaiResponsesComputerActionSchema()).nullish(),
    pending_safety_checks: z
      .array(openaiResponsesComputerSafetyCheckSchema())
      .nullish(),
  });

const openaiResponsesToolCallerSchema = () =>
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('direct') }),
    z.object({
      type: z.literal('program'),
      caller_id: z.string(),
    }),
  ]);

const openaiResponsesProgramSchema = () =>
  z.object({
    type: z.literal('program'),
    id: z.string(),
    call_id: z.string(),
    code: z.string(),
    fingerprint: z.string(),
  });

const openaiResponsesProgramOutputSchema = () =>
  z.object({
    type: z.literal('program_output'),
    id: z.string(),
    call_id: z.string(),
    result: z.string(),
    status: z.enum(['completed', 'incomplete']),
  });

const openaiResponsesVideoFrameCropSchema = () =>
  z.object({
    x: z.number(),
    y: z.number(),
    width: z.number(),
    height: z.number(),
  });

const openaiResponsesVideoFrameSizeSchema = () =>
  z.object({
    width: z.number(),
    height: z.number(),
  });

const openaiResponsesVideoMetadataCallSchema = () =>
  z.object({
    type: z.literal('video_metadata_call'),
    id: z.string(),
    call_id: z.string(),
    execution: z.enum(['client', 'server']),
    file_id: z.string().nullish(),
    video_id: z.string().nullish(),
  });

const openaiResponsesVideoMetadataOutputSchema = () =>
  z.union([
    z.string(),
    z.object({
      duration_seconds: z.number(),
      has_audio: z.boolean(),
      height: z.number(),
      width: z.number(),
      source_fps: z.number().nullish(),
    }),
  ]);

const openaiResponsesVideoMetadataCallOutputSchema = () =>
  z.object({
    type: z.literal('video_metadata_call_output'),
    id: z.string(),
    call_id: z.string(),
    execution: z.enum(['client', 'server']),
    output: openaiResponsesVideoMetadataOutputSchema().nullish(),
  });

const openaiResponsesVideoReadCallSchema = () =>
  z.object({
    type: z.literal('video_read_call'),
    id: z.string(),
    call_id: z.string(),
    status: z.enum(['in_progress', 'completed', 'incomplete']),
    execution: z.enum(['client', 'server']).nullish(),
    file_id: z.string().nullish(),
    video_id: z.string().nullish(),
    start_seconds: z.number().nullish(),
    end_seconds: z.number().nullish(),
    modalities: z.array(z.enum(['frames', 'audio'])).nullish(),
    frames: z
      .object({
        fps: z.number(),
        crop: openaiResponsesVideoFrameCropSchema().nullish(),
        size: openaiResponsesVideoFrameSizeSchema().nullish(),
      })
      .nullish(),
    compression: z.number().nullish(),
  });

const openaiResponsesVideoReadOutputSchema = () =>
  z.union([
    z.string(),
    z.object({
      frames: z
        .array(
          z.object({
            timestamp_seconds: z.number(),
            image_url: z.string().nullish(),
          }),
        )
        .nullish(),
      audio: z
        .object({
          start_seconds: z.number(),
          audio_url: z.string().nullish(),
        })
        .nullish(),
    }),
  ]);

const openaiResponsesVideoReadCallOutputSchema = () =>
  z.object({
    type: z.literal('video_read_call_output'),
    id: z.string(),
    call_id: z.string(),
    execution: z.enum(['client', 'server']),
    status: z.enum(['in_progress', 'completed', 'incomplete']),
    output: openaiResponsesVideoReadOutputSchema().nullish(),
  });

const openaiResponsesLocalShellCallSchema = () =>
  z.object({
    type: z.literal('local_shell_call'),
    id: z.string(),
    call_id: z.string(),
    action: z.object({
      type: z.literal('exec'),
      command: z.array(z.string()),
      timeout_ms: z.number().optional(),
      user: z.string().optional(),
      working_directory: z.string().optional(),
      env: z.record(z.string(), z.string()).optional(),
    }),
  });

export type OpenAIResponsesInput = Array<OpenAIResponsesInputItem>;

export type OpenAIResponsesInputItem =
  | OpenAIResponsesSystemMessage
  | OpenAIResponsesUserMessage
  | OpenAIResponsesAssistantMessage
  | OpenAIResponsesFunctionCall
  | OpenAIResponsesFunctionCallOutput
  | {
      type: 'additional_tools';
      role: 'developer';
      tools: NonNullable<OpenAIResponsesToolResultOptions['additionalTools']>;
    }
  | OpenAIResponsesProgram
  | OpenAIResponsesProgramOutput
  | OpenAIResponsesCustomToolCall
  | OpenAIResponsesCustomToolCallOutput
  | OpenAIResponsesMcpApprovalResponse
  | OpenAIResponsesComputerCall
  | OpenAIResponsesComputerCallOutput
  | OpenAIResponsesLocalShellCall
  | OpenAIResponsesLocalShellCallOutput
  | OpenAIResponsesShellCall
  | OpenAIResponsesShellCallOutput
  | OpenAIResponsesApplyPatchCall
  | OpenAIResponsesApplyPatchCallOutput
  | OpenAIResponsesToolSearchCall
  | OpenAIResponsesToolSearchOutput
  | OpenAIResponsesVideoMetadataCall
  | OpenAIResponsesVideoMetadataCallOutput
  | OpenAIResponsesVideoReadCall
  | OpenAIResponsesVideoReadCallOutput
  | OpenAIResponsesCodeInterpreterCall
  | OpenAIResponsesWebSearchCall
  | OpenAIResponsesReasoning
  | OpenAIResponsesItemReference
  | OpenAIResponsesCompactionItem
  | OpenAIResponsesConfigurationUpdate
  | OpenAIResponsesCompactionTrigger;

export type OpenAIResponsesIncludeValue =
  | 'web_search_call.action.sources'
  | 'web_search_call.results'
  | 'code_interpreter_call.outputs'
  | 'computer_call_output.output.image_url'
  | 'file_search_call.results'
  | 'message.input_image.image_url'
  | 'message.output_text.logprobs'
  | 'reasoning.encrypted_content';

export type OpenAIResponsesIncludeOptions =
  | Array<OpenAIResponsesIncludeValue>
  | undefined
  | null;

export type OpenAIResponsesApplyPatchOperationDiffDeltaChunk = {
  type: 'response.apply_patch_call_operation_diff.delta';
  item_id: string;
  output_index: number;
  delta: string;
  obfuscation?: string | null;
};

export type OpenAIResponsesApplyPatchOperationDiffDoneChunk = {
  type: 'response.apply_patch_call_operation_diff.done';
  item_id: string;
  output_index: number;
  diff: string;
};

export type OpenAIResponsesPromptCacheBreakpoint = {
  mode: 'explicit';
  ttl?: '30m' | '12h';
};

export type OpenAIResponsesSystemMessage = {
  type?: 'message';
  role: 'system' | 'developer';
  content:
    | string
    | Array<{
        type: 'input_text';
        text: string;
        prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
      }>;
};

export type OpenAIResponsesInputAudioFormat =
  | {
      type:
        | 'audio/wav'
        | 'audio/mpeg'
        | 'audio/mp4'
        | 'audio/webm'
        | 'audio/ogg';
    }
  | {
      type: 'audio/pcm';
      sample_rate: number;
    };

export type OpenAIResponsesUserMessage = {
  type?: 'message';
  role: 'user';
  content: Array<
    | {
        type: 'input_text';
        text: string;
        prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
      }
    | {
        type: 'input_image';
        image_url: string;
        prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
      }
    | {
        type: 'input_image';
        file_id: string;
        prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
      }
    | {
        type: 'input_file';
        file_url: string;
        prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
      }
    | {
        type: 'input_file';
        filename: string;
        file_data: string;
        prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
      }
    | {
        type: 'input_file';
        file_id: string;
        prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
      }
    | {
        type: 'input_audio';
        audio_url: string;
        format?: OpenAIResponsesInputAudioFormat;
        prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
      }
    | {
        type: 'input_audio';
        file_id: string;
        format?: OpenAIResponsesInputAudioFormat;
        prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
      }
    | {
        type: 'input_video_reference';
        execution: 'server';
        file_id: string;
      }
    | {
        type: 'input_video_reference';
        execution: 'client';
        video_id: string;
      }
  >;
};

export type OpenAIResponsesAssistantMessage = {
  type?: 'message';
  role: 'assistant';
  content: string;
  phase?: 'commentary' | 'final_answer' | null;
};

export type OpenAIResponsesFunctionCall = {
  type: 'function_call';
  call_id: string;
  name: string;
  arguments: string;
  async?: boolean;
  id?: string;
  namespace?: string;
  caller?: OpenAIResponsesToolCaller;
};

export type OpenAIResponsesFunctionCallOutput = {
  type: 'function_call_output';
  call_id: string;
  output:
    | string
    | Array<
        | {
            type: 'input_text';
            text: string;
            prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
          }
        | {
            type: 'input_image';
            image_url: string;
            prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
          }
        | {
            type: 'input_image';
            file_id: string;
            prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
          }
        | {
            type: 'input_file';
            filename: string;
            file_data: string;
            prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
          }
        | {
            type: 'input_file';
            file_url: string;
            prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
          }
        | {
            type: 'input_file';
            file_id: string;
            prompt_cache_breakpoint?: OpenAIResponsesPromptCacheBreakpoint;
          }
      >;
  caller?: OpenAIResponsesToolCaller;
};

export type OpenAIResponsesToolCaller =
  | { type: 'direct' }
  | { type: 'program'; caller_id: string };

export type OpenAIResponsesProgram = {
  type: 'program';
  id: string;
  call_id: string;
  code: string;
  fingerprint: string;
};

export type OpenAIResponsesProgramOutput = {
  type: 'program_output';
  id: string;
  call_id: string;
  result: string;
  status: 'completed' | 'incomplete';
};

export type OpenAIResponsesCodeInterpreterCall = {
  type: 'code_interpreter_call';
  id: string;
  status: 'completed';
  code: string | null;
  container_id: string;
  outputs: Array<
    { type: 'logs'; logs: string } | { type: 'image'; url: string }
  > | null;
};

export type OpenAIResponsesWebSearchCall = {
  type: 'web_search_call';
  id: string;
  status: 'completed';
  action?: OpenAIResponsesWebSearchAction;
  results?: Array<OpenAIResponsesWebSearchResult>;
};

export type OpenAIResponsesCustomToolCall = {
  type: 'custom_tool_call';
  id?: string;
  call_id: string;
  name: string;
  input: string;
  async?: boolean;
};

export type OpenAIResponsesCustomToolCallOutput = {
  type: 'custom_tool_call_output';
  call_id: string;
  output: OpenAIResponsesFunctionCallOutput['output'];
};

export type OpenAIResponsesMcpApprovalResponse = {
  type: 'mcp_approval_response';
  approval_request_id: string;
  approve: boolean;
};

export type OpenAIResponsesComputerAction = InferSchema<
  ReturnType<typeof openaiResponsesComputerActionSchema>
>;

export type OpenAIResponsesComputerCall = InferSchema<
  ReturnType<typeof openaiResponsesComputerCallSchema>
>;

export type OpenAIResponsesComputerCallOutput = {
  type: 'computer_call_output';
  call_id: string;
  output: {
    type: 'computer_screenshot';
    image_url?: string;
    file_id?: string;
    detail?: 'auto' | 'low' | 'high' | 'original';
  };
  acknowledged_safety_checks?: Array<{
    id: string;
    code?: string;
    message?: string;
  }>;
};

export type OpenAIResponsesLocalShellCall = InferSchema<
  ReturnType<typeof openaiResponsesLocalShellCallSchema>
>;

export type OpenAIResponsesLocalShellCallOutput = {
  type: 'local_shell_call_output';
  call_id: string;
  output: string;
};

/**
 * Official OpenAI API Specifications: https://platform.openai.com/docs/api-reference/responses/object#responses-object-output-shell_tool_call
 */
export type OpenAIResponsesShellCall = {
  type: 'shell_call';
  id: string;
  call_id: string;
  status: 'in_progress' | 'completed' | 'incomplete';
  action: {
    commands: string[];
    timeout_ms?: number;
    max_output_length?: number;
  };
};

export type OpenAIResponsesShellCallOutput = {
  type: 'shell_call_output';
  id?: string;
  call_id: string;
  status?: 'in_progress' | 'completed' | 'incomplete';
  max_output_length?: number | null;
  output: Array<{
    stdout: string;
    stderr: string;
    outcome: { type: 'timeout' } | { type: 'exit'; exit_code: number };
  }>;
};

export type OpenAIResponsesApplyPatchCall = {
  type: 'apply_patch_call';
  id?: string;
  call_id: string;
  status: 'in_progress' | 'completed';
  operation:
    | {
        type: 'create_file';
        path: string;
        diff: string;
      }
    | {
        type: 'delete_file';
        path: string;
      }
    | {
        type: 'update_file';
        path: string;
        diff: string;
      };
};

export type OpenAIResponsesApplyPatchCallOutput = {
  type: 'apply_patch_call_output';
  call_id: string;
  status: 'completed' | 'failed';
  output?: string;
};

export type OpenAIResponsesToolSearchCall = {
  type: 'tool_search_call';
  id: string;
  execution: 'server' | 'client';
  call_id: string | null;
  status: 'in_progress' | 'completed' | 'incomplete';
  arguments: unknown;
};

export type OpenAIResponsesToolSearchOutput = {
  type: 'tool_search_output';
  id?: string;
  execution: 'server' | 'client';
  call_id: string | null;
  status: 'in_progress' | 'completed' | 'incomplete';
  tools: Array<JSONObject>;
};

export type OpenAIResponsesVideoMetadataCall = {
  type: 'video_metadata_call';
  id: string;
  call_id: string;
  execution: 'client' | 'server';
  file_id?: string | null;
  video_id?: string | null;
};

export type OpenAIResponsesVideoMetadataCallOutput = {
  type: 'video_metadata_call_output';
  id?: string | null;
  call_id: string;
  execution?: 'client' | 'server';
  output:
    | string
    | {
        duration_seconds: number;
        has_audio: boolean;
        height: number;
        width: number;
        source_fps?: number | null;
      };
};

export type OpenAIResponsesVideoReadCall = {
  type: 'video_read_call';
  id: string;
  call_id: string;
  execution: 'client' | 'server';
  status: 'completed';
  start_seconds: number;
  end_seconds: number;
  modalities: Array<'frames' | 'audio'>;
  file_id?: string | null;
  video_id?: string | null;
  frames?: {
    fps: number;
    crop?: { x: number; y: number; width: number; height: number } | null;
    size?: { width: number; height: number } | null;
  } | null;
  compression?: number | null;
};

export type OpenAIResponsesVideoReadCallOutput = {
  type: 'video_read_call_output';
  id?: string | null;
  call_id: string;
  execution: 'client' | 'server';
  status: 'completed';
  output:
    | string
    | {
        frames?: Array<{
          timestamp_seconds: number;
          image_url: string;
        }> | null;
        audio?: {
          start_seconds: number;
          audio_url: string;
        } | null;
      };
};

export type OpenAIResponsesItemReference = {
  type: 'item_reference';
  id: string;
};

export type OpenAIResponsesCompactionItem = {
  type: 'compaction';
  id: string;
  encrypted_content: string;
};

export type OpenAIResponsesConfigurationUpdate = {
  type: 'configuration_update';
  reasoning?: {
    effort: 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  };
  text?: { format: OpenAIResponsesTextFormat };
};

export type OpenAIResponsesCompactionTrigger = {
  type: 'compaction_trigger';
};

/**
 * A filter used to compare a specified attribute key to a given value using a defined comparison operation.
 */
export type OpenAIResponsesFileSearchToolComparisonFilter = {
  /**
   * The key to compare against the value.
   */
  key: string;

  /**
   * Specifies the comparison operator: eq, ne, gt, gte, lt, lte, in, nin.
   */
  type: 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'nin';

  /**
   * The value to compare against the attribute key; supports string, number, boolean, or array of string types.
   */
  value: string | number | boolean | string[];
};

/**
 * Combine multiple filters using and or or.
 */
export type OpenAIResponsesFileSearchToolCompoundFilter = {
  /**
   * Type of operation: and or or.
   */
  type: 'and' | 'or';

  /**
   * Array of filters to combine. Items can be ComparisonFilter or CompoundFilter.
   */
  filters: Array<
    | OpenAIResponsesFileSearchToolComparisonFilter
    | OpenAIResponsesFileSearchToolCompoundFilter
  >;
};

export type OpenAIResponsesFunctionTool = {
  type: 'function';
  name: string;
  description: string | undefined;
  parameters: JSONSchema7;
  async?: boolean;
  strict?: boolean;
  defer_loading?: boolean;
  allowed_callers?: Array<'direct' | 'programmatic'>;
  output_schema?: JSONSchema7;
};

/**
 * Entry in `tool_choice.allowed_tools.tools`. OpenAI identifies most built-in
 * tools by type alone; only `function`, `custom` and `mcp` carry an identifier.
 */
export type OpenAIResponsesAllowedTool =
  | { type: 'function'; name: string }
  | { type: 'custom'; name: string }
  | { type: 'mcp'; server_label: string }
  | {
      type: Exclude<
        OpenAIResponsesTool['type'],
        | 'function'
        | 'custom'
        | 'mcp'
        | 'namespace'
        | 'tool_search'
        | 'video_read'
      >;
    };

export type OpenAIResponsesTool =
  | OpenAIResponsesFunctionTool
  | {
      type: 'namespace';
      name: string;
      description: string;
      tools: Array<OpenAIResponsesFunctionTool>;
    }
  | {
      type: 'apply_patch';
    }
  | {
      type: 'computer';
    }
  | {
      type: 'web_search';
      external_web_access: boolean | undefined;
      filters:
        | {
            allowed_domains: string[] | undefined;
            blocked_domains: string[] | undefined;
          }
        | undefined;
      image_settings:
        | {
            caption: boolean | undefined;
            max_results: number | undefined;
          }
        | undefined;
      search_content_types: Array<'text' | 'image'> | undefined;
      search_context_size: 'low' | 'medium' | 'high' | undefined;
      user_location:
        | {
            type: 'approximate';
            city?: string;
            country?: string;
            region?: string;
            timezone?: string;
          }
        | undefined;
    }
  | {
      type: 'web_search_preview';
      search_context_size: 'low' | 'medium' | 'high' | undefined;
      user_location:
        | {
            type: 'approximate';
            city?: string;
            country?: string;
            region?: string;
            timezone?: string;
          }
        | undefined;
    }
  | {
      type: 'code_interpreter';
      container:
        | string
        | {
            type: 'auto';
            file_ids: string[] | undefined;
            memory_limit?: '1g' | '4g' | '16g' | '64g';
            network_policy?:
              | { type: 'disabled' }
              | {
                  type: 'allowlist';
                  allowed_domains: string[];
                  domain_secrets?: Array<{
                    domain: string;
                    name: string;
                    value: string;
                  }>;
                };
          };
    }
  | {
      type: 'file_search';
      vector_store_ids: string[];
      max_num_results: number | undefined;
      ranking_options:
        | { ranker?: string; score_threshold?: number }
        | undefined;
      filters:
        | OpenAIResponsesFileSearchToolComparisonFilter
        | OpenAIResponsesFileSearchToolCompoundFilter
        | undefined;
    }
  | {
      type: 'image_generation';
      action: 'generate' | 'edit' | 'auto' | undefined;
      background: 'auto' | 'opaque' | 'transparent' | undefined;
      input_fidelity: 'low' | 'high' | undefined;
      input_image_mask:
        | {
            file_id: string | undefined;
            image_url: string | undefined;
          }
        | undefined;
      model: string | undefined;
      moderation: 'auto' | 'low' | undefined;
      output_compression: number | undefined;
      output_format: 'png' | 'jpeg' | 'webp' | undefined;
      partial_images: number | undefined;
      quality: 'auto' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | undefined;
      size:
        | 'auto'
        | '1024x1024'
        | '1024x1536'
        | '1536x1024'
        | (string & {})
        | undefined;
    }

  /**
   * Official OpenAI API Specifications: https://platform.openai.com/docs/api-reference/responses/create#responses_create-tools-mcp_tool
   */
  | {
      type: 'mcp';
      server_label: string;
      allowed_tools:
        | string[]
        | {
            read_only?: boolean;
            tool_names?: string[];
          }
        | undefined;
      authorization: string | undefined;
      connector_id: string | undefined;
      headers: Record<string, string> | undefined;
      require_approval:
        | 'always'
        | 'never'
        | {
            never?: { tool_names?: string[] };
          }
        | undefined;
      server_description: string | undefined;
      server_url: string | undefined;
      tunnel_id: string | undefined;
    }
  | {
      type: 'custom';
      name: string;
      description?: string;
      async?: boolean;
      format?:
        | {
            type: 'grammar';
            syntax: 'regex' | 'lark';
            definition: string;
          }
        | {
            type: 'text';
          };
    }
  | {
      type: 'local_shell';
    }
  | {
      type: 'shell';
      environment?:
        | {
            type: 'container_auto';
            file_ids?: string[];
            memory_limit?: '1g' | '4g' | '16g' | '64g';
            network_policy?:
              | { type: 'disabled' }
              | {
                  type: 'allowlist';
                  allowed_domains: string[];
                  domain_secrets?: Array<{
                    domain: string;
                    name: string;
                    value: string;
                  }>;
                };
            skills?: Array<
              | {
                  type: 'skill_reference';
                  skill_id: string;
                  version?: string;
                }
              | {
                  type: 'inline';
                  name: string;
                  description: string;
                  source: {
                    type: 'base64';
                    media_type: 'application/zip';
                    data: string;
                  };
                }
            >;
          }
        | {
            type: 'container_reference';
            container_id: string;
          }
        | {
            type: 'local';
            skills?: Array<{
              name: string;
              description: string;
              path: string;
            }>;
          };
    }
  | {
      type: 'tool_search';
      execution?: 'server' | 'client';
      description?: string;
      parameters?: Record<string, unknown>;
    }
  | {
      type: 'programmatic_tool_calling';
    }
  | {
      type: 'video_read';
      execution: 'server' | 'client';
    }
  | { type: 'clock' };

const openaiResponsesReasoningDeadlineSchema = () =>
  z.object({
    type: z.literal('reasoning_deadline'),
    id: z.string(),
    deadline: z.string(),
    reason: z.string(),
  });

const openaiResponsesCurrentTimeReminderSchema = () =>
  z.object({
    type: z.literal('current_time_reminder'),
    id: z.string(),
    current_time: z.string(),
  });

const openaiResponsesClockCallSchema = () =>
  z.object({
    type: z.literal('clock_call'),
    id: z.string(),
    call_id: z.string(),
  });

const openaiResponsesClockCallOutputSchema = () =>
  z.object({
    type: z.literal('clock_call_output'),
    id: z.string(),
    call_id: z.string(),
    output: z.string(),
  });

export type OpenAIResponsesReasoning = {
  type: 'reasoning';
  id?: string;
  encrypted_content?: string | null;
  summary: Array<{
    type: 'summary_text';
    text: string;
  }>;
};

// Captured from the Responses API when OpenAI returned an early
// insufficient_quota stream error after HTTP 200. This shape differs from the
// currently documented ResponseErrorEvent below.
const openaiResponsesNestedErrorChunkSchema = () =>
  z.object({
    type: z.literal('error'),
    sequence_number: z.number(),
    error: z.object({
      type: z.string(),
      code: z.string().nullish(),
      message: z.string(),
      param: z.string().nullish(),
    }),
  });

const openaiResponsesWebSearchResultSchema = () =>
  z.discriminatedUnion('type', [
    z.object({
      type: z.literal('image_result'),
      image_url: z.string(),
      source_website_url: z.string(),
      thumbnail_url: z.string().nullish(),
      caption: z.string().nullish(),
      image_width: z.number().nullish(),
      image_height: z.number().nullish(),
      thumbnail_width: z.number().nullish(),
      thumbnail_height: z.number().nullish(),
    }),
    z.object({
      type: z.literal('text_result'),
      url: z.string().nullish(),
      title: z.string().nullish(),
      snippet: z.string().nullish(),
    }),
  ]);

// Current OpenAI OpenAPI docs define ResponseErrorEvent with top-level
// code/message/param fields:
// https://developers.openai.com/api/reference/resources/responses/streaming-events
const openaiResponsesErrorChunkSchema = () =>
  z.object({
    type: z.literal('error'),
    sequence_number: z.number(),
    code: z.string().nullish(),
    message: z.string(),
    param: z.string().nullish(),
  });

/**
 * Chunk types explicitly modeled by openaiResponsesChunkSchema. Keep this set
 * in sync with the union below. OpenAI's complete event catalog:
 * https://developers.openai.com/api/reference/resources/responses/streaming-events
 */
const openaiResponsesModeledChunkTypes = new Set([
  'error',
  'response.apply_patch_call_operation_diff.delta',
  'response.apply_patch_call_operation_diff.done',
  'response.code_interpreter_call_code.delta',
  'response.code_interpreter_call_code.done',
  'response.completed',
  'response.created',
  'response.custom_tool_call_input.delta',
  'response.failed',
  'response.function_call_arguments.delta',
  'response.function_call_arguments.done',
  'response.image_generation_call.partial_image',
  'response.in_progress',
  'response.incomplete',
  'response.output_item.added',
  'response.output_item.done',
  'response.output_text.annotation.added',
  'response.output_text.delta',
  'response.refusal.delta',
  'response.refusal.done',
  'response.reasoning_summary_part.added',
  'response.reasoning_summary_part.done',
  'response.reasoning_summary_text.delta',
]);

/**
 * Output item types explicitly modeled by both output item event schemas below.
 * OpenAI's complete ResponseOutputItem schema:
 * https://developers.openai.com/api/reference/resources/responses#(resource)%20responses%20%3E%20(model)%20response_output_item%20%3E%20(schema)
 */
const openaiResponsesModeledOutputItemTypes = new Set([
  'apply_patch_call',
  'clock_call',
  'clock_call_output',
  'code_interpreter_call',
  'compaction',
  'current_time_reminder',
  'computer_call',
  'custom_tool_call',
  'file_search_call',
  'function_call',
  'image_generation_call',
  'local_shell_call',
  'mcp_approval_request',
  'mcp_call',
  'mcp_list_tools',
  'message',
  'program',
  'program_output',
  'reasoning',
  'reasoning_deadline',
  'shell_call',
  'shell_call_output',
  'tool_search_call',
  'tool_search_output',
  'video_metadata_call',
  'video_metadata_call_output',
  'video_read_call',
  'video_read_call_output',
  'web_search_call',
]);

function isModeledOpenAIResponsesChunk(value: Record<string, unknown>) {
  if (
    typeof value.type !== 'string' ||
    !openaiResponsesModeledChunkTypes.has(value.type)
  ) {
    return false;
  }

  if (
    value.type !== 'response.output_item.added' &&
    value.type !== 'response.output_item.done'
  ) {
    return true;
  }

  if (!isRecord(value.item) || typeof value.item.type !== 'string') {
    return true;
  }

  return openaiResponsesModeledOutputItemTypes.has(value.item.type);
}

export const openaiResponsesChunkSchema = lazySchema(() =>
  zodSchema(
    z.union([
      z.object({
        type: z.literal('response.output_text.delta'),
        item_id: z.string(),
        output_index: z.number().nullish(),
        delta: z.string(),
        logprobs: z
          .array(
            z.object({
              token: z.string(),
              logprob: z.number(),
              top_logprobs: z.array(
                z.object({
                  token: z.string(),
                  logprob: z.number(),
                }),
              ),
            }),
          )
          .nullish(),
      }),
      z.object({
        type: z.literal('response.refusal.delta'),
        item_id: z.string(),
        output_index: z.number().nullish(),
        content_index: z.number().nullish(),
        delta: z.string(),
      }),
      z.object({
        type: z.literal('response.refusal.done'),
        item_id: z.string(),
        output_index: z.number().nullish(),
        content_index: z.number().nullish(),
        refusal: z.string(),
      }),
      z.object({
        type: z.enum(['response.completed', 'response.incomplete']),
        response: z.object({
          prompt_cache_diagnostics:
            openaiResponsesPromptCacheDiagnosticsSchema().nullish(),
          input_transformations: z
            .array(openaiResponsesInputTransformationSchema())
            .nullish(),
          incomplete_details: z.object({ reason: z.string() }).nullish(),
          usage: openaiResponsesUsageSchema().nullish(),
          reasoning: z
            .object({
              context: z.string().nullish(),
            })
            .nullish(),
          service_tier: z.string().nullish(),
        }),
      }),
      z.object({
        type: z.literal('response.failed'),
        sequence_number: z.number(),
        response: z.object({
          prompt_cache_diagnostics:
            openaiResponsesPromptCacheDiagnosticsSchema().nullish(),
          input_transformations: z
            .array(openaiResponsesInputTransformationSchema())
            .nullish(),
          error: z
            .object({
              code: z.string().nullish(),
              message: z.string(),
            })
            .nullish(),
          incomplete_details: z.object({ reason: z.string() }).nullish(),
          usage: openaiResponsesUsageSchema().nullish(),
          reasoning: z
            .object({
              context: z.string().nullish(),
            })
            .nullish(),
          service_tier: z.string().nullish(),
        }),
      }),
      z.object({
        type: z.literal('response.created'),
        response: z.object({
          id: z.string(),
          created_at: z.number(),
          model: z.string(),
          service_tier: z.string().nullish(),
        }),
      }),
      z.object({
        type: z.literal('response.in_progress'),
        response: z.object({
          id: z.string(),
          created_at: z.number(),
          model: z.string(),
          service_tier: z.string().nullish(),
        }),
      }),
      z.object({
        type: z.literal('response.output_item.added'),
        output_index: z.number(),
        item: z.discriminatedUnion('type', [
          z.object({
            type: z.literal('message'),
            id: z.string(),
            phase: z.enum(['commentary', 'final_answer']).nullish(),
          }),
          z.object({
            type: z.literal('reasoning'),
            id: z.string(),
            encrypted_content: z.string().nullish(),
          }),
          z.object({
            type: z.literal('function_call'),
            id: z.string(),
            call_id: z.string(),
            name: z.string(),
            arguments: z.string(),
            async: z.boolean().nullish(),
            namespace: z.string().nullish(),
            caller: openaiResponsesToolCallerSchema().nullish(),
          }),
          openaiResponsesProgramSchema(),
          openaiResponsesProgramOutputSchema(),
          z.object({
            type: z.literal('web_search_call'),
            id: z.string(),
            status: z.string(),
          }),
          openaiResponsesComputerCallSchema(),
          z.object({
            type: z.literal('file_search_call'),
            id: z.string(),
          }),
          openaiResponsesLocalShellCallSchema(),
          z.object({
            type: z.literal('image_generation_call'),
            id: z.string(),
          }),
          z.object({
            type: z.literal('code_interpreter_call'),
            id: z.string(),
            container_id: z.string(),
            code: z.string().nullable(),
            outputs: z
              .array(
                z.discriminatedUnion('type', [
                  z.object({ type: z.literal('logs'), logs: z.string() }),
                  z.object({ type: z.literal('image'), url: z.string() }),
                ]),
              )
              .nullable(),
            status: z.string(),
          }),
          z.object({
            type: z.literal('mcp_call'),
            id: z.string(),
            status: z.string(),
            approval_request_id: z.string().nullish(),
          }),
          z.object({
            type: z.literal('mcp_list_tools'),
            id: z.string(),
          }),
          z.object({
            type: z.literal('mcp_approval_request'),
            id: z.string(),
          }),
          z.object({
            type: z.literal('apply_patch_call'),
            id: z.string(),
            call_id: z.string(),
            status: z.enum(['in_progress', 'completed']),
            operation: z.discriminatedUnion('type', [
              z.object({
                type: z.literal('create_file'),
                path: z.string(),
                diff: z.string(),
              }),
              z.object({
                type: z.literal('delete_file'),
                path: z.string(),
              }),
              z.object({
                type: z.literal('update_file'),
                path: z.string(),
                diff: z.string(),
              }),
            ]),
          }),
          z.object({
            type: z.literal('custom_tool_call'),
            id: z.string(),
            call_id: z.string(),
            name: z.string(),
            input: z.string(),
            async: z.boolean().nullish(),
          }),
          z.object({
            type: z.literal('shell_call'),
            id: z.string(),
            call_id: z.string(),
            status: z.enum(['in_progress', 'completed', 'incomplete']),
            action: z.object({
              commands: z.array(z.string()),
              timeout_ms: z.number().nullish(),
              max_output_length: z.number().nullish(),
            }),
          }),
          z.object({
            type: z.literal('compaction'),
            id: z.string(),
            encrypted_content: z.string().nullish(),
          }),
          z.object({
            type: z.literal('shell_call_output'),
            id: z.string(),
            call_id: z.string(),
            status: z.enum(['in_progress', 'completed', 'incomplete']),
            max_output_length: z.number().nullish(),
            output: z.array(
              z.object({
                stdout: z.string(),
                stderr: z.string(),
                outcome: z.discriminatedUnion('type', [
                  z.object({ type: z.literal('timeout') }),
                  z.object({
                    type: z.literal('exit'),
                    exit_code: z.number(),
                  }),
                ]),
              }),
            ),
          }),
          z.object({
            type: z.literal('tool_search_call'),
            id: z.string(),
            execution: z.enum(['server', 'client']),
            call_id: z.string().nullable(),
            status: z.enum(['in_progress', 'completed', 'incomplete']),
            arguments: z.unknown(),
          }),
          z.object({
            type: z.literal('tool_search_output'),
            id: z.string(),
            execution: z.enum(['server', 'client']),
            call_id: z.string().nullable(),
            status: z.enum(['in_progress', 'completed', 'incomplete']),
            tools: z.array(z.record(z.string(), jsonValueSchema().optional())),
          }),
          openaiResponsesVideoMetadataCallSchema(),
          openaiResponsesVideoMetadataCallOutputSchema(),
          openaiResponsesVideoReadCallSchema(),
          openaiResponsesReasoningDeadlineSchema(),
          openaiResponsesCurrentTimeReminderSchema(),
          openaiResponsesClockCallSchema(),
          openaiResponsesClockCallOutputSchema(),
          openaiResponsesVideoReadCallOutputSchema(),
        ]),
      }),
      z.object({
        type: z.literal('response.output_item.done'),
        output_index: z.number(),
        item: z.discriminatedUnion('type', [
          z.object({
            type: z.literal('message'),
            id: z.string(),
            phase: z.enum(['commentary', 'final_answer']).nullish(),
          }),
          z.object({
            type: z.literal('reasoning'),
            id: z.string(),
            encrypted_content: z.string().nullish(),
          }),
          z.object({
            type: z.literal('function_call'),
            id: z.string(),
            call_id: z.string(),
            name: z.string(),
            arguments: z.string(),
            async: z.boolean().nullish(),
            status: z.enum(['in_progress', 'completed', 'incomplete']),
            namespace: z.string().nullish(),
            caller: openaiResponsesToolCallerSchema().nullish(),
          }),
          openaiResponsesProgramSchema(),
          openaiResponsesProgramOutputSchema(),
          z.object({
            type: z.literal('custom_tool_call'),
            id: z.string(),
            call_id: z.string(),
            name: z.string(),
            input: z.string(),
            async: z.boolean().nullish(),
            status: z.literal('completed'),
          }),
          z.object({
            type: z.literal('code_interpreter_call'),
            id: z.string(),
            code: z.string().nullable(),
            container_id: z.string(),
            outputs: z
              .array(
                z.discriminatedUnion('type', [
                  z.object({ type: z.literal('logs'), logs: z.string() }),
                  z.object({ type: z.literal('image'), url: z.string() }),
                ]),
              )
              .nullable(),
          }),
          z.object({
            type: z.literal('image_generation_call'),
            id: z.string(),
            result: z.string(),
          }),
          z.object({
            type: z.literal('web_search_call'),
            id: z.string(),
            status: z.string(),
            action: z
              .discriminatedUnion('type', [
                z.object({
                  type: z.literal('search'),
                  query: z.string().nullish(),
                  queries: z.array(z.string()).nullish(),
                  sources: z
                    .array(
                      z.discriminatedUnion('type', [
                        z.object({ type: z.literal('url'), url: z.string() }),
                        z.object({ type: z.literal('api'), name: z.string() }),
                      ]),
                    )
                    .nullish(),
                }),
                z.object({
                  type: z.literal('open_page'),
                  url: z.string().nullish(),
                }),
                z.object({
                  type: z.literal('find_in_page'),
                  url: z.string().nullish(),
                  pattern: z.string().nullish(),
                }),
              ])
              .nullish(),
            results: z.array(openaiResponsesWebSearchResultSchema()).nullish(),
          }),
          z.object({
            type: z.literal('file_search_call'),
            id: z.string(),
            queries: z.array(z.string()),
            results: z
              .array(
                z.object({
                  attributes: z.record(
                    z.string(),
                    z.union([z.string(), z.number(), z.boolean()]),
                  ),
                  file_id: z.string(),
                  filename: z.string(),
                  score: z.number(),
                  text: z.string(),
                }),
              )
              .nullish(),
          }),
          openaiResponsesLocalShellCallSchema(),
          openaiResponsesComputerCallSchema(),
          z.object({
            type: z.literal('mcp_call'),
            id: z.string(),
            status: z.string(),
            arguments: z.string(),
            name: z.string(),
            server_label: z.string(),
            output: z.string().nullish(),
            error: z
              .union([
                z.string(),
                z
                  .object({
                    type: z.string().optional(),
                    code: z.union([z.number(), z.string()]).optional(),
                    message: z.string().optional(),
                  })
                  .loose(),
              ])
              .nullish(),
            approval_request_id: z.string().nullish(),
          }),
          z.object({
            type: z.literal('mcp_list_tools'),
            id: z.string(),
            server_label: z.string(),
            tools: z.array(
              z.object({
                name: z.string(),
                description: z.string().optional(),
                input_schema: z.any(),
                annotations: z.record(z.string(), z.unknown()).optional(),
              }),
            ),
            error: z
              .union([
                z.string(),
                z
                  .object({
                    type: z.string().optional(),
                    code: z.union([z.number(), z.string()]).optional(),
                    message: z.string().optional(),
                  })
                  .loose(),
              ])
              .optional(),
          }),
          z.object({
            type: z.literal('mcp_approval_request'),
            id: z.string(),
            server_label: z.string(),
            name: z.string(),
            arguments: z.string(),
            approval_request_id: z.string().optional(),
          }),
          z.object({
            type: z.literal('apply_patch_call'),
            id: z.string(),
            call_id: z.string(),
            status: z.enum(['in_progress', 'completed']),
            operation: z.discriminatedUnion('type', [
              z.object({
                type: z.literal('create_file'),
                path: z.string(),
                diff: z.string(),
              }),
              z.object({
                type: z.literal('delete_file'),
                path: z.string(),
              }),
              z.object({
                type: z.literal('update_file'),
                path: z.string(),
                diff: z.string(),
              }),
            ]),
          }),
          z.object({
            type: z.literal('shell_call'),
            id: z.string(),
            call_id: z.string(),
            status: z.enum(['in_progress', 'completed', 'incomplete']),
            action: z.object({
              commands: z.array(z.string()),
              timeout_ms: z.number().nullish(),
              max_output_length: z.number().nullish(),
            }),
          }),
          z.object({
            type: z.literal('compaction'),
            id: z.string(),
            encrypted_content: z.string(),
          }),
          z.object({
            type: z.literal('shell_call_output'),
            id: z.string(),
            call_id: z.string(),
            status: z.enum(['in_progress', 'completed', 'incomplete']),
            max_output_length: z.number().nullish(),
            output: z.array(
              z.object({
                stdout: z.string(),
                stderr: z.string(),
                outcome: z.discriminatedUnion('type', [
                  z.object({ type: z.literal('timeout') }),
                  z.object({
                    type: z.literal('exit'),
                    exit_code: z.number(),
                  }),
                ]),
              }),
            ),
          }),
          z.object({
            type: z.literal('tool_search_call'),
            id: z.string(),
            execution: z.enum(['server', 'client']),
            call_id: z.string().nullable(),
            status: z.enum(['in_progress', 'completed', 'incomplete']),
            arguments: z.unknown(),
          }),
          z.object({
            type: z.literal('tool_search_output'),
            id: z.string(),
            execution: z.enum(['server', 'client']),
            call_id: z.string().nullable(),
            status: z.enum(['in_progress', 'completed', 'incomplete']),
            tools: z.array(z.record(z.string(), jsonValueSchema().optional())),
          }),
          openaiResponsesVideoMetadataCallSchema(),
          openaiResponsesVideoMetadataCallOutputSchema(),
          openaiResponsesVideoReadCallSchema(),
          openaiResponsesReasoningDeadlineSchema(),
          openaiResponsesCurrentTimeReminderSchema(),
          openaiResponsesClockCallSchema(),
          openaiResponsesClockCallOutputSchema(),
          openaiResponsesVideoReadCallOutputSchema(),
        ]),
      }),
      z.object({
        type: z.literal('response.function_call_arguments.delta'),
        item_id: z.string(),
        output_index: z.number(),
        delta: z.string(),
      }),
      z.object({
        // `name` is documented as required but omitted from live API events:
        // https://github.com/openai/openai-openapi/issues/545
        type: z.literal('response.function_call_arguments.done'),
        item_id: z.string(),
        output_index: z.number(),
        arguments: z.string(),
      }),
      z.object({
        type: z.literal('response.custom_tool_call_input.delta'),
        item_id: z.string(),
        output_index: z.number(),
        delta: z.string(),
      }),
      z.object({
        type: z.literal('response.image_generation_call.partial_image'),
        item_id: z.string(),
        output_index: z.number(),
        partial_image_b64: z.string(),
      }),
      z.object({
        type: z.literal('response.code_interpreter_call_code.delta'),
        item_id: z.string(),
        output_index: z.number(),
        delta: z.string(),
      }),
      z.object({
        type: z.literal('response.code_interpreter_call_code.done'),
        item_id: z.string(),
        output_index: z.number(),
        code: z.string(),
      }),
      z.object({
        type: z.literal('response.output_text.annotation.added'),
        annotation: z.discriminatedUnion('type', [
          z.object({
            type: z.literal('url_citation'),
            start_index: z.number(),
            end_index: z.number(),
            url: z.string(),
            title: z.string(),
          }),
          z.object({
            type: z.literal('file_citation'),
            file_id: z.string(),
            filename: z.string(),
            index: z.number(),
          }),
          z.object({
            type: z.literal('container_file_citation'),
            container_id: z.string(),
            file_id: z.string(),
            filename: z.string(),
            start_index: z.number(),
            end_index: z.number(),
          }),
          z.object({
            type: z.literal('file_path'),
            file_id: z.string(),
            index: z.number(),
          }),
        ]),
      }),
      z.object({
        type: z.literal('response.reasoning_summary_part.added'),
        item_id: z.string(),
        output_index: z.number().nullish(),
        summary_index: z.number(),
      }),
      z.object({
        type: z.literal('response.reasoning_summary_text.delta'),
        item_id: z.string(),
        output_index: z.number().nullish(),
        summary_index: z.number(),
        delta: z.string(),
      }),
      z.object({
        type: z.literal('response.reasoning_summary_part.done'),
        item_id: z.string(),
        output_index: z.number().nullish(),
        summary_index: z.number(),
      }),
      z.object({
        type: z.literal('response.apply_patch_call_operation_diff.delta'),
        item_id: z.string(),
        output_index: z.number(),
        delta: z.string(),
        obfuscation: z.string().nullish(),
      }),
      z.object({
        type: z.literal('response.apply_patch_call_operation_diff.done'),
        item_id: z.string(),
        output_index: z.number(),
        diff: z.string(),
      }),
      openaiResponsesNestedErrorChunkSchema(),
      openaiResponsesErrorChunkSchema(),
      z
        .object({ type: z.string() })
        .loose()
        .refine(value => !isModeledOpenAIResponsesChunk(value), {
          message: 'Known response chunk failed schema validation',
        })
        .transform(value => ({
          type: 'unknown_chunk' as const,
          message: value.type,
        })), // fallback for unknown chunks
    ]),
  ),
);

export type OpenAIResponsesChunk = InferSchema<
  typeof openaiResponsesChunkSchema
>;

export type OpenAIResponsesLogprobs = NonNullable<
  (OpenAIResponsesChunk & {
    type: 'response.output_text.delta';
  })['logprobs']
> | null;

export type OpenAIResponsesWebSearchAction = NonNullable<
  ((OpenAIResponsesChunk & {
    type: 'response.output_item.done';
  })['item'] & {
    type: 'web_search_call';
  })['action']
>;

export type OpenAIResponsesWebSearchResult = NonNullable<
  ((OpenAIResponsesChunk & {
    type: 'response.output_item.done';
  })['item'] & {
    type: 'web_search_call';
  })['results']
>[number];

export const openaiResponsesResponseSchema = lazySchema(() =>
  zodSchema(
    z.object({
      id: z.string().optional(),
      created_at: z.number().optional(),
      error: z
        .object({
          message: z.string(),
          type: z.string(),
          param: z.string().nullish(),
          code: z.string(),
        })
        .nullish(),
      model: z.string().optional(),
      output: z
        .array(
          z.discriminatedUnion('type', [
            z.object({
              type: z.literal('message'),
              role: z.literal('assistant'),
              id: z.string(),
              phase: z.enum(['commentary', 'final_answer']).nullish(),
              // the API returns either text or a refusal as content parts:
              content: z.array(
                z.discriminatedUnion('type', [
                  z.object({
                    type: z.literal('output_text'),
                    text: z.string(),
                    logprobs: z
                      .array(
                        z.object({
                          token: z.string(),
                          logprob: z.number(),
                          top_logprobs: z.array(
                            z.object({
                              token: z.string(),
                              logprob: z.number(),
                            }),
                          ),
                        }),
                      )
                      .nullish(),
                    annotations: z.array(
                      z.discriminatedUnion('type', [
                        z.object({
                          type: z.literal('url_citation'),
                          start_index: z.number(),
                          end_index: z.number(),
                          url: z.string(),
                          title: z.string(),
                        }),
                        z.object({
                          type: z.literal('file_citation'),
                          file_id: z.string(),
                          filename: z.string(),
                          index: z.number(),
                        }),
                        z.object({
                          type: z.literal('container_file_citation'),
                          container_id: z.string(),
                          file_id: z.string(),
                          filename: z.string(),
                          start_index: z.number(),
                          end_index: z.number(),
                        }),
                        z.object({
                          type: z.literal('file_path'),
                          file_id: z.string(),
                          index: z.number(),
                        }),
                      ]),
                    ),
                  }),
                  z.object({
                    type: z.literal('refusal'),
                    refusal: z.string(),
                  }),
                ]),
              ),
            }),
            z.object({
              type: z.literal('web_search_call'),
              id: z.string(),
              status: z.string(),
              action: z
                .discriminatedUnion('type', [
                  z.object({
                    type: z.literal('search'),
                    query: z.string().nullish(),
                    queries: z.array(z.string()).nullish(),
                    sources: z
                      .array(
                        z.discriminatedUnion('type', [
                          z.object({ type: z.literal('url'), url: z.string() }),
                          z.object({
                            type: z.literal('api'),
                            name: z.string(),
                          }),
                        ]),
                      )
                      .nullish(),
                  }),
                  z.object({
                    type: z.literal('open_page'),
                    url: z.string().nullish(),
                  }),
                  z.object({
                    type: z.literal('find_in_page'),
                    url: z.string().nullish(),
                    pattern: z.string().nullish(),
                  }),
                ])
                .nullish(),
              results: z
                .array(openaiResponsesWebSearchResultSchema())
                .nullish(),
            }),
            z.object({
              type: z.literal('file_search_call'),
              id: z.string(),
              queries: z.array(z.string()),
              results: z
                .array(
                  z.object({
                    attributes: z.record(
                      z.string(),
                      z.union([z.string(), z.number(), z.boolean()]),
                    ),
                    file_id: z.string(),
                    filename: z.string(),
                    score: z.number(),
                    text: z.string(),
                  }),
                )
                .nullish(),
            }),
            z.object({
              type: z.literal('code_interpreter_call'),
              id: z.string(),
              code: z.string().nullable(),
              container_id: z.string(),
              outputs: z
                .array(
                  z.discriminatedUnion('type', [
                    z.object({ type: z.literal('logs'), logs: z.string() }),
                    z.object({ type: z.literal('image'), url: z.string() }),
                  ]),
                )
                .nullable(),
            }),
            z.object({
              type: z.literal('image_generation_call'),
              id: z.string(),
              result: z.string(),
            }),
            openaiResponsesLocalShellCallSchema(),
            z.object({
              type: z.literal('function_call'),
              call_id: z.string(),
              name: z.string(),
              arguments: z.string(),
              id: z.string(),
              async: z.boolean().nullish(),
              namespace: z.string().nullish(),
              caller: openaiResponsesToolCallerSchema().nullish(),
            }),
            openaiResponsesProgramSchema(),
            openaiResponsesProgramOutputSchema(),
            z.object({
              type: z.literal('custom_tool_call'),
              call_id: z.string(),
              name: z.string(),
              input: z.string(),
              id: z.string(),
              async: z.boolean().nullish(),
            }),
            openaiResponsesComputerCallSchema(),
            z.object({
              type: z.literal('reasoning'),
              id: z.string(),
              encrypted_content: z.string().nullish(),
              summary: z.array(
                z.object({
                  type: z.literal('summary_text'),
                  text: z.string(),
                }),
              ),
            }),
            z.object({
              type: z.literal('mcp_call'),
              id: z.string(),
              status: z.string(),
              arguments: z.string(),
              name: z.string(),
              server_label: z.string(),
              output: z.string().nullish(),
              error: z
                .union([
                  z.string(),
                  z
                    .object({
                      type: z.string().optional(),
                      code: z.union([z.number(), z.string()]).optional(),
                      message: z.string().optional(),
                    })
                    .loose(),
                ])
                .nullish(),
              approval_request_id: z.string().nullish(),
            }),
            z.object({
              type: z.literal('mcp_list_tools'),
              id: z.string(),
              server_label: z.string(),
              tools: z.array(
                z.object({
                  name: z.string(),
                  description: z.string().optional(),
                  input_schema: z.any(),
                  annotations: z.record(z.string(), z.unknown()).optional(),
                }),
              ),
              error: z
                .union([
                  z.string(),
                  z
                    .object({
                      type: z.string().optional(),
                      code: z.union([z.number(), z.string()]).optional(),
                      message: z.string().optional(),
                    })
                    .loose(),
                ])
                .optional(),
            }),
            z.object({
              type: z.literal('mcp_approval_request'),
              id: z.string(),
              server_label: z.string(),
              name: z.string(),
              arguments: z.string(),
              approval_request_id: z.string().optional(),
            }),
            z.object({
              type: z.literal('apply_patch_call'),
              id: z.string(),
              call_id: z.string(),
              status: z.enum(['in_progress', 'completed']),
              operation: z.discriminatedUnion('type', [
                z.object({
                  type: z.literal('create_file'),
                  path: z.string(),
                  diff: z.string(),
                }),
                z.object({
                  type: z.literal('delete_file'),
                  path: z.string(),
                }),
                z.object({
                  type: z.literal('update_file'),
                  path: z.string(),
                  diff: z.string(),
                }),
              ]),
            }),
            z.object({
              type: z.literal('shell_call'),
              id: z.string(),
              call_id: z.string(),
              status: z.enum(['in_progress', 'completed', 'incomplete']),
              action: z.object({
                commands: z.array(z.string()),
                timeout_ms: z.number().nullish(),
                max_output_length: z.number().nullish(),
              }),
            }),
            z.object({
              type: z.literal('compaction'),
              id: z.string(),
              encrypted_content: z.string(),
            }),
            z.object({
              type: z.literal('shell_call_output'),
              id: z.string(),
              call_id: z.string(),
              status: z.enum(['in_progress', 'completed', 'incomplete']),
              max_output_length: z.number().nullish(),
              output: z.array(
                z.object({
                  stdout: z.string(),
                  stderr: z.string(),
                  outcome: z.discriminatedUnion('type', [
                    z.object({ type: z.literal('timeout') }),
                    z.object({
                      type: z.literal('exit'),
                      exit_code: z.number(),
                    }),
                  ]),
                }),
              ),
            }),
            z.object({
              type: z.literal('tool_search_call'),
              id: z.string(),
              execution: z.enum(['server', 'client']),
              call_id: z.string().nullable(),
              status: z.enum(['in_progress', 'completed', 'incomplete']),
              arguments: z.unknown(),
            }),
            z.object({
              type: z.literal('tool_search_output'),
              id: z.string(),
              execution: z.enum(['server', 'client']),
              call_id: z.string().nullable(),
              status: z.enum(['in_progress', 'completed', 'incomplete']),
              tools: z.array(
                z.record(z.string(), jsonValueSchema().optional()),
              ),
            }),
            openaiResponsesVideoMetadataCallSchema(),
            openaiResponsesVideoMetadataCallOutputSchema(),
            openaiResponsesVideoReadCallSchema(),
            openaiResponsesReasoningDeadlineSchema(),
            openaiResponsesCurrentTimeReminderSchema(),
            openaiResponsesClockCallSchema(),
            openaiResponsesClockCallOutputSchema(),
            openaiResponsesVideoReadCallOutputSchema(),
          ]),
        )
        .optional(),
      service_tier: z.string().nullish(),
      prompt_cache_diagnostics:
        openaiResponsesPromptCacheDiagnosticsSchema().nullish(),
      input_transformations: z
        .array(openaiResponsesInputTransformationSchema())
        .nullish(),
      reasoning: z
        .object({
          context: z.string().nullish(),
        })
        .nullish(),
      incomplete_details: z.object({ reason: z.string() }).nullish(),
      usage: openaiResponsesUsageSchema().nullish(),
    }),
  ),
);
