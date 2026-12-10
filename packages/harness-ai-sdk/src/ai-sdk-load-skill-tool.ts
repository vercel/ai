import {
  harnessV2BuiltinTool,
  type HarnessV2BuiltinTool,
  type HarnessV2ToolExecutionValue,
} from '@ai-sdk/harness';
import { jsonSchema } from '@ai-sdk/provider-utils';
import {
  formatLoadedAiSdkSkill,
  type ResolvedAiSdkSkill,
} from './ai-sdk-skills';

/**
 * Name of the always-on built-in tool for loading skills.
 */
export const LOAD_SKILL_TOOL_NAME = 'loadSkill' as const;

/**
 * Input of a `loadSkill` built-in tool call.
 */
export type LoadSkillToolInput = {
  /**
   * Name of the skill to load.
   */
  readonly name: string;
};

/**
 * Output of a `loadSkill` built-in tool call.
 */
export type LoadSkillToolOutput = {
  /**
   * Name of the loaded skill.
   */
  readonly name: string;

  /**
   * Absolute POSIX path to the skill's `SKILL.md` file in the sandbox.
   */
  readonly path: string;

  /**
   * Full markdown instructions of the skill.
   */
  readonly content: string;
};

/**
 * JSON Schema for `LoadSkillToolInput`.
 */
export const LOAD_SKILL_INPUT_SCHEMA = jsonSchema<LoadSkillToolInput>({
  type: 'object',
  properties: {
    name: {
      type: 'string',
      description: 'The exact name of the skill to load.',
    },
  },
  required: ['name'],
  additionalProperties: false,
});

/**
 * JSON Schema for `LoadSkillToolOutput`.
 */
export const LOAD_SKILL_OUTPUT_SCHEMA = jsonSchema<LoadSkillToolOutput>({
  type: 'object',
  properties: {
    name: { type: 'string' },
    path: { type: 'string' },
    content: { type: 'string' },
  },
  required: ['name', 'path', 'content'],
  additionalProperties: false,
});

/**
 * `HarnessV2BuiltinTool` declaration for the enforced `loadSkill` tool.
 */
export const LOAD_SKILL_BUILTIN_TOOL: HarnessV2BuiltinTool<
  LoadSkillToolInput,
  LoadSkillToolOutput
> = harnessV2BuiltinTool({
  description:
    'Load the full instructions and file path of an available skill by name. Use this when a task matches one of the skills listed in your instructions.',
  inputSchema: LOAD_SKILL_INPUT_SCHEMA,
  outputSchema: LOAD_SKILL_OUTPUT_SCHEMA,
  canonicalTool: {
    kind: 'skill',
    getName: input => input.name,
  },
});

/**
 * Executes a `loadSkill` built-in tool call against the turn's resolved skills.
 */
export function executeLoadSkillTool(options: {
  /**
   * Parsed tool input.
   */
  input: LoadSkillToolInput;

  /**
   * Resolved skills available in the current turn.
   */
  skills: ReadonlyArray<ResolvedAiSdkSkill>;
}): HarnessV2ToolExecutionValue<LoadSkillToolOutput> {
  const { input, skills } = options;
  const resolved = skills.find(entry => entry.skill.name === input.name);

  if (resolved == null) {
    const available =
      skills.length > 0
        ? `Available skills: ${skills.map(entry => entry.skill.name).join(', ')}.`
        : 'No skills are available in this session.';
    const message = `Skill "${input.name}" was not found. ${available}`;
    return {
      raw: {
        name: input.name,
        path: '',
        content: message,
      },
      modelOutput: {
        type: 'error-text',
        value: message,
      },
      isError: true,
    };
  }

  return {
    raw: {
      name: resolved.skill.name,
      path: resolved.filePath,
      content: resolved.skill.content,
    },
    modelOutput: {
      type: 'text',
      value: formatLoadedAiSdkSkill({ resolved }),
    },
  };
}
