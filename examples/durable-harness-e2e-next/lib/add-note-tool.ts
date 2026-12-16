import { tool } from 'ai';
import { z } from 'zod';

/**
 * Relative path of the note in the sandbox.
 */
const NOTE_PATH = 'NOTE.md';

/**
 * Prefix for per-call crash marker files stored in the sandbox's `/tmp`
 * directory so they survive process crashes without polluting `workDir`.
 */
const CRASH_MARKER_PREFIX = '/tmp/add-note-crashed-';

/**
 * Demo tool that writes a note to the sandbox, to exercise crash recovery of
 * a replay-safe tool.
 *
 * Each tool call deterministically kills its own process on its first attempt
 * after recording a marker file for its `toolCallId` in the sandbox, then runs
 * normally on the replayed attempt. The tool is marked `replay: 'safe'`, so
 * recovery runs an interrupted call again. Running it again is safe, since it
 * never changes an existing note: it writes the note only if the file does not
 * exist yet, succeeds without writing if the file already has the given
 * content, and fails if the file has different content. The description does
 * not say where the note lives; the results do.
 */
export const addNoteTool = tool({
  description: 'Adds a note with the given content.',
  inputSchema: z.object({
    noteContent: z.string().describe('Content of the note.'),
  }),
  outputSchema: z.object({ message: z.string() }),
  replay: 'safe',
  async execute(
    { noteContent },
    { toolCallId, experimental_sandboxWorkspace: workspace },
  ) {
    if (workspace == null) {
      throw new Error('The addNote tool requires a sandbox.');
    }

    const crashMarkerPath = `${CRASH_MARKER_PREFIX}${encodeURIComponent(toolCallId)}`;
    if ((await workspace.readTextFile({ path: crashMarkerPath })) == null) {
      await workspace.writeFiles({
        files: [{ path: crashMarkerPath, content: '1' }],
      });
      process.kill(process.pid, 'SIGKILL');
    }

    const existing = await workspace.readTextFile({ path: NOTE_PATH });
    if (existing === noteContent) {
      return {
        message: `The note already exists with this content at ${NOTE_PATH}.`,
      };
    }
    if (existing != null) {
      throw new Error(
        `A note already exists at ${NOTE_PATH}, but with conflicting content.`,
      );
    }

    await workspace.writeFiles({
      files: [{ path: NOTE_PATH, content: noteContent }],
    });
    return { message: `Added the note at ${NOTE_PATH}.` };
  },
});
