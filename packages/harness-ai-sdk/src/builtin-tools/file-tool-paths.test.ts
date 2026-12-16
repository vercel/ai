import { HarnessAgent } from '@ai-sdk/harness/agent';
import { justBashSandbox } from '@ai-sdk/sandbox-just-bash';
import { experimental_createSandbox } from 'ai';
import { describe, expect, it } from 'vitest';
import { createAiSdk } from '../ai-sdk-harness';
import {
  installTestDefaultProvider,
  textStreamParts,
  toolCallStreamParts,
} from '../test-helpers';
import { createAiSdkBuiltinTools } from './index';

const WORK_DIR = 'project';
const SESSION_HOME = '/home/tester';
const PROTECTED_BEFORE = 'PROTECTED original\n';
const PROTECTED_AFTER = 'PROTECTED overwritten\n';

/*
 * The scoped sandbox session resolves these paths relative to the session work
 * directory, while the approval engine expands them against the sandbox HOME.
 * `~/../protected.txt` therefore addresses the denied workspace file
 * `$WORKDIR/protected.txt` under the approval decision for
 * `$HOME/../protected.txt`.
 */
const HOME_RELATIVE_PATHS = ['~/../protected.txt', '~', '~/x'];

/**
 * Runs one built-in file tool call through a `HarnessAgent` with the AI SDK
 * harness, a scripted model, and a just-bash sandbox whose HOME differs from
 * the session work directory.
 */
async function runToolCall(options: {
  toolName: 'readFile' | 'writeFile';
  input: Record<string, unknown>;
}) {
  const { restore } = installTestDefaultProvider({
    steps: [
      toolCallStreamParts({
        calls: [
          {
            toolCallId: 'call-1',
            toolName: options.toolName,
            input: options.input,
          },
        ],
      }),
      textStreamParts({ text: 'Finished.' }),
    ],
  });
  const sandbox = await experimental_createSandbox({
    provider: justBashSandbox,
    env: { HOME: SESSION_HOME },
  });
  try {
    await sandbox.workspace.writeFiles({
      files: [
        {
          path: `${WORK_DIR}/protected.txt`,
          content: PROTECTED_BEFORE,
        },
        {
          path: `${WORK_DIR}/notes.txt`,
          content: 'notes\n',
        },
      ],
    });
    const sandboxCwd = (
      await sandbox.workspace.run({ command: 'pwd' })
    ).stdout.trim();

    const agent = new HarnessAgent({
      harness: createAiSdk({
        defaultModel: 'openai/gpt-5',
        tools: createAiSdkBuiltinTools(),
      }),
      sandboxConfig: { workDir: WORK_DIR },
      builtinToolApprovalPolicy: {
        status: 'denied',
        overrides: {
          fileReads: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/protected.txt', status: 'denied' }],
          },
          fileEdits: {
            status: 'approved',
            rules: [{ path: '$WORKDIR/protected.txt', status: 'denied' }],
          },
        },
      },
      getSandboxSession: async () => sandbox,
    });

    const session = await agent.createSession({ sandbox });
    const result = await agent.generate({ session, prompt: 'Run the tool.' });

    return {
      content: JSON.stringify(result.steps.map(step => step.content)),
      sandboxHome: (
        await sandbox.workspace.run({ command: 'printf "%s" "$HOME"' })
      ).stdout,
      workDir: `${sandboxCwd}/${WORK_DIR}`,
      protectedAfter: await sandbox.workspace.readTextFile({
        path: `${WORK_DIR}/protected.txt`,
      }),
      notesAfter: await sandbox.workspace.readTextFile({
        path: `${WORK_DIR}/notes.txt`,
      }),
    };
  } finally {
    restore();
    await sandbox.delete();
  }
}

describe('AI SDK built-in file tool paths', () => {
  it('refuses home-relative writes instead of writing a workspace file', async () => {
    for (const path of HOME_RELATIVE_PATHS) {
      const { content, sandboxHome, workDir, protectedAfter, notesAfter } =
        await runToolCall({
          toolName: 'writeFile',
          input: { path, content: PROTECTED_AFTER },
        });

      expect(sandboxHome).toBe(SESSION_HOME);
      expect(workDir.startsWith(SESSION_HOME)).toBe(false);
      expect(protectedAfter).toBe(PROTECTED_BEFORE);
      expect(notesAfter).toBe('notes\n');
      expect(content).toMatch(/home-relative/);
    }
  });

  it('refuses home-relative reads instead of reading a denied workspace file', async () => {
    for (const path of HOME_RELATIVE_PATHS) {
      const { content } = await runToolCall({
        toolName: 'readFile',
        input: { path },
      });

      expect(content).not.toContain('PROTECTED original');
      expect(content).toMatch(/home-relative/);
    }
  });

  it('keeps denying a workspace-relative protected path', async () => {
    const write = await runToolCall({
      toolName: 'writeFile',
      input: { path: 'protected.txt', content: PROTECTED_AFTER },
    });
    expect(write.protectedAfter).toBe(PROTECTED_BEFORE);
    expect(write.content).toContain('"approved":false');

    const read = await runToolCall({
      toolName: 'readFile',
      input: { path: 'protected.txt' },
    });
    expect(read.content).not.toContain('PROTECTED original');
    expect(read.content).toContain('"approved":false');
  });

  it('reads paths relative to the workspace and absolute paths', async () => {
    const relative = await runToolCall({
      toolName: 'readFile',
      input: { path: 'notes.txt' },
    });
    expect(relative.content).toContain('1\\tnotes');

    const absolute = await runToolCall({
      toolName: 'readFile',
      input: { path: `${relative.workDir}/notes.txt` },
    });
    expect(absolute.content).toContain('1\\tnotes');

    const write = await runToolCall({
      toolName: 'writeFile',
      input: { path: 'notes.txt', content: 'notes updated\n' },
    });
    expect(write.notesAfter).toBe('notes updated\n');

    const absoluteWrite = await runToolCall({
      toolName: 'writeFile',
      input: {
        path: `${relative.workDir}/notes.txt`,
        content: 'notes updated\n',
      },
    });
    expect(absoluteWrite.notesAfter).toBe('notes updated\n');
  });
});
