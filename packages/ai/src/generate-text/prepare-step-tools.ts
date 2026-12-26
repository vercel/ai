import type {
  Experimental_SandboxSession as SandboxSession,
  InferToolSetContext,
  ModelMessage,
  ToolSet,
} from '@ai-sdk/provider-utils';
import { prepareToolChoice } from '../prompt/prepare-tool-choice';
import { prepareTools } from '../prompt/prepare-tools';
import {
  createToolSearchState,
  describeToolSearch,
} from '../tool-search/prepare-tool-search';
import type { ToolChoice } from '../types/language-model';
import type { ActiveTools } from './active-tools';
import { filterActiveTools } from './filter-active-tools';
import {
  type Experimental_ToolCallers,
  prepareToolsForToolCallers,
  resolveToolCallerConfiguration,
} from './tool-caller-configuration';
import type { ToolOrder } from './tool-order';

export function createStepToolPreparer<TOOLS extends ToolSet>({
  tools,
  toolCallers,
}: {
  tools: TOOLS | undefined;
  toolCallers?: Experimental_ToolCallers<TOOLS>;
}) {
  const callers = resolveToolCallerConfiguration({ tools, toolCallers });
  const search = createToolSearchState({ tools, toolCallers: callers });

  return async function prepareStepTools({
    activeTools,
    historyTools,
    toolChoice,
    toolOrder,
    ...context
  }: {
    activeTools: ActiveTools<TOOLS>;
    historyTools?: ToolSet;
    messages: ModelMessage[];
    toolChoice?: ToolChoice<TOOLS>;
    toolOrder: ToolOrder<TOOLS>;
    toolsContext: InferToolSetContext<TOOLS>;
    experimental_sandbox?: SandboxSession;
  }) {
    const active = filterActiveTools({ tools, activeTools, historyTools });
    const { executionTools, modelTools, toolCallerMessages } =
      prepareToolsForToolCallers({
        tools: search(active, context),
        toolCallers: callers,
      });

    const toolSearch = describeToolSearch({
      tools: active,
      toolCallers: callers,
      messages: context.messages,
    });

    // History may require declarations for inactive tools. Send them only to
    // the provider, keeping parsing, callbacks and execution scoped to active tools.
    const choice =
      historyTools && activeTools?.length === 0 ? 'none' : toolChoice;
    return {
      tools: await prepareTools<ToolSet>({
        tools:
          activeTools && historyTools
            ? { ...historyTools, ...modelTools }
            : modelTools,
        toolOrder,
        ...context,
      }),
      toolSearch: toolSearch && {
        deferredTools: (
          (await prepareTools<ToolSet>({
            tools: toolSearch.deferredTools,
            toolOrder,
            ...context,
          })) ?? []
        ).filter(tool => tool.type === 'function'),
        loadedTools: toolSearch.loadedTools,
      },
      choice,
      stepToolChoice: prepareToolChoice({ toolChoice: choice }),
      modelTools,
      executionTools: choice === 'none' ? {} : executionTools,
      toolCallerMessages,
    };
  };
}
