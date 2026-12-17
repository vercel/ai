import type { Tool } from './tool';

/**
 * A mapping of tool names to tool definitions.
 */
export type ToolSet = Record<
  string,
  (Tool<never, never> | Tool | Tool<any, never> | Tool<never>) &
    Pick<
      Tool,
      | 'execute'
      | 'onInputAvailable'
      | 'onInputStart'
      | 'onInputDelta'
      | 'needsApproval'
    >
>;
