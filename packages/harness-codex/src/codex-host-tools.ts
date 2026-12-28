import type {
  HarnessV2ToolExecutionOutput,
  HarnessV2ToolResultOutput,
  HarnessV2ToolSpec,
} from '@ai-sdk/harness';
import { convertUint8ArrayToBase64 } from '@ai-sdk/provider-utils';
import { createHash } from 'node:crypto';
import { parseMcpToolName, type CodexMcpCatalog } from './codex-mcp';

const HOST_TOOLS_NAMESPACE = 'host_tools';
const HOST_TOOLS_NAMESPACE_DESCRIPTION = 'Deferred host tools.';
const MAX_NAMESPACE_DESCRIPTION_LENGTH = 1024;

/**
 * Mapping between a Codex dynamic tool (with optional namespace) and the
 * app's tool name.
 */
export type CodexDynamicTool = {
  /**
   * Name of the tool for Codex.
   */
  name: string;

  /**
   * Namespace of the tool in Codex, when registered inside a dynamic tool
   * namespace (required by Codex for deferred tools).
   */
  namespace?: string;

  /**
   * Name of the app's tool.
   */
  toolName: string;
};

/**
 * Content item of a dynamic tool result.
 */
type CodexToolContentItem =
  | {
      /**
       * Text content.
       */
      type: 'inputText';

      /**
       * Text of the content.
       */
      text: string;
    }
  | {
      /**
       * Image content.
       */
      type: 'inputImage';

      /**
       * Data URL of the image.
       */
      imageUrl: string;
    };

/**
 * Response to a dynamic tool call of Codex.
 */
export type CodexToolResponse = {
  /**
   * Content of the result for the model.
   */
  contentItems: CodexToolContentItem[];

  /**
   * Whether the call succeeded.
   */
  success: boolean;
};

/**
 * Returns a lookup key that uniquely identifies a dynamic tool by its Codex
 * namespace (if any) and Codex tool name. Neither namespace nor name may
 * contain `:`, so `${namespace}:${name}` cannot collide with top-level names.
 */
export function getCodexDynamicToolKey(options: {
  namespace?: string;
  name: string;
}): string {
  return options.namespace != null
    ? `${options.namespace}:${options.name}`
    : options.name;
}

/**
 * Returns the `dynamicTools` payload for `thread/start` and the tool name
 * mappings recorded on the thread. Codex accepts names of up to 128 letters,
 * digits, underscores, and dashes, except `mcp` and names that start with
 * `mcp__`, which it keeps for its own MCP tools: an `mcp__` prefix becomes
 * `mcp_`, and other names get a stable alias derived from the name.
 *
 * Codex requires tools with `deferLoading: true` to live inside a dynamic tool
 * namespace. Deferred MCP tools are grouped by their MCP server into a
 * per-server namespace (`mcp_<server>`), and deferred host tools are grouped
 * into `host_tools`.
 */
