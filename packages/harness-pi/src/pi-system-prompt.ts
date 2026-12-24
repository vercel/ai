import type { HarnessV2TurnSettings } from '@ai-sdk/harness';
import {
  formatSkillsForPrompt,
  type Skill,
} from '@earendil-works/pi-coding-agent';
import {
  PI_BUILTIN_TOOL_DEFINITIONS,
  type PiBuiltinToolName,
} from './pi-builtin-tools';

/*
 * Internal module (not exported from the package entry point) that mirrors
 * Pi's base system prompt composition from `@earendil-works/pi-coding-agent`
 * v1.5.0. `@earendil-works/pi-coding-agent` does not export
 * `buildSystemPrompt` from its package entry point, so the preamble, section
 * wrapping, and standing rules are mirrored here while each built-in tool's
 * `promptSnippet` and `promptGuidelines` are read directly from
 * `PI_BUILTIN_TOOL_DEFINITIONS`.
 *
 * Whenever `@earendil-works/pi-coding-agent` is upgraded, compare this file
 * against the new release's `packages/coding-agent/src/core/system-prompt.ts`,
 * update any changed sections, and bump
 * `PI_SYSTEM_PROMPT_CODING_AGENT_VERSION`. `pi-system-prompt.test.ts` fails as
 * soon as the installed version differs from that constant.
 *
 * Sources at the pinned release:
 * - https://github.com/earendil-works/pi/blob/v1.5.0/packages/coding-agent/src/core/system-prompt.ts
 *   (`buildSystemPromptSections`, `buildRules`, preamble, `<tools>`, `<rules>`,
 *   and `<addendum>` XML section wrapping)
 *
 * Intentional omissions compared to Pi's CLI system prompt:
 * - `<docs>` is omitted because it points to local host filesystem paths
 *   inside `node_modules/@earendil-works/pi-coding-agent` that do not exist
 *   inside the session's sandbox.
 * - `<cwd>` is omitted so pure-text turns do not eagerly resolve
 *   `context.sandbox()`.
 */

/**
 * Internal version guard pinning the `@earendil-works/pi-coding-agent` release
 * that this file's system prompt structure mirrors. Not part of the public
 * package API; verified by `pi-system-prompt.test.ts`.
 */
export const PI_SYSTEM_PROMPT_CODING_AGENT_VERSION = '1.10.0';

/*
 * Verbatim preamble from `buildSystemPromptSections`:
 * https://github.com/earendil-works/pi/blob/v1.5.0/packages/coding-agent/src/core/system-prompt.ts
 */
const PI_BASE_PREAMBLE =
  'You are a coding assistant running inside pi, a coding agent harness. Help users inspect files, run commands, and modify code.';

/*
 * Verbatim standing rules appended by `buildRules`:
 * https://github.com/earendil-works/pi/blob/v1.5.0/packages/coding-agent/src/core/system-prompt.ts
 */
const PI_STANDING_RULES = [
  'Be concise in your responses',
  'Show file paths clearly when working with files',
] as const;

const PI_BUILTIN_TOOL_NAMES = Object.keys(
  PI_BUILTIN_TOOL_DEFINITIONS,
) as ReadonlyArray<PiBuiltinToolName>;

/**
 * Wraps a named system prompt section in XML tags, matching Pi's
 * `buildSystemPromptSections` rendering.
 */
function wrapSection(options: {
  /**
   * XML tag name of the section.
   */
  name: string;

  /**
   * Body content of the section.
   */
  content: string;
}): string {
  return `<${options.name}>\n${options.content}\n</${options.name}>`;
}

/**
 * Builds Pi's base system prompt for a turn, incorporating the active built-in
 * tools' snippets and guidelines, appending the turn's custom `instructions`
 * under `<addendum>` when non-empty, and appending hydrated skills under
 * `<skills>` when present.
 */
