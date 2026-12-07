import type { JSONObject } from '@ai-sdk/provider';
import type {
  FlexibleSchema,
  FunctionTool,
  ToolSet,
} from '@ai-sdk/provider-utils';
import type {
  HarnessV2BuiltinTool,
  HarnessV2BuiltinToolSet,
} from '../../../v2/harness-v2-builtin-tool';
import type {
  HarnessV2CanonicalTool,
  HarnessV2CanonicalToolCall,
} from '../../../v2/harness-v2-canonical-tool';

/**
 * Translates a `HarnessV2BuiltinTool` into the AI SDK `FunctionTool` shape
 * expected by `ToolSet`, preserving its inferred input and output types.
 */
export type ToAiSdkBuiltinTool<T> = T extends {
  /**
   * Built-in tool discriminant.
   */
  readonly type: 'harness-builtin';

  /**
   * Schema describing the tool's input.
   */
  readonly inputSchema: FlexibleSchema<infer INPUT>;
}
  ? Readonly<
      FunctionTool<
        INPUT,
        T extends {
          /**
           * Optional schema describing the tool's output.
           */
          readonly outputSchema?: FlexibleSchema<infer OUTPUT>;
        }
          ? OUTPUT
          : unknown
      >
    >
  : T extends ToolSet[string]
    ? T
    : never;

/**
 * Translates a `HarnessV2BuiltinToolSet` into an AI SDK `ToolSet`.
 */
export type ToAiSdkBuiltinToolSet<T extends HarnessV2BuiltinToolSet> = {
  readonly [NAME in keyof T]: ToAiSdkBuiltinTool<T[NAME]>;
};

/**
 * Calls a canonical tool's primary-argument extractor safely, returning the
 * string value when present and `undefined` if extraction throws or returns a
 * non-string value.
 */
