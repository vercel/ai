# Glossary

This glossary documents the terminology to clearly distinguish between different concepts in AI SDK. It reflects the perspective of the SDK’s foundational abstraction layers for building agents, rather than that of provider or adapter implementations, and therefore emphasizes precise, low-level terminology.

## Agents

- **Model**: A specific AI model that generates output, such as text, reasoning or tool calls, from the input it receives. Models are identified by an ID and accessed through a provider.
- **Provider:** A service that offers certain capabilities or features through an API. This can be an AI model provider, a sandbox provider, or a mix of different capabilities. Packages in AI SDK which implement a provider are technically provider adapters (each for an external provider), though colloquially they’re often referred to as just “providers” too.
- **Agent**: A model-driven software component that interprets input and chooses responses or actions toward a goal. Its behavior is non-deterministic because it depends on AI model outputs, and it may work across multiple steps or request tool calls.
- **Harness**: The application or software runtime that powers an agent and coordinates its execution. It handles deterministic logic such as constructing and passing prompts, running the agent loop, and executing tool calls; the agent's choices are driven by the model.
- **Session**: A long-lived conversation between an application and an agent, which keeps history and state across many turns. At any point, a session is in one of three states:
  - **Running**: The agent is actively executing work for the session.
  - **Pending**: Nothing is actively running, but unfinished work remains (such as an interrupted turn or a queued prompt waiting to start a turn), so resuming execution will continue without new user input.
  - **Idle**: No further progress can be made until external user input arrives (no unfinished turn and no queued prompt, or the current turn is waiting for tool approval responses).
- **Turn**: The agent's work on one prompt, from receiving it until it finishes with the final agent response and no more tool calls, which can span many steps. Technically, it is driven by the agent loop, where model API calls are made until no more tool calls needs to be made. Only one turn of a session runs at a time.
- **Step**: One model call within a turn plus execution of any tool calls it requested and their results. A turn ends once a step requests no more tool calls or the agent stops.
- **Message**: A message in an agent chat. It can be a user message, a model message, a system message, or a tool message.
- **Prompt**: The action of sending a user message that starts a new turn. The message can also be referred to as "prompt message".
- **Steer**: The action of sending a user message to the current turn, for the agent to process it mid-turn (rather than to start a new turn). If the turn is actively running, the steer is processed either at the end of the current step or, if desired, right away by interrupting the current step; otherwise the agent picks up the steering message as soon as the turn continues. The message can also be referred to as "steering message".
- **Queue**: The action of sending a user message that will start a new turn, while a previous turn is in progress. Unlike steering, this will wait for the turn to be done, and effectively it is just the same as the regular prompt action, with the difference that it is being queued ahead of actually sending it to the agent.
- **Pause**: The action of temporarily stopping the current turn, for later continuation. The pause is applied either at the end of the current step or, if desired, right away by interrupting the current step.
- **Continue**: The action of continuing the current, previously paused turn.
- **Cancel**: The action of permanently stopping the current turn, which will result in the turn being completed by cancellation. Prompts queued for a later turn are not affected.
- **Instructions**: Standing guidance that shapes how the agent behaves across all turns, also called the system prompt.
- **Skill**: A packaged set of instructions and optional resources that the agent loads when a task needs them.
- **Tool**: A capability the model can call with structured input to act on the outside world or get information. A tool call produces a tool result that goes back to the model.
  - **Built-in tool**: A tool that ships with and is implemented by a harness, such as running shell commands or editing files. The concept only applies to harnesses: a model on its own has no built-in tools, and to the model, a harness's built-in tools are regular tools like any host tool. Even provider-executed tools that run within a model API call aren’t auto-enabled, so they don’t have the same implications.
  - **Host tool**: A tool the application defines itself, as opposed to a harness's built-in tools; sometimes also referred to as "custom tool". The harness calls it, and it runs outside the harness, usually in the application's process.
  - **Client tool**: A host tool that runs on the agent's client, e.g. in the browser session that sends requests to the agent, instead of in the host application's process. The client provides the tool result later.
  - **Provider-defined tool**: A tool whose input schema and description are specified by the provider. Execution may happen in the host application or in the provider's own API backend.
  - **Provider-executed tool**: A provider-defined tool that the provider executes on its servers rather than in the host application.
- **Tool approval**: The decision to allow or deny a tool call before it runs, made by a policy or by a person.
- **Reasoning**: Text the model produces while thinking through a problem, separate from the response shown as the answer.
- **Sandbox**: An isolated environment, such as a virtual machine or container, where the agent runs commands and changes files without affecting the host.
  - **Sandbox workspace**: A sandbox’s representation of a filesystem and shell environment. It is a separate layer from the sandbox API surface itself, which covers sandbox orchestration and configuration.
  - **Default working directory**: The directory that commands in a sandbox run in when no other directory is given, as set up by the sandbox itself.
  - **Work directory**: The directory inside the sandbox where the agent works on a session's files. It may be the same directory as the sandbox's default working directory, but conceptually it's separate and may be another directory, e.g. a subdirectory of the sandbox's default working directory.