export function createCodexDynamicTools(options: {
  tools: ReadonlyArray<HarnessV2ToolSpec>;
  catalog?: CodexMcpCatalog;
}) {
  const { tools, catalog } = options;
  const serverByName = new Map(
    (catalog?.servers ?? []).map(server => [server.name, server]),
  );
  const usedNamespaces = new Set<string>([HOST_TOOLS_NAMESPACE]);
  const mcpNamespaceByServer = new Map<
    string,
    { name: string; description: string }
  >();

  const getMcpNamespace = (serverName: string) => {
    const existing = mcpNamespaceByServer.get(serverName);
    if (existing != null) return existing;
    const candidate = `mcp_${serverName}`;
    const base = isValidToolName(candidate)
      ? candidate
      : `ai_sdk_ns_${createHash('sha256').update(serverName).digest('hex').slice(0, 16)}`;
    let name = base;
    let suffix = 0;
    while (usedNamespaces.has(name)) {
      name = `${base}_${suffix++}`;
    }
    usedNamespaces.add(name);
    const instructions = serverByName.get(serverName)?.instructions?.trim();
    const entry = {
      name,
      description: truncateNamespaceDescription(
        instructions && instructions.length > 0
          ? instructions
          : `Tools from MCP server '${serverName}'.`,
      ),
    };
    mcpNamespaceByServer.set(serverName, entry);
    return entry;
  };

  const resolved = tools.map(tool => {
    if (tool.deferLoading !== true) {
      return { tool, rawName: toCodexName(tool.name) };
    }
    const mcpTool = parseMcpToolName({ toolName: tool.name, catalog });
    if (mcpTool != null) {
      const ns = getMcpNamespace(mcpTool.server);
      return {
        tool,
        rawName: toCodexName(mcpTool.tool),
        namespace: ns.name,
        namespaceDescription: ns.description,
      };
    }
    return {
      tool,
      rawName: toCodexName(tool.name),
      namespace: HOST_TOOLS_NAMESPACE,
      namespaceDescription: HOST_TOOLS_NAMESPACE_DESCRIPTION,
    };
  });

  const validNamesByScope = new Map<string, Set<string>>();
  for (const entry of resolved) {
    if (isValidToolName(entry.rawName)) {
      getOrCreateSet({
        map: validNamesByScope,
        key: entry.namespace ?? '',
      }).add(entry.rawName);
    }
  }

  const usedNamesByScope = new Map<string, Set<string>>();
  const threadTools: CodexDynamicTool[] = [];
  const dynamicTools: Array<
    | {
        type: 'function';
        name: string;
        description: string;
        inputSchema: unknown;
        deferLoading?: boolean;
      }
    | {
        type: 'namespace';
        name: string;
        description: string;
        tools: Array<{
          type: 'function';
          name: string;
          description: string;
          inputSchema: unknown;
          deferLoading?: boolean;
        }>;
      }
  > = [];
  const namespaceSpecs = new Map<
    string,
    {
      type: 'namespace';
      name: string;
      description: string;
      tools: Array<{
        type: 'function';
        name: string;
        description: string;
        inputSchema: unknown;
        deferLoading?: boolean;
      }>;
    }
  >();

  for (const [index, entry] of resolved.entries()) {
    const scope = entry.namespace ?? '';
    const usedNames = getOrCreateSet({ map: usedNamesByScope, key: scope });
    const validNames = validNamesByScope.get(scope);
    let name = entry.rawName;
    if (!isValidToolName(name) || usedNames.has(name)) {
      const base = `ai_sdk_tool_${createHash('sha256').update(entry.tool.name).digest('hex').slice(0, 16)}`;
      name = base;
      let suffix = index;
      while (usedNames.has(name) || validNames?.has(name)) {
        name = `${base}_${suffix++}`;
      }
    }
    usedNames.add(name);
    threadTools.push({
      name,
      ...(entry.namespace != null && { namespace: entry.namespace }),
      toolName: entry.tool.name,
    });

    const fnSpec = {
      type: 'function' as const,
      name,
      description: entry.tool.description ?? '',
      inputSchema: entry.tool.inputSchema ?? { type: 'object' },
      ...(entry.tool.deferLoading === true && { deferLoading: true }),
    };
    if (entry.namespace == null) {
      dynamicTools.push(fnSpec);
      continue;
    }
    let ns = namespaceSpecs.get(entry.namespace);
    if (ns == null) {
      ns = {
        type: 'namespace',
        name: entry.namespace,
        description: entry.namespaceDescription ?? '',
        tools: [],
      };
      namespaceSpecs.set(entry.namespace, ns);
      dynamicTools.push(ns);
    }
    ns.tools.push(fnSpec);
  }

  return { tools: threadTools, dynamicTools };
}

/**
 * Truncates a namespace description so it satisfies Codex's 1024-character
 * limit (and stays within 1024 UTF-8 bytes).
 */
function truncateNamespaceDescription(text: string): string {
  if (Buffer.byteLength(text, 'utf8') <= MAX_NAMESPACE_DESCRIPTION_LENGTH) {
    return text;
  }
  const limit = MAX_NAMESPACE_DESCRIPTION_LENGTH - 3;
  let bytes = 0;
  let end = 0;
  for (const char of text) {
    const charBytes = Buffer.byteLength(char, 'utf8');
    if (bytes + charBytes > limit) break;
    bytes += charBytes;
    end += char.length;
  }
  return `${text.slice(0, end)}...`;
}

/**
 * Returns the set for `key` in `map`, creating and storing an empty set when
 * absent.
 */
