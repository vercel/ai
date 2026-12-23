import {
  harnessV2BuiltinTool,
  HARNESS_V2_QUESTIONS_TOOL,
  type HarnessV2BuiltinTool,
  type HarnessV2CanonicalTool,
} from '@ai-sdk/harness';
import type { JSONSchema7 } from '@ai-sdk/provider';
import { jsonSchema } from '@ai-sdk/provider-utils';
import type {
  AgentInput,
  ArtifactInput,
  BashInput,
  CronCreateInput,
  CronDeleteInput,
  CronListInput,
  EnterPlanModeInput,
  EnterWorktreeInput,
  ExitPlanModeInput,
  ExitWorktreeInput,
  FileEditInput,
  FileReadInput,
  FileWriteInput,
  GlobInput,
  GrepInput,
  ListMcpResourcesInput,
  MonitorInput,
  NotebookEditInput,
  OfferChromeSetupInput,
  ProjectsInput,
  ProposeGoalInput,
  ProposeSkillsInput,
  PushNotificationInput,
  ReadMcpResourceDirInput,
  ReadMcpResourceInput,
  ReadNotificationsInput,
  RemoteTriggerInput,
  ReportFindingsInput,
  ScheduleWakeupInput,
  ShowOnboardingRolePickerInput,
  TaskCreateInput,
  TaskGetInput,
  TaskListInput,
  TaskStopInput,
  TaskUpdateInput,
  TodoWriteInput,
  WebFetchInput,
  WebSearchInput,
  WorkflowInput,
} from '@anthropic-ai/claude-agent-sdk/sdk-tools';

/**
 * Output schema of the built-in tools. Claude Code reports each tool's output
 * in its own shape.
 */
const CLAUDE_CODE_BUILTIN_TOOL_OUTPUT_SCHEMA = jsonSchema({});

/**
 * Declares one of Claude Code's built-in tools for the host. Claude Code runs
 * the tool itself; the host gates each call and records its result.
 */
function declareBuiltinTool<INPUT>(options: {
  /**
   * Description shown to the host.
   */
  description: string;

  /**
   * JSON Schema of the tool input, matching Claude Code's own input type.
   * Defaults to any object, for tools whose input the host only records.
   */
  inputSchema?: JSONSchema7;

  /**
   * Whether the tool may run again after an interrupted execution.
   */
  replay: 'safe' | 'never';

  /**
   * Canonical declaration of the tool for cross-harness metadata, if it has a
   * canonical counterpart.
   */
  canonicalTool?: HarnessV2CanonicalTool<INPUT>;
}): HarnessV2BuiltinTool<INPUT> {
  return harnessV2BuiltinTool({
    canonicalTool: options.canonicalTool,
    description: options.description,
    inputSchema: jsonSchema<INPUT>(options.inputSchema ?? { type: 'object' }),
    outputSchema: CLAUDE_CODE_BUILTIN_TOOL_OUTPUT_SCHEMA,
    replay: options.replay,
  });
}

const stringProperty = (description: string): JSONSchema7 => ({
  type: 'string',
  description,
});

const numberProperty = (description: string): JSONSchema7 => ({
  type: 'number',
  description,
});

const booleanProperty = (description: string): JSONSchema7 => ({
  type: 'boolean',
  description,
});

/**
 * Input of a built-in tool whose input type the Claude Agent SDK does not
 * export.
 */
type UntypedInput = Record<string, unknown>;

/**
 * Claude Code built-in tools intentionally excluded from this adapter.
 *
 * `PowerShell` executes PowerShell syntax rather than POSIX shell syntax.
 * `HarnessAgent`'s `builtinToolApprovalPolicy.overrides.bashCommands` matcher
 * parses commands with POSIX quoting and lexing rules, which PowerShell
 * interprets differently (for example `\"` inside double quotes, unquoted
 * backslashes, and Unicode smart-quote delimiters). Excluding `PowerShell`
 * ensures it is never advertised as a built-in tool, is passed to Claude
 * Code's `disallowedTools`, and is denied as an undeclared tool by
 * `gateBuiltinTool` if called unexpectedly.
 */
export const CLAUDE_CODE_DISABLED_BUILTIN_TOOLS = ['PowerShell'] as const;

/**
 * Claude Code's built-in tools, keyed by the names Claude Code uses: every
 * tool the Claude Agent SDK lists in `BUILTIN_TOOL_NAMES` (excluding
 * `CLAUDE_CODE_DISABLED_BUILTIN_TOOLS`), and the tools of Claude Code's
 * default preset that the list leaves out. Claude Code decides which of them a
 * session has, and the host gates every call. The read-only tools may run
 * again after an interrupted execution, while the tools that change files, run
 * commands or act on other services never do.
 */