- **Stream**: The append-only sequence of a session's output, which readers follow live or read back later.
- **API response**: The output returned by one API invocation, rather than a unit of agent execution. It normally includes the steps performed until the turn finishes or external input, such as tool approval responses, is needed to continue. If queued prompts start further turns before the session becomes idle, one API response can span multiple turns. It can also end early because of a runtime deadline, abort or failure. A streaming API response is bounded by `start` and `finish` parts on normal completion, independently of turn boundaries.
- **Stream part**: One unit of the output an agent streams while it works, such as a piece of text, reasoning, a tool call or a tool result.
- **Finish reason**: Why a step or turn ended, such as a normal stop, a tool call, hitting a length limit, an error, or a cancel.

## Durability

- **Durable execution**: Running an agent so that its progress is stored as it goes, so a session survives crashes, restarts and moves between processes.
- **Non-durable execution**: Running an agent with its progress kept only in memory, so the work of a running turn is lost if the process crashes, or by default also if it stops after a turn. To continue the agent session across processes after a turn, the progress so far has to be stored and then be fed back into the next process.
- **World**: The storage and infrastructure backend contract for durable execution, providing runs, event logs, streams and queues. Different worlds target different environments, such as local development or a hosted platform.
- **Run**: The unit of storage in a world that holds one session's log and stream.
- **Log**: The append-only, ordered record of everything that happened in a session, and the source of truth for its state. Anything not recorded in the log has not happened as far as recovery is concerned.
- **Log event**: One entry in the log, identified by a stable ID so the same event is never recorded twice.
- **Submission**: Any input an application sends into a session, such as a prompt, a steering message or a cancel. A submission is recorded in the log first and delivered to the agent afterwards.
- **Delivery**: The moment the agent actually receives a submission, for example when a prompt is passed to the model. A submission that has not been delivered yet is waiting in the session.
- **Withdrawal**: Taking back a submission before it has been delivered to the agent. Once delivered, a submission can no longer be withdrawn.
- **Drive**: One pass of running a session in a process: reading its log, continuing whatever work is open, and stopping when the work is done or the drive has to stop. A turn can span several drives.
- **Effect**: A unit of work whose outcome is recorded in the log, such as a model call or a tool call, so it is never repeated by accident. When a later drive reaches a recorded effect again, it reuses the recorded outcome.
  - **Attempt**: One try at running an effect. An effect gets a new attempt only if an earlier one was interrupted in a way that allows a retry.
  - **Replay**: Running the agent again from its log, where recorded effects return their stored outcomes instead of running again. Replay is how a new drive gets back to where an earlier one stopped.
  - **Replay policy**: Whether an effect is safe to run again after an interruption, or must never run twice because it may already have taken effect (for example a command that changes files).
  - **Interruption**: An attempt that stopped before it produced an outcome, for example because its process crashed or its drive had to stop. An interruption can include partial output.
  - **Retryable**: Describes an interrupted attempt that may run again: its replay policy allows it, or it provably never started its work.
  - **Partial output**: The output an attempt produced before it was interrupted, recorded so it can be reported instead of lost.
- **Crash**: An unexpected end of the process running a drive, which leaves its open work unfinished.
- **Recovery**: What a new drive does after a crash: it records the abandoned attempts as interrupted, cleans up their output, and continues the session from the log.
- **Abandoned attempt**: An attempt that was started but never finished, whose drive is provably gone. An attempt is treated as abandoned only with proof that no living process can still finish it.
- **Deadline**: The point at which the platform terminates the process running a drive, for example the maximum duration of a serverless function. Once the deadline has passed, that drive is provably gone.
- **Yield**: A drive stopping on purpose before its deadline at a safe point, so the turn continues in a later drive.
- **Retraction**: Removing the stream parts of an interrupted attempt from a session's output, because a retry of the attempt replaces them. Consumers of the stream, such as a chat UI, drop the retracted parts they already received.
- **Background drive**: A drive started by the system instead of by a user request, for example from a queue job to continue a turn after a yield or crash.
- **Backstop**: A queue job sent when a drive starts and delayed until just past that drive's deadline, which starts a background drive of the same session. If the drive finished, the background drive finds nothing to do; if it yielded or crashed, the background drive continues the turn.
- **Queue**: The world's mechanism for scheduling future work, such as background drives, so it still happens when no request is waiting for it.
- **Queue job**: A unit of work delivered through a World's queue: a payload plus the queue name it was sent on. A queue job for a durable agent asks for a background drive of one session. The Workflow SDK calls a queue job a "queue message".
- **Fencing**: Preventing a drive that lost ownership of a session from making further changes, for example by having the world run or sandbox refuse its operations.
