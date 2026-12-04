import type { HarnessAgentAdapter } from './harness-agent-types';
import type { ToolSet } from '@ai-sdk/provider-utils';
import type { HarnessV2BuiltinToolSet } from '../v2/harness-v2-builtin-tool';
import type { ToAiSdkBuiltinToolSet } from './v2/internal/builtin-tools';

/**
 * Extract the builtin tool set type from a harness adapter parameter,
 * translating `HarnessV2BuiltinToolSet` entries into AI SDK `ToolSet` entries.
 */
export type HarnessBuiltinToolsOf<H> =
  H extends HarnessAgentAdapter<infer T>
    ? T extends HarnessV2BuiltinToolSet
      ? ToAiSdkBuiltinToolSet<T>
      : T extends ToolSet
        ? T
        : never
    : never;

/**
 * Type-level merge of a harness's builtin tools with user-defined tools.
 * User tools override builtins on key collision.
 */
export type HarnessAllTools<
  THarness extends HarnessAgentAdapter<any>,
  TUserTools extends ToolSet,
> = Omit<HarnessBuiltinToolsOf<THarness>, keyof TUserTools> & TUserTools;