export const CLAUDE_CODE_BUILTIN_TOOLS = {
  Bash: declareBuiltinTool<Omit<BashInput, 'dangerouslyDisableSandbox'>>({
    description: 'Runs a shell command in the session work directory.',
    inputSchema: {
      type: 'object',
      properties: {
        command: stringProperty('The command to execute'),
        timeout: numberProperty('Optional timeout in milliseconds'),
        description: stringProperty('What the command does, in plain words'),
        run_in_background: booleanProperty(
          'Whether to run the command in the background',
        ),
      },
      required: ['command'],
    },
    replay: 'never',
    canonicalTool: { kind: 'shell', getCommand: input => input.command },
  }),
  Read: declareBuiltinTool<FileReadInput>({
    description: 'Reads a file.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: stringProperty('The absolute path to the file to read'),
        offset: numberProperty('The line number to start reading from'),
        limit: numberProperty('The number of lines to read'),
        pages: stringProperty('Page range for PDF files'),
        allow_large: booleanProperty('Whether to read a large text file'),
      },
      required: ['file_path'],
    },
    replay: 'safe',
    canonicalTool: { kind: 'readFile', getFilePath: input => input.file_path },
  }),
  Write: declareBuiltinTool<FileWriteInput>({
    description: 'Writes a file.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: stringProperty('The absolute path to the file to write'),
        content: stringProperty('The content to write to the file'),
      },
      required: ['file_path', 'content'],
    },
    replay: 'never',
    canonicalTool: { kind: 'writeFile', getFilePath: input => input.file_path },
  }),
  Edit: declareBuiltinTool<FileEditInput>({
    description: 'Replaces text in a file.',
    inputSchema: {
      type: 'object',
      properties: {
        file_path: stringProperty('The absolute path to the file to modify'),
        old_string: stringProperty('The text to replace'),
        new_string: stringProperty('The text to replace it with'),
        replace_all: booleanProperty('Whether to replace all occurrences'),
      },
      required: ['file_path', 'old_string', 'new_string'],
    },
    replay: 'never',
    canonicalTool: { kind: 'editFile', getFilePath: input => input.file_path },
  }),
  Glob: declareBuiltinTool<GlobInput>({
    description: 'Finds files by glob pattern.',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: stringProperty('The glob pattern to match files against'),
        path: stringProperty('The directory to search in'),
      },
      required: ['pattern'],
    },
    replay: 'safe',
    canonicalTool: { kind: 'glob', getPattern: input => input.pattern },
  }),
  Grep: declareBuiltinTool<GrepInput>({
    description: 'Searches file contents with a regular expression.',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: stringProperty('The regular expression to search for'),
        path: stringProperty('File or directory to search in'),
        glob: stringProperty('Glob pattern to filter files'),
        output_mode: {
          type: 'string',
          enum: ['content', 'files_with_matches', 'count'],
          description: 'What to output',
        },
        '-B': numberProperty('Lines to show before each match'),
        '-A': numberProperty('Lines to show after each match'),
        '-C': numberProperty('Lines to show around each match'),
        context: numberProperty('Lines to show around each match'),
        '-n': booleanProperty('Whether to show line numbers'),
        '-i': booleanProperty('Whether to search case insensitively'),
        '-o': booleanProperty('Whether to print only the matched parts'),
        type: stringProperty('File type to search'),
        head_limit: numberProperty('Maximum number of output entries'),
        offset: numberProperty('Number of output entries to skip'),
        multiline: booleanProperty('Whether patterns can span lines'),
      },
      required: ['pattern'],
    },
    replay: 'safe',
    canonicalTool: { kind: 'grep', getPattern: input => input.pattern },
  }),
  TodoWrite: declareBuiltinTool<TodoWriteInput>({
    description: "Updates the session's todo list.",
    inputSchema: {
      type: 'object',
      properties: {
        todos: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              content: { type: 'string' },
              status: {
                type: 'string',
                enum: ['pending', 'in_progress', 'completed'],
              },
              activeForm: { type: 'string' },
            },
            required: ['content', 'status', 'activeForm'],
          },
        },
      },
      required: ['todos'],
    },
    replay: 'safe',
  }),
  Skill: declareBuiltinTool<{ skill: string; args?: string }>({
    description:
      "Loads one of the session's skills, whose instructions then guide the work.",
    inputSchema: {
      type: 'object',
      properties: {
        skill: stringProperty('Name of the skill, e.g. `harness:pdf`.'),
        args: stringProperty('Arguments passed to the skill.'),
      },
      required: ['skill'],
    },
    replay: 'safe',
    canonicalTool: {
      kind: 'skill',
      getName: input => input.skill.replace(/^harness:/, ''),
    },
  }),
  WebFetch: declareBuiltinTool<WebFetchInput>({
    description: 'Fetches a URL and runs a prompt against its content.',
    inputSchema: {
      type: 'object',
      properties: {
        url: stringProperty('The URL to fetch content from'),
        prompt: stringProperty('The prompt to run on the fetched content'),
        offset: numberProperty('Character position to start reading from'),
      },
      required: ['url', 'prompt'],
    },
    replay: 'safe',
    canonicalTool: { kind: 'webFetch', getUrl: input => input.url },
  }),
  WebSearch: declareBuiltinTool<WebSearchInput>({
    description: 'Searches the web.',
    inputSchema: {
      type: 'object',
      properties: {
        query: stringProperty('The search query to use'),
        allowed_domains: {
          type: 'array',
          items: { type: 'string' },
          description: 'Only include results from these domains',
        },
        blocked_domains: {
          type: 'array',
          items: { type: 'string' },
          description: 'Never include results from these domains',
        },
      },
      required: ['query'],
    },
    replay: 'safe',
    canonicalTool: { kind: 'webSearch', getQuery: input => input.query },
  }),
  Agent: declareBuiltinTool<AgentInput>({
    description: 'Spawns a subagent with a task.',
    replay: 'never',
  }),
  Artifact: declareBuiltinTool<ArtifactInput>({
    description: 'Publishes or lists claude.ai artifacts.',
    replay: 'never',
  }),
  askUserQuestions: HARNESS_V2_QUESTIONS_TOOL,
  ClaudeDesign: declareBuiltinTool<UntypedInput>({
    description: 'Works with claude.ai Design projects.',
    replay: 'never',
  }),
  CronCreate: declareBuiltinTool<CronCreateInput>({
    description: 'Schedules a recurring or one-shot prompt.',
    replay: 'never',
  }),
  CronDelete: declareBuiltinTool<CronDeleteInput>({
    description: 'Deletes a scheduled prompt by ID.',
    replay: 'never',
  }),
  CronList: declareBuiltinTool<CronListInput>({
    description: 'Lists the scheduled prompts of the session.',
    replay: 'safe',
  }),
  DesignSync: declareBuiltinTool<UntypedInput>({
    description: 'Reads or updates claude.ai Design projects.',
    replay: 'never',
  }),
  EndConversation: declareBuiltinTool<UntypedInput>({
    description: 'Ends the conversation.',
    replay: 'never',
  }),
  EnterPlanMode: declareBuiltinTool<EnterPlanModeInput>({
    description: 'Enters plan mode.',
    replay: 'never',
  }),
  EnterWorktree: declareBuiltinTool<EnterWorktreeInput>({
    description: 'Creates or enters an isolated git worktree.',
    replay: 'never',
  }),
  ExitPlanMode: declareBuiltinTool<ExitPlanModeInput>({
    description: 'Exits plan mode with a plan for the user to approve.',
    replay: 'never',
  }),
  ExitWorktree: declareBuiltinTool<ExitWorktreeInput>({
    description: 'Exits the current worktree session.',
    replay: 'never',
  }),
  ListAgents: declareBuiltinTool<UntypedInput>({
    description: 'Lists the agents that can receive messages.',
    replay: 'safe',
  }),
  ListMcpResourcesTool: declareBuiltinTool<ListMcpResourcesInput>({
    description: 'Lists the resources of MCP servers.',
    replay: 'safe',
  }),
  LSP: declareBuiltinTool<UntypedInput>({
    description: 'Queries a language server for code intelligence.',
    replay: 'safe',
  }),
  Monitor: declareBuiltinTool<MonitorInput>({
    description: 'Runs and monitors a shell command or WebSocket.',
    replay: 'never',
    canonicalTool: {
      kind: 'shell',
      getCommand: input => input.command,
    },
  }),
  NotebookEdit: declareBuiltinTool<NotebookEditInput>({
    description: 'Edits, inserts, or deletes a Jupyter notebook cell.',
    replay: 'never',
    canonicalTool: {
      kind: 'editFile',
      getFilePath: input => input.notebook_path,
    },
  }),
  OfferChromeSetup: declareBuiltinTool<OfferChromeSetupInput>({
    description: 'Offers to set up Claude in Chrome.',
    replay: 'never',
  }),
  Projects: declareBuiltinTool<ProjectsInput>({
    description: 'Works with claude.ai projects.',
    replay: 'never',
  }),
  propose_skills: declareBuiltinTool<ProposeSkillsInput>({
    description: 'Proposes skills for the user to save.',
    replay: 'never',
  }),
  ProposeGoal: declareBuiltinTool<ProposeGoalInput>({
    description: 'Proposes a completion condition for the session.',
    replay: 'never',
  }),
  PushNotification: declareBuiltinTool<PushNotificationInput>({
    description: 'Sends a notification for proactive or scheduled work.',
    replay: 'never',
  }),
  ReadMcpResourceDirTool: declareBuiltinTool<ReadMcpResourceDirInput>({
    description: 'Lists the children of an MCP directory resource.',
    replay: 'safe',
  }),
  ReadMcpResourceTool: declareBuiltinTool<ReadMcpResourceInput>({
    description: 'Reads an MCP resource by URI.',
    replay: 'safe',
  }),
  ReadNotifications: declareBuiltinTool<ReadNotificationsInput>({
    description: 'Reads the notifications of the session.',
    replay: 'safe',
  }),
  RemoteTrigger: declareBuiltinTool<RemoteTriggerInput>({
    description: 'Lists, manages, or runs a claude.ai routine trigger.',
    replay: 'never',
  }),
  ReportFindings: declareBuiltinTool<ReportFindingsInput>({
    description: 'Reports verified code review findings.',
    replay: 'never',
  }),
  ScheduleWakeup: declareBuiltinTool<ScheduleWakeupInput>({
    description: 'Schedules or stops the next iteration of a dynamic loop.',
    replay: 'never',
  }),
  SendFeedback: declareBuiltinTool<UntypedInput>({
    description: 'Sends feedback about Claude Code.',
    replay: 'never',
  }),
  SendMessage: declareBuiltinTool<UntypedInput>({
    description: 'Sends a message to another agent.',
    replay: 'never',
  }),
  SendUserFile: declareBuiltinTool<UntypedInput>({
    description: 'Sends files to the user.',
    replay: 'never',
  }),
  SendUserMessage: declareBuiltinTool<UntypedInput>({
    description: 'Sends a message to the user.',
    replay: 'never',
  }),
  SetGoal: declareBuiltinTool<UntypedInput>({
    description: 'Sets a completion condition for the session.',
    replay: 'never',
  }),
  ShareOnboardingGuide: declareBuiltinTool<UntypedInput>({
    description: 'Creates, updates, inspects, or deletes an onboarding guide.',
    replay: 'never',
  }),
  ShowOnboardingRolePicker: declareBuiltinTool<ShowOnboardingRolePickerInput>({
    description: 'Shows the onboarding role picker.',
    replay: 'never',
  }),
  SubagentHandback: declareBuiltinTool<UntypedInput>({
    description: 'Hands the work of a subagent back to its parent.',
    replay: 'never',
  }),
  TaskCreate: declareBuiltinTool<TaskCreateInput>({
    description: 'Creates a task in the task list of the session.',
    replay: 'never',
  }),
  TaskGet: declareBuiltinTool<TaskGetInput>({
    description: 'Retrieves a task by ID.',
    replay: 'safe',
  }),
  TaskList: declareBuiltinTool<TaskListInput>({
    description: 'Lists the tasks of the session.',
    replay: 'safe',
  }),
  TaskStop: declareBuiltinTool<TaskStopInput>({
    description: 'Stops a running background task by ID.',
    replay: 'never',
  }),
  TaskUpdate: declareBuiltinTool<TaskUpdateInput>({
    description: 'Updates the fields of an existing task.',
    replay: 'never',
  }),
  ToolSearch: declareBuiltinTool<UntypedInput>({
    description: 'Searches and loads deferred tools.',
    replay: 'safe',
  }),
  WaitForMcpServers: declareBuiltinTool<UntypedInput>({
    description: 'Waits for MCP servers that are still connecting.',
    replay: 'safe',
  }),
  Workflow: declareBuiltinTool<WorkflowInput>({
    description: 'Runs or resumes a multi-agent workflow.',
    replay: 'never',
  }),
};

/**
 * Name of one of Claude Code's built-in tools.
 */
export type ClaudeCodeBuiltinToolName = keyof typeof CLAUDE_CODE_BUILTIN_TOOLS;

/**
 * Returns whether a name is the name of one of Claude Code's built-in tools.
 */
export function isClaudeCodeBuiltinToolName(
  name: string,
): name is ClaudeCodeBuiltinToolName {
  return Object.hasOwn(CLAUDE_CODE_BUILTIN_TOOLS, name);
}
