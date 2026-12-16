/* oxlint-disable ai-sdk/require-object-parameter -- Mirrors `@earendil-works/pi-coding-agent` positional signatures for browser compatibility. */
import type { AgentTool } from '@earendil-works/pi-agent-core';
import type {
  BashToolDetails,
  BashToolInput,
  EditOperations,
  EditToolInput,
  FindOperations,
  FindToolInput,
  GrepToolDetails,
  GrepToolInput,
  LsOperations,
  LsToolInput,
  ProviderConfig,
  ReadOperations,
  ReadToolDetails,
  ReadToolInput,
  ResizedImage,
  Skill,
  TruncationResult,
  WriteOperations,
  WriteToolInput,
} from '@earendil-works/pi-coding-agent';
import { posix } from 'node:path';
import { utf8ByteLength, utf8SliceTail } from './pi-utf8';

export type {
  BashToolDetails,
  BashToolInput,
  EditOperations,
  EditToolInput,
  FindOperations,
  FindToolInput,
  GrepToolDetails,
  GrepToolInput,
  LsOperations,
  LsToolInput,
  ProviderConfig,
  ReadOperations,
  ReadToolDetails,
  ReadToolInput,
  Skill,
  TruncationResult,
  WriteOperations,
  WriteToolInput,
};

/**
 * Default maximum UTF-8 bytes retained by Pi's truncation helpers.
 */
export const DEFAULT_MAX_BYTES = 50 * 1024;

/**
 * Default maximum lines retained by Pi's truncation helpers.
 */
export const DEFAULT_MAX_LINES = 2000;

/**
 * Formats a byte count into a human-readable size string (B, KB, or MB).
 */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

/**
 * Truncates a single line to `maxChars` characters.
 */
export function truncateLine(
  line: string,
  maxChars = 500,
): { text: string; wasTruncated: boolean } {
  if (line.length <= maxChars) return { text: line, wasTruncated: false };
  return {
    text: `${line.slice(0, maxChars)}... [truncated]`,
    wasTruncated: true,
  };
}

/**
 * Keeps the leading lines of `content` within the configured line and byte
 * budgets.
 */
export function truncateHead(
  content: string,
  options?: { maxLines?: number; maxBytes?: number },
): TruncationResult {
  const maxLines = options?.maxLines ?? DEFAULT_MAX_LINES;
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_BYTES;
  const totalBytes = utf8ByteLength(content);
  const lines = content.split('\n');
  const totalLines = lines.length;
  if (totalLines <= maxLines && totalBytes <= maxBytes) {
    return {
      content,
      truncated: false,
      truncatedBy: null,
      totalLines,
      totalBytes,
      outputLines: totalLines,
      outputBytes: totalBytes,
      lastLinePartial: false,
      firstLineExceedsLimit: false,
      maxLines,
      maxBytes,
    };
  }
  const out: string[] = [];
  let outputBytes = 0;
  let truncatedBy: 'lines' | 'bytes' = 'lines';
  for (let i = 0; i < lines.length && i < maxLines; i++) {
    const lineBytes = utf8ByteLength(lines[i]) + (i > 0 ? 1 : 0);
    if (outputBytes + lineBytes > maxBytes) {
      truncatedBy = 'bytes';
      break;
    }
    out.push(lines[i]);
    outputBytes += lineBytes;
  }
  const result = out.join('\n');
  return {
    content: result,
    truncated: true,
    truncatedBy,
    totalLines,
    totalBytes,
    outputLines: out.length,
    outputBytes: utf8ByteLength(result),
    lastLinePartial: false,
    firstLineExceedsLimit: out.length === 0 && totalBytes > maxBytes,
    maxLines,
    maxBytes,
  };
}

/**
 * Keeps the trailing lines of `content` within the configured line and byte
 * budgets.
 */
