import type { FunctionTool, ToolSet } from '@ai-sdk/provider-utils';
import type { HarnessV2CanonicalTool } from './harness-v2-canonical-tool';

/**
 * A built-in tool implemented natively by a harness adapter, whose approval is
 * controlled by harness permissions rather than by a per-tool approval
 * requirement.
 */
export type HarnessV2BuiltinTool<INPUT = unknown, OUTPUT = unknown> = Readonly<
  Omit<FunctionTool<INPUT, OUTPUT>, 'type' | 'needsApproval' | 'execute'> & {
    /**
     * Identifies this tool as a harness built-in tool.
     */
    readonly type: 'harness-builtin';

    /**
     * Optional canonical tool declaration used to derive cross-harness
     * `toolMetadata.canonicalTool` values for calls to this tool.
     */
    readonly canonicalTool?: HarnessV2CanonicalTool<INPUT>;

    /**
     * Approval is handled by the broader harness permission configuration,
     * not by per-built-in-tool approval definitions.
     */
    readonly needsApproval?: never;

    /**
     * Built-in tools are executed by the harness adapter rather than by AI SDK's
     * host tool runner.
     */
    readonly execute?: never;
  }
>;

/**
 * Read-only declarations of the tools implemented by a harness adapter.
 */
export type HarnessV2BuiltinToolSet = Readonly<
  Record<
    string,
    Readonly<
      Omit<
        Extract<ToolSet[string], Pick<FunctionTool, 'type'>>,
        'type' | 'needsApproval' | 'execute'
      > &
        Pick<
          HarnessV2BuiltinTool,
          'type' | 'canonicalTool' | 'needsApproval' | 'execute'
        >
    >
  >
>;
