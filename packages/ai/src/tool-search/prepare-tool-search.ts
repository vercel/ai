import {
  experimental_getToolCaller,
  type ModelMessage,
  type Tool,
  type ToolResultPart,
  type ToolSet,
  type InferToolSetContext,
  type Experimental_SandboxSession as SandboxSession,
} from '@ai-sdk/provider-utils';
import { InvalidArgumentError } from '../error/invalid-argument-error';
import {
  DIRECT_TOOL_CALL,
  type ResolvedToolCallers,
} from '../generate-text/tool-caller-configuration';
import { resolveToolDescription } from '../prompt/prepare-tools';
import { getOwn } from '../util/get-own';
import {
  getToolSearchFunction,
  getToolSearchMaxResults,
  isToolSearch,
} from './tool-search';

/** Create discovery state for one generation, never for a shared tool instance. */
export function createToolSearchState({
  tools,
  toolCallers,
}: {
  tools: ToolSet | undefined;
  toolCallers: ResolvedToolCallers | undefined;
}): (
  activeTools: ToolSet | undefined,
  options?: {
    toolsContext?: InferToolSetContext<ToolSet>;
    experimental_sandbox?: SandboxSession;
    messages?: ModelMessage[];
  },
) => ToolSet | undefined {
  const searchTools = Object.entries(tools ?? {}).filter(
    ([, tool]) => tool.deferLoading || isToolSearch(tool),
  );
  if (searchTools.length === 0) {
    return activeTools => activeTools;
  }

  const discovered = new Set<string>();
  // An omitted entry permits direct calls; an explicit empty list permits none.
  const getCallers = (name: string) =>
    getOwn(toolCallers, name) ?? [DIRECT_TOOL_CALL];

  for (const [name, tool] of searchTools) {
    const callers = getCallers(name);
    if (
      callers.some(name => {
        if (name === DIRECT_TOOL_CALL) {
          return false;
        }
        const caller = experimental_getToolCaller(tools?.[name]);
        return caller?.type !== 'local' || caller.prepareModelMessage == null;
      }) ||
      (isToolSearch(tool) && tool.deferLoading)
    ) {
      throw new InvalidArgumentError({
        parameter: 'tools',
        value: name,
        message: `tool "${name}" must be callable directly or through code mode with toolDiscovery: 'conversation'. The search tool itself must not defer loading.`,
      });
    }
  }

  return (
    activeTools,
    { toolsContext = {}, experimental_sandbox, messages = [] } = {},
  ) => {
    if (activeTools == null) {
      return;
    }

    // Restore deferred tools from direct search results and successful direct calls.
    for (const name of findLoadedToolNames(messages, tools)) {
      discovered.add(name);
    }

    // Snapshot eligibility before binding callers. Newly discovered tools are
    // intentionally absent from this step's execution bindings and catalog.
    const entries = Object.entries(activeTools);
    return Object.fromEntries(
      entries
        .filter(([name, tool]) => !tool.deferLoading || discovered.has(name))
        .map(([searchName, tool]) => {
          if (!isToolSearch(tool)) {
            return [searchName, tool];
          }

          const callers = getCallers(searchName).filter(
            name =>
              name === DIRECT_TOOL_CALL || Object.hasOwn(activeTools, name),
          );
          const candidates = entries.filter(
            ([name, candidate]) =>
              candidate.deferLoading &&
              !isToolSearch(candidate) &&
              callers.some(caller => getCallers(name).includes(caller)),
          );

          return [
            searchName,
            {
              ...tool,
              execute: async ({ query }: { query: string }) => {
                const availableTools = candidates.map(([name, candidate]) => {
                  const description = resolveToolDescription({
                    tool: candidate,
                    toolName: name,
                    toolsContext,
                    experimental_sandbox,
                  });
                  return {
                    name,
                    ...(description == null ? {} : { description }),
                  };
                });
                const toolsByName = new Map(
                  availableTools.map(tool => [tool.name, tool]),
                );
                const customSearch = getToolSearchFunction(tool);
                const terms = [...new Set(tokenize(query))];
                const rankedNames = customSearch
                  ? await customSearch({
                      query,
                      tools: availableTools.map(tool => ({ ...tool })),
                    })
                  : availableTools
                      .map(({ name, description }) => {
                        const nameTerms = tokenize(name);
                        const descriptionTerms = tokenize(description ?? '');
                        const score = terms.reduce(
                          (score, term) =>
                            score +
                            (nameTerms.includes(term) ? 2 : 0) +
                            (descriptionTerms.includes(term) ? 1 : 0),
                          0,
                        );
                        return { name, score };
                      })
                      .filter(match => match.score > 0)
                      .sort((a, b) => b.score - a.score)
                      .map(match => match.name);
                const matches = [...new Set(rankedNames)]
                  .flatMap(name => {
                    const match = toolsByName.get(name);
                    return match == null ? [] : [match];
                  })
                  .slice(0, getToolSearchMaxResults(tool));

                for (const { name } of matches) {
                  discovered.add(name);
                }

                return { tools: matches };
              },
            },
          ];
        }),
    );
  };
}