export function truncateTail(
  content: string,
  options?: { maxLines?: number; maxBytes?: number },
): TruncationResult {
  const maxLines = options?.maxLines ?? DEFAULT_MAX_LINES;
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_BYTES;
  const totalBytes = utf8ByteLength(content);
  const lines = content.split('\n');
  const totalLines = lines.length;
  if (totalLines <= maxLines && totalBytes <= maxBytes) {
    return {
      content,
      truncated: false,
      truncatedBy: null,
      totalLines,
      totalBytes,
      outputLines: totalLines,
      outputBytes: totalBytes,
      lastLinePartial: false,
      firstLineExceedsLimit: false,
      maxLines,
      maxBytes,
    };
  }
  const out: string[] = [];
  let outputBytes = 0;
  let truncatedBy: 'lines' | 'bytes' = 'lines';
  let lastLinePartial = false;
  for (let i = lines.length - 1; i >= 0 && out.length < maxLines; i--) {
    const lineBytes = utf8ByteLength(lines[i]) + (out.length > 0 ? 1 : 0);
    if (outputBytes + lineBytes > maxBytes) {
      truncatedBy = 'bytes';
      if (out.length === 0) {
        out.push(utf8SliceTail({ text: lines[i], maxBytes }));
        lastLinePartial = true;
      }
      break;
    }
    out.unshift(lines[i]);
    outputBytes += lineBytes;
  }
  const result = out.join('\n');
  return {
    content: result,
    truncated: true,
    truncatedBy,
    totalLines,
    totalBytes,
    outputLines: out.length,
    outputBytes: utf8ByteLength(result),
    lastLinePartial,
    firstLineExceedsLimit: false,
    maxLines,
    maxBytes,
  };
}

/**
 * Creates synthetic skill source metadata compatible with Pi's `Skill` shape.
 */
export function createSyntheticSourceInfo(
  filePath: string,
  meta: Record<string, unknown>,
) {
  return { filePath, ...meta };
}

/**
 * Escapes XML special characters for skill prompt tags.
 */
function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/**
 * Formats hydrated Pi skills into the `<available_skills>` XML section for the
 * system prompt.
 */
export function formatSkillsForPrompt(
  skills: Skill[],
  readTool: 'read' | 'bash' | 'indirect' = 'read',
): string {
  const visible = skills.filter(skill => !skill.disableModelInvocation);
  if (visible.length === 0) return '';
  const intro =
    readTool === 'read'
      ? 'Use the read tool to load a skill when the task matches its description. Relative paths in a skill refer to its directory.'
      : 'Load a skill file when the task matches its description. Relative paths in a skill refer to its directory.';
  const items = visible
    .map(
      skill =>
        `  <skill>\n    <name>${escapeXml(skill.name)}</name>\n    <description>${escapeXml(skill.description)}</description>\n    <location>${escapeXml(skill.filePath)}</location>\n  </skill>`,
    )
    .join('\n');
  return `${intro}\n\n<available_skills>\n${items}\n</available_skills>`;
}

/**
 * Combined sandbox filesystem operations passed to Pi's built-in tool
 * executors.
 */
type SandboxOps = ReadOperations &
  WriteOperations &
  EditOperations &
  FindOperations &
  LsOperations;

/**
 * Resolves a tool path argument against `cwd`, stripping any leading `@`
 * prefix.
 */
function resolveToolPath(cwd: string, inputPath: string): string {
  const cleaned = inputPath.startsWith('@') ? inputPath.slice(1) : inputPath;
  return posix.isAbsolute(cleaned)
    ? posix.normalize(cleaned)
    : posix.resolve(cwd, cleaned);
}

const READ_PARAMS = {
  type: 'object',
  properties: {
    path: {
      type: 'string',
      description: 'Path to the file to read (relative or absolute)',
    },
    offset: {
      type: 'number',
      description: 'Line number to start reading from (1-indexed)',
    },
    limit: { type: 'number', description: 'Maximum number of lines to read' },
  },
  required: ['path'],
};

const WRITE_PARAMS = {
  type: 'object',
  properties: {
    path: {
      type: 'string',
      description: 'Path to the file to write (relative or absolute)',
    },
    content: { type: 'string', description: 'Content to write to the file' },
  },
  required: ['path', 'content'],
};

const EDIT_PARAMS = {
  type: 'object',
  properties: {
    path: {
      type: 'string',
      description: 'Path to the file to edit (relative or absolute)',
    },
    edits: {
      type: 'array',
      description: 'One or more targeted replacements to apply to the file',
      items: {
        type: 'object',
        properties: {
          oldText: {
            type: 'string',
            description: 'Exact text to find and replace',
          },
          newText: {
            type: 'string',
            description: 'New text to replace the old text with',
          },
        },
        required: ['oldText', 'newText'],
      },
    },
  },
  required: ['path', 'edits'],
};

const BASH_PARAMS = {
  type: 'object',
  properties: {
    command: { type: 'string', description: 'Bash command to execute' },
    timeout: { type: 'number', description: 'Timeout in seconds' },
  },
  required: ['command'],
};

const GREP_PARAMS = {
  type: 'object',
  properties: {
    pattern: { type: 'string', description: 'Search pattern' },
    path: { type: 'string', description: 'Directory or file to search' },
    glob: { type: 'string', description: 'Filter files by glob pattern' },
    ignoreCase: { type: 'boolean', description: 'Case-insensitive search' },
    literal: {
      type: 'boolean',
      description: 'Treat pattern as literal string',
    },
    context: { type: 'number', description: 'Number of context lines' },
    limit: { type: 'number', description: 'Maximum number of matches' },
  },
  required: ['pattern'],
};