export function buildPiSystemPrompt(options: {
  /**
   * Turn settings whose `instructions` and tool overrides shape the prompt.
   */
  settings?: HarnessV2TurnSettings;

  /**
   * Project instruction files discovered in `workDir` (such as `AGENTS.md`),
   * rendered in Pi's `<project_context>` section after `<addendum>`.
   */
  projectContextFiles?: ReadonlyArray<{
    readonly path: string;
    readonly content: string;
  }>;

  /**
   * Hydrated and work-directory skills to list in the `<skills>` section.
   */
  skills?: readonly Skill[];

  /**
   * Whether Pi's built-in `tool_search` tool is exposed for this turn.
   */
  includeToolSearch?: boolean;
}): string {
  const hostToolNames = new Set(
    (options.settings?.activeTools ?? []).map(spec => spec.name),
  );
  const activeBuiltinSet =
    options.settings?.activeBuiltinToolNames != null
      ? new Set(options.settings.activeBuiltinToolNames)
      : undefined;
  const activeBuiltins = PI_BUILTIN_TOOL_NAMES.filter(
    name =>
      !hostToolNames.has(name) &&
      (activeBuiltinSet == null || activeBuiltinSet.has(name)),
  );

  const toolLines = activeBuiltins
    .map(name => {
      const snippet = PI_BUILTIN_TOOL_DEFINITIONS[name].promptSnippet;
      return snippet ? `- ${name}: ${snippet}` : undefined;
    })
    .filter((line): line is string => line !== undefined);
  if (options.includeToolSearch === true) {
    toolLines.push(
      '- tool_search: Search and load deferred tools so they become available to call',
    );
  }
  const toolsBody = `${toolLines.length > 0 ? toolLines.join('\n') : '(none)'}\n\nAdditional tools may be available.`;

  const seenRules = new Set<string>();
  const rules: string[] = [];
  const addRule = (rule: string) => {
    const normalized = rule.trim();
    if (!normalized || seenRules.has(normalized)) return;
    seenRules.add(normalized);
    rules.push(normalized);
  };
  for (const name of activeBuiltins) {
    for (const guideline of PI_BUILTIN_TOOL_DEFINITIONS[name]
      .promptGuidelines ?? []) {
      addRule(guideline);
    }
  }
  for (const rule of PI_STANDING_RULES) {
    addRule(rule);
  }
  const rulesBody = rules.map(rule => `- ${rule}`).join('\n');

  const parts = [
    PI_BASE_PREAMBLE,
    wrapSection({ name: 'tools', content: toolsBody }),
    wrapSection({ name: 'rules', content: rulesBody }),
  ];

  const instructions = options.settings?.instructions;
  if (instructions) {
    parts.push(wrapSection({ name: 'addendum', content: instructions }));
  }

  /*
   * Mirrors `renderProjectContext` in `@earendil-works/pi-coding-agent` v1.5.0:
   * https://github.com/earendil-works/pi/blob/v1.5.0/packages/coding-agent/src/core/system-prompt.ts
   */
  if (
    options.projectContextFiles != null &&
    options.projectContextFiles.length > 0
  ) {
    const projectContextBody = [
      'Project-specific instructions and guidelines:',
      ...options.projectContextFiles.map(
        file =>
          `<project_instructions path="${file.path}">\n${file.content}\n</project_instructions>`,
      ),
    ].join('\n\n');
    parts.push(
      wrapSection({ name: 'project_context', content: projectContextBody }),
    );
  }

  if (options.skills != null && options.skills.length > 0) {
    const fileReadTool = activeBuiltins.includes('read')
      ? 'read'
      : activeBuiltins.includes('bash')
        ? 'bash'
        : 'indirect';
    const skillsPrompt = formatSkillsForPrompt(
      [...options.skills],
      fileReadTool,
    ).trim();
    if (skillsPrompt) {
      parts.push(wrapSection({ name: 'skills', content: skillsPrompt }));
    }
  }

  return parts.join('\n\n');
}