/**
 * Describe direct tool search for providers that can load deferred tools
 * without changing the tool definitions.
 */
export function describeToolSearch({
  tools,
  toolCallers,
  messages,
}: {
  tools: ToolSet | undefined;
  toolCallers: ResolvedToolCallers | undefined;
  messages: ModelMessage[];
}):
  | { deferredTools: ToolSet; loadedTools: Record<string, string[]> }
  | undefined {
  const direct = Object.entries(tools ?? {}).filter(([name]) =>
    (getOwn(toolCallers, name) ?? [DIRECT_TOOL_CALL]).includes(
      DIRECT_TOOL_CALL,
    ),
  );
  const deferredTools = Object.fromEntries(
    direct.filter(
      ([, tool]) =>
        tool.deferLoading && !isToolSearch(tool) && tool.type !== 'provider',
    ),
  );
  if (
    Object.keys(deferredTools).length === 0 ||
    !direct.some(([, tool]) => isToolSearch(tool))
  ) {
    return undefined;
  }

  const loadedTools = messages
    .flatMap(message => (message.role === 'tool' ? message.content : []))
    .flatMap((part): Array<[string, string[]]> => {
      const names =
        part.type === 'tool-result'
          ? getSearchResultToolNames(part, tools).filter(name =>
              Object.hasOwn(deferredTools, name),
            )
          : [];
      return names.length > 0 && part.type === 'tool-result'
        ? [[part.toolCallId, [...new Set(names)]]]
        : [];
    });
  return { deferredTools, loadedTools: Object.fromEntries(loadedTools) };
}

function findLoadedToolNames(
  messages: ModelMessage[],
  tools: ToolSet | undefined,
): string[] {
  const names: string[] = [];
  const calls = new Map<string, string>();
  for (const message of messages) {
    if (typeof message.content === 'string') {
      continue;
    }
    for (const part of message.content) {
      if (part.type === 'tool-call') {
        calls.set(part.toolCallId, part.toolName);
        continue;
      }
      if (part.type !== 'tool-result') {
        continue;
      }
      if (
        calls.get(part.toolCallId) === part.toolName &&
        (part.output.type === 'text' ||
          part.output.type === 'json' ||
          part.output.type === 'content')
      ) {
        names.push(part.toolName);
      }
      names.push(...getSearchResultToolNames(part, tools));
    }
  }
  return names.filter(name => getOwn(tools, name)?.deferLoading === true);
}

function getSearchResultToolNames(
  part: ToolResultPart,
  tools: ToolSet | undefined,
): string[] {
  const tool: Tool | undefined = getOwn(tools, part.toolName);
  if (part.output.type !== 'json' || tool == null || !isToolSearch(tool)) {
    return [];
  }
  const found = (part.output.value as { tools?: unknown })?.tools;
  return Array.isArray(found)
    ? found.flatMap(tool => (typeof tool?.name === 'string' ? [tool.name] : []))
    : [];
}

function tokenize(text: string): string[] {
  return (
    text
      .replace(/([a-z\d])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}
