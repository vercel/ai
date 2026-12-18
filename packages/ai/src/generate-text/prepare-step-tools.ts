import type {
  Experimental_SandboxSession as SandboxSession,
  InferToolSetContext,
  ToolSet,
} from '@ai-sdk/provider-utils';
import { prepareToolChoice } from '../prompt/prepare-tool-choice';
import { prepareTools } from '../prompt/prepare-tools';
import { createToolSearchState } from '../tool-search/prepare-tool-search';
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
    toolChoice?: ToolChoice<TOOLS>;
    toolOrder: ToolOrder<TOOLS>;
    toolsContext: InferToolSetContext<TOOLS>;
    experimental_sandbox?: SandboxSession;
  }) {
    const active = filterActiveTools({ tools, activeTools, historyTools });
    const {
      executionTools,
      modelTools: stepModelTools,
      toolCallerMessages,
    } = prepareToolsForToolCallers({
      tools: search(active, context),
      toolCallers: callers,
    });

    // History may require declarations for inactive tools. Send them only to
    // the provider, keeping parsing, callbacks and execution scoped to active tools.
    const choice =
      historyTools && activeTools?.length === 0 ? 'none' : toolChoice;
    return {
      stepTools: await prepareTools<ToolSet>({
        tools:
          activeTools && historyTools
            ? { ...historyTools, ...stepModelTools }
            : stepModelTools,
        toolOrder,
        ...context,
      }),
      choice,
      stepToolChoice: prepareToolChoice({ toolChoice: choice }),
      stepModelTools,
      stepExecutionTools: choice === 'none' ? {} : executionTools,
      toolCallerMessages,
    };
  };
}