const FIND_PARAMS = {
  type: 'object',
  properties: {
    pattern: { type: 'string', description: 'Glob pattern to match files' },
    path: { type: 'string', description: 'Directory to search in' },
    limit: { type: 'number', description: 'Maximum number of results' },
  },
  required: ['pattern'],
};

const LS_PARAMS = {
  type: 'object',
  properties: {
    path: { type: 'string', description: 'Directory to list' },
    limit: { type: 'number', description: 'Maximum number of entries' },
  },
};

/**
 * Browser-safe definition for Pi's `read` built-in tool.
 */
export function createReadToolDefinition(_cwd: string) {
  return {
    name: 'read' as const,
    label: 'read',
    description: 'Read the contents of a file.',
    promptSnippet: 'Read file contents',
    promptGuidelines: ['Use read to examine files before editing.'],
    parameters: READ_PARAMS as never,
  };
}

/**
 * Browser-safe definition for Pi's `write` built-in tool.
 */
export function createWriteToolDefinition(_cwd: string) {
  return {
    name: 'write' as const,
    label: 'write',
    description:
      'Write content to a file, creating parent directories as needed.',
    promptSnippet: 'Create or overwrite files',
    promptGuidelines: ['Use write only for new files or complete rewrites.'],
    parameters: WRITE_PARAMS as never,
  };
}

/**
 * Browser-safe definition for Pi's `edit` built-in tool.
 */
export function createEditToolDefinition(_cwd: string) {
  return {
    name: 'edit' as const,
    label: 'edit',
    description: 'Edit a file by replacing exact text.',
    promptSnippet: 'Make surgical edits to files',
    promptGuidelines: ['Use edit for surgical changes to existing files.'],
    parameters: EDIT_PARAMS as never,
  };
}

/**
 * Browser-safe definition for Pi's `bash` built-in tool.
 */
export function createBashToolDefinition(_cwd: string) {
  return {
    name: 'bash' as const,
    label: 'bash',
    description: 'Execute a bash command in the working directory.',
    promptSnippet: 'Execute bash commands',
    promptGuidelines: [
      'Prefer read, grep, find, and ls over bash for file exploration.',
    ],
    parameters: BASH_PARAMS as never,
  };
}

/**
 * Browser-safe definition for Pi's `grep` built-in tool.
 */
export function createGrepToolDefinition(_cwd: string) {
  return {
    name: 'grep' as const,
    label: 'grep',
    description: 'Search file contents for a pattern.',
    promptSnippet: 'Search file contents for patterns',
    parameters: GREP_PARAMS as never,
  };
}

/**
 * Browser-safe definition for Pi's `find` built-in tool.
 */
export function createFindToolDefinition(_cwd: string) {
  return {
    name: 'find' as const,
    label: 'find',
    description: 'Search for files by glob pattern.',
    promptSnippet: 'Find files by glob pattern',
    parameters: FIND_PARAMS as never,
  };
}

/**
 * Browser-safe definition for Pi's `ls` built-in tool.
 */
export function createLsToolDefinition(_cwd: string) {
  return {
    name: 'ls' as const,
    label: 'ls',
    description: 'List directory contents.',
    promptSnippet: 'List directory contents',
    parameters: LS_PARAMS as never,
  };
}

/**
 * Browser-safe placeholder for Pi's `bash` tool metadata (execution is
 * provided by `createPiBashTool`).
 */
export function createBashTool(cwd: string): AgentTool<never, BashToolDetails> {
  return {
    ...createBashToolDefinition(cwd),
    async execute() {
      throw new Error('Use createPiBashTool for sandbox execution.');
    },
  };
}

/**
 * Browser-safe placeholder for Pi's `grep` tool metadata (execution is
 * provided by `createPiGrepTool`).
 */
export function createGrepTool(cwd: string): AgentTool<never, GrepToolDetails> {
  return {
    ...createGrepToolDefinition(cwd),
    async execute() {
      throw new Error('Use createPiGrepTool for sandbox execution.');
    },
  };
}

/**
 * Browser-safe sandbox-backed executor for Pi's `read` built-in tool.
 */