function safeExtractString(options: {
  /**
   * Extractor function from a `HarnessV2CanonicalTool` variant.
   */
  extract: (input: unknown) => string | undefined;

  /**
   * Parsed tool input.
   */
  input: unknown;
}): string | undefined {
  try {
    const value = options.extract(options.input);
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Extracts a non-empty array of strings from a tool input without throwing.
 */
function safeExtractStringArray(options: {
  extract: (input: unknown) => readonly string[] | undefined;
  input: unknown;
}): readonly string[] | undefined {
  try {
    const value = options.extract(options.input);
    if (!Array.isArray(value) || value.length === 0) return undefined;
    return value.every(entry => typeof entry === 'string')
      ? [...value]
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Resolves a static `HarnessV2CanonicalTool` declaration into a runtime
 * `HarnessV2CanonicalToolCall` value.
 *
 * Returns `undefined` when `input` is `undefined` (e.g. on `tool-input-start`
 * or invalid JSON input) or when the extractor returns `undefined` (indicating
 * the call does not match this canonical tool).
 */
export function resolveCanonicalToolCall(options: {
  /**
   * Canonical tool declaration from a built-in tool.
   */
  canonicalTool: HarnessV2CanonicalTool;

  /**
   * Parsed tool input, when available.
   */
  input?: unknown;
}): HarnessV2CanonicalToolCall | undefined {
  const { canonicalTool, input } = options;
  if (input === undefined) {
    return undefined;
  }
  switch (canonicalTool.kind) {
    case 'readFile':
    case 'writeFile':
    case 'editFile':
    case 'deleteFile': {
      const filePath = safeExtractString({
        extract: canonicalTool.getFilePath,
        input,
      });
      return filePath != null
        ? { kind: canonicalTool.kind, filePath }
        : undefined;
    }
    case 'patchFiles': {
      const filePaths = safeExtractStringArray({
        extract: canonicalTool.getFilePaths,
        input,
      });
      return filePaths != null ? { kind: 'patchFiles', filePaths } : undefined;
    }
    case 'listDirectory': {
      const dirPath = safeExtractString({
        extract: canonicalTool.getDirPath,
        input,
      });
      return dirPath != null ? { kind: 'listDirectory', dirPath } : undefined;
    }
    case 'glob':
    case 'grep': {
      const pattern = safeExtractString({
        extract: canonicalTool.getPattern,
        input,
      });
      return pattern != null
        ? { kind: canonicalTool.kind, pattern }
        : undefined;
    }
    case 'shell': {
      const command = safeExtractString({
        extract: canonicalTool.getCommand,
        input,
      });
      if (command == null) return undefined;
      const cwd =
        canonicalTool.getCwd != null
          ? safeExtractString({
              extract: canonicalTool.getCwd,
              input,
            })
          : undefined;
      return cwd != null
        ? { kind: 'shell', command, cwd }
        : { kind: 'shell', command };
    }
    case 'webSearch': {
      const query = safeExtractString({
        extract: canonicalTool.getQuery,
        input,
      });
      return query != null ? { kind: 'webSearch', query } : undefined;
    }
    case 'webFetch': {
      const url = safeExtractString({
        extract: canonicalTool.getUrl,
        input,
      });
      return url != null ? { kind: 'webFetch', url } : undefined;
    }
    case 'skill': {
      const name = safeExtractString({
        extract: canonicalTool.getName,
        input,
      });
      return name != null ? { kind: 'skill', name } : undefined;
    }
  }
}

/**
 * Translates one `HarnessV2BuiltinTool` into an AI SDK `FunctionTool` for
 * `HarnessAgent.tools`.
 */
export function toAiSdkBuiltinTool<INPUT, OUTPUT>(options: {
  /**
   * Built-in tool declared by a `HarnessV2` adapter.
   */
  tool: HarnessV2BuiltinTool<INPUT, OUTPUT>;
}): Readonly<FunctionTool<INPUT, OUTPUT>> {
  const { type: _type, canonicalTool: _canonicalTool, ...rest } = options.tool;
  return {
    ...rest,
    type: 'function',
  } as Readonly<FunctionTool<INPUT, OUTPUT>>;
}

/**
 * Translates a `HarnessV2BuiltinToolSet` into an AI SDK `ToolSet`.
 */
export function toAiSdkBuiltinTools<
  T extends HarnessV2BuiltinToolSet,
>(options: {
  /**
   * Built-in tools declared by a `HarnessV2` adapter.
   */
  builtinTools: T;
}): ToAiSdkBuiltinToolSet<T> {
  const result = Object.create(null) as Record<string, unknown>;
  for (const [name, tool] of Object.entries(options.builtinTools)) {
    result[name] = toAiSdkBuiltinTool({
      tool: tool as HarnessV2BuiltinTool,
    });
  }
  return result as ToAiSdkBuiltinToolSet<T>;
}

/**
 * Resolves the `toolMetadata` object to attach to an emitted tool stream part.
 *
 * For built-in tools, merges the tool's static `metadata` with
 * `canonicalTool` resolved from `input` (or `{ kind }` when `input` is
 * `undefined`). For host tools, returns `tool.metadata` when defined. Returns
 * `undefined` when no metadata applies.
 */
export function resolveToolMetadata(options: {
  /**
   * Name of the tool being called.
   */
  toolName: string;

  /**
   * The agent's merged tool set (or host tools).
   */
  tools: ToolSet;

  /**
   * The harness's built-in tools, if available.
   */
  builtinTools?: HarnessV2BuiltinToolSet;

  /**
   * Parsed tool input, when available.
   */
  input?: unknown;
}): JSONObject | undefined {
  const { toolName, tools, builtinTools, input } = options;
  const builtinTool =
    builtinTools != null && Object.hasOwn(builtinTools, toolName)
      ? builtinTools[toolName]
      : undefined;
  if (builtinTool != null) {
    const canonicalTool =
      builtinTool.canonicalTool != null
        ? resolveCanonicalToolCall({
            canonicalTool: builtinTool.canonicalTool,
            input,
          })
        : undefined;
    if (builtinTool.metadata == null && canonicalTool == null) {
      return undefined;
    }
    return {
      ...builtinTool.metadata,
      ...(canonicalTool != null && { canonicalTool }),
    };
  }
  const hostTool = Object.hasOwn(tools, toolName) ? tools[toolName] : undefined;
  return hostTool?.metadata != null ? { ...hostTool.metadata } : undefined;
}