function getOrCreateSet(options: {
  map: Map<string, Set<string>>;
  key: string;
}): Set<string> {
  let set = options.map.get(options.key);
  if (set == null) {
    set = new Set();
    options.map.set(options.key, set);
  }
  return set;
}

/**
 * Name that Codex gets for a tool name, before any alias.
 */
function toCodexName(name: string): string {
  return name.startsWith('mcp__') ? `mcp_${name.slice('mcp__'.length)}` : name;
}

/**
 * Whether Codex accepts a name for a dynamic tool.
 */
function isValidToolName(name: string): boolean {
  return (
    /^[a-zA-Z0-9_-]{1,128}$/.test(name) &&
    name !== 'mcp' &&
    !name.startsWith('mcp__')
  );
}

/**
 * Converts the outcome of a host tool call into Codex's dynamic tool
 * response.
 */
export function toCodexToolResponse(
  output: Exclude<HarnessV2ToolExecutionOutput, { type: 'suspended' }>,
): CodexToolResponse {
  switch (output.type) {
    case 'result': {
      const { value } = output;
      return {
        contentItems:
          value.modelOutput == null
            ? [{ type: 'inputText', text: toText(value.raw) }]
            : toContentItems(value.modelOutput),
        success: value.isError !== true && !isErrorOutput(value.modelOutput),
      };
    }
    case 'denied':
      return {
        contentItems: [{ type: 'inputText', text: output.reason }],
        success: false,
      };
    case 'error':
      return {
        contentItems: [{ type: 'inputText', text: output.error.message }],
        success: false,
      };
    case 'interrupted': {
      const partialText =
        output.partial == null
          ? undefined
          : toCodexToolText({ type: 'result', value: output.partial });
      return {
        contentItems: [
          {
            type: 'inputText',
            text:
              partialText == null
                ? 'The tool call was interrupted.'
                : `The tool call was interrupted.\nPartial output before the interruption:\n${partialText}`,
          },
        ],
        success: false,
      };
    }
  }
}

/**
 * Text of the outcome of a call, for a message to Codex.
 */
export function toCodexToolText(
  output: Exclude<HarnessV2ToolExecutionOutput, { type: 'suspended' }>,
): string {
  return toCodexToolResponse(output)
    .contentItems.map(item =>
      item.type === 'inputText' ? item.text : '[image]',
    )
    .join('\n');
}

/**
 * Error result of a call of a tool that the client must execute, which is
 * not supported.
 */
export function getClientToolResponse(options: {
  toolName: string;
}): CodexToolResponse {
  return {
    contentItems: [
      {
        type: 'inputText',
        text: `The ${options.toolName} tool must be executed by the client, which is not supported.`,
      },
    ],
    success: false,
  };
}

/**
 * Converts a model-facing tool output into content items.
 */
function toContentItems(
  output: HarnessV2ToolResultOutput,
): CodexToolContentItem[] {
  switch (output.type) {
    case 'text':
    case 'error-text':
      return [{ type: 'inputText', text: output.value }];
    case 'json':
    case 'error-json':
      return [{ type: 'inputText', text: JSON.stringify(output.value) }];
    case 'execution-denied':
      return [
        {
          type: 'inputText',
          text: output.reason ?? 'The tool call was denied.',
        },
      ];
    case 'content':
      return output.value.map((part): CodexToolContentItem => {
        if (part.type === 'text') return { type: 'inputText', text: part.text };
        if (
          part.type === 'file' &&
          part.mediaType.startsWith('image/') &&
          part.data.type === 'data' &&
          (typeof part.data.data === 'string' ||
            part.data.data instanceof Uint8Array)
        ) {
          const base64 =
            typeof part.data.data === 'string'
              ? part.data.data
              : convertUint8ArrayToBase64(part.data.data);
          return {
            type: 'inputImage',
            imageUrl: `data:${part.mediaType};base64,${base64}`,
          };
        }
        return { type: 'inputText', text: JSON.stringify(part) };
      });
  }
}

/**
 * Whether a model-facing tool output reports an error.
 */
function isErrorOutput(output: HarnessV2ToolResultOutput | undefined): boolean {
  return (
    output?.type === 'error-text' ||
    output?.type === 'error-json' ||
    output?.type === 'execution-denied'
  );
}

/**
 * Converts a raw tool output into text.
 */
function toText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}