export function createReadTool(
  cwd: string,
  options: { operations: SandboxOps },
): AgentTool<never, unknown> {
  const decoder = new TextDecoder();
  return {
    ...createReadToolDefinition(cwd),
    async execute(_id, input: ReadToolInput) {
      const target = resolveToolPath(cwd, input.path);
      const bytes = await options.operations.readFile(target);
      const lines = decoder.decode(bytes).split('\n');
      const start = Math.max(0, (input.offset ?? 1) - 1);
      const sliced =
        input.limit != null
          ? lines.slice(start, start + input.limit)
          : lines.slice(start);
      const truncated = truncateHead(sliced.join('\n'));
      return {
        content: [{ type: 'text', text: truncated.content }],
        details: truncated.truncated ? { truncation: truncated } : undefined,
      };
    },
  };
}

/**
 * Browser-safe sandbox-backed executor for Pi's `write` built-in tool.
 */
export function createWriteTool(
  cwd: string,
  options: { operations: SandboxOps },
): AgentTool<never, unknown> {
  return {
    ...createWriteToolDefinition(cwd),
    async execute(_id, input: WriteToolInput) {
      const target = resolveToolPath(cwd, input.path);
      const dir = posix.dirname(target);
      if (dir && dir !== '.') {
        await options.operations.mkdir(dir);
      }
      await options.operations.writeFile(target, input.content);
      return {
        content: [
          {
            type: 'text',
            text: `Successfully wrote ${utf8ByteLength(input.content)} bytes to ${input.path}`,
          },
        ],
        details: undefined,
      };
    },
  };
}

/**
 * Browser-safe sandbox-backed executor for Pi's `edit` built-in tool.
 */
export function createEditTool(
  cwd: string,
  options: { operations: SandboxOps },
): AgentTool<never, unknown> {
  const decoder = new TextDecoder();
  return {
    ...createEditToolDefinition(cwd),
    async execute(_id, input: EditToolInput) {
      const target = resolveToolPath(cwd, input.path);
      const bytes = await options.operations.readFile(target);
      let next = decoder.decode(bytes);
      for (const edit of input.edits) {
        const index = next.indexOf(edit.oldText);
        if (index === -1) {
          throw new Error(
            `Could not find exact text to replace in ${input.path}.`,
          );
        }
        next =
          next.slice(0, index) +
          edit.newText +
          next.slice(index + edit.oldText.length);
      }
      await options.operations.writeFile(target, next);
      return {
        content: [{ type: 'text', text: `Successfully edited ${input.path}` }],
        details: undefined,
      };
    },
  };
}

/**
 * Browser-safe sandbox-backed executor for Pi's `find` built-in tool.
 */
export function createFindTool(
  cwd: string,
  options: { operations: SandboxOps },
): AgentTool<never, unknown> {
  return {
    ...createFindToolDefinition(cwd),
    async execute(_id, input: FindToolInput) {
      const searchRoot = input.path ? resolveToolPath(cwd, input.path) : cwd;
      const matches = await options.operations.glob(input.pattern, searchRoot, {
        ignore: ['**/node_modules/**', '**/.git/**'],
        limit: input.limit ?? 1000,
      });
      return {
        content: [
          {
            type: 'text',
            text:
              matches.length > 0
                ? matches.join('\n')
                : 'No files found matching pattern',
          },
        ],
        details: undefined,
      };
    },
  };
}

/**
 * Browser-safe sandbox-backed executor for Pi's `ls` built-in tool.
 */
export function createLsTool(
  cwd: string,
  options: { operations: SandboxOps },
): AgentTool<never, unknown> {
  return {
    ...createLsToolDefinition(cwd),
    async execute(_id, input: LsToolInput) {
      const target = input.path ? resolveToolPath(cwd, input.path) : cwd;
      const entries = await options.operations.readdir(target);
      const limited = entries.slice(0, input.limit ?? 500);
      return {
        content: [
          {
            type: 'text',
            text: limited.length > 0 ? limited.join('\n') : '(empty directory)',
          },
        ],
        details: undefined,
      };
    },
  };
}

/**
 * Browser-safe stub for Pi's PNG image conversion helper.
 */
export async function convertToPng(
  _base64Data: string,
  _mimeType: string,
): Promise<{ data: string; mimeType: string } | null> {
  return null;
}

/**
 * Browser-safe stub for Pi's image resizing helper.
 */
export async function resizeImage(
  _inputBytes: Uint8Array,
  _mimeType: string,
): Promise<ResizedImage | null> {
  return null;
}

/**
 * Browser-safe stub for Pi's resized image dimension note formatter.
 */
export function formatDimensionNote(_result: ResizedImage): string | undefined {
  return undefined;
}

/**
 * Browser-safe pass-through for Pi's `ReadOperations.readFile` result.
 */
export function toReadFileResult(bytes: Uint8Array): Buffer {
  return bytes as Buffer;
}
