export {
  type Agent,
  type AgentCallParameters,
  type AgentStreamParameters,
} from '../compat/agent';
export {
  type ToolLoopAgentSettings,

  /**
   * @deprecated Use `ToolLoopAgentSettings` instead.
   */
  type ToolLoopAgentSettings as Experimental_AgentSettings,
} from '@ai-sdk/core';
export {
  ToolLoopAgent,

  /**
   * @deprecated Use `ToolLoopAgent` instead.
   */
  ToolLoopAgent as Experimental_Agent,
} from '../compat/tool-loop-agent';
export {
  /**
   * @deprecated Use `InferAgentUIMessage` instead.
   */
  type InferAgentUIMessage as Experimental_InferAgentUIMessage,
  type InferAgentUIMessage,
} from './infer-agent-ui-message';
export { createAgentUIStreamResponse } from './create-agent-ui-stream-response';
export { createAgentUIStream } from './create-agent-ui-stream';
export { pipeAgentUIStreamToResponse } from './pipe-agent-ui-stream-to-response';
