import { shellQuote } from '@ai-sdk/harness/utils';
import {
  convertBase64ToUint8Array,
  convertUint8ArrayToBase64,
} from '@ai-sdk/provider-utils';
import type {
  FxEditFileInput,
  FxReadFileInput,
  FxWriteFileInput,
} from './fx-builtin-tool-specs';
import type { FxBuiltinToolOutput, FxToolSandbox } from './fx-builtin-tools';
import {
  createFxOutputCapture,
  readFxChunks,
  toUtf8BoundaryEnd,
} from './fx-sandbox-output';
import {
  decodeFxModelSafeText,
  getUtf8ByteLength,
  isFxToolOutput,
  readFxIntegerField,
  resolveFxPathField,
  statFxSandboxPath,
  toFxToolError,
  toFxToolFailure,
} from './fx-tool-paths';

const MiB = 1024 * 1024;

/*
 * fx's limits for its file tools: `default_max_read_file_lines` and
 * `default_max_read_file_line_len` in `tool_dispatch.zig`, the snapshot and
 * output caps in `read_file.zig`, `max_content_bytes` in `write_file.zig`,
 * and `max_encoded_image_bytes` in `image_data.zig`, all at
 * https://github.com/vercel-labs/fx/tree/v0.0.16/src
 */
const READ_LINES = 400;
const LINE_LENGTH = 2000;
const READ_SNAPSHOT_BYTES = 10 * MiB;
const READ_OUTPUT_BYTES = 256 * 1024;
const CONTENT_BYTES = 4 * MiB;
const MAX_ENCODED_IMAGE_BYTES = 5 * MiB;

/**
 * Returns the media type of an image from its leading bytes, for the image
 * formats fx's `read_file` attaches (PNG, JPEG, GIF and WebP).
 */
export function detectImageMediaType(options: {
  /**
   * Leading bytes of the file.
   */
  bytes: Uint8Array;
}): string | undefined {
  const { bytes } = options;
  const startsWith = (...signature: number[]) =>
    signature.every((byte, index) => bytes[index] === byte);
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return 'image/png';
  }
  if (startsWith(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (startsWith(0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (
    startsWith(0x52, 0x49, 0x46, 0x46) &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return undefined;
}

/**
 * Returns fx's `read_file` result for an image: the image attached to the
 * result when its base64 encoding fits fx's 5 MiB attach limit, otherwise a
 * note with recovery guidance. fx's pixel size check is not performed; the
 * model provider rejects images it cannot take.
 */
function toImageResult(options: {
  /**
   * Path as fx shows it.
   */
  rel: string;

  /**
   * Media type of the image.
   */
  mediaType: string;

  /**
   * Bytes of the image.
   */
  bytes: Uint8Array;

  /**
   * Size of the image in bytes, which is larger than `bytes` when the file
   * was only read up to the snapshot limit.
   */
  size: number;
}): FxBuiltinToolOutput {
  const { rel, mediaType, bytes, size } = options;
  const encodedLength = Math.ceil(bytes.length / 3) * 4;
  if (size > READ_SNAPSHOT_BYTES || encodedLength > MAX_ENCODED_IMAGE_BYTES) {
    const reason =
      size > READ_SNAPSHOT_BYTES
        ? "the file exceeds read_file's 10 MiB read limit"
        : 'the image exceeds the 5 MiB encoded attach limit';
    return {
      text: `<path>${rel}</path>\n<content>image not attached: ${mediaType} (${size} bytes); ${reason}. Use an available image tool to save a smaller copy to a new file, then read_file the copy. If no image tool is available, ask the user before installing one.</content>`,
    };
  }
  return {
    text: `<path>${rel}</path>\n<content>image attached (${mediaType}, ${size} bytes)</content>`,
    images: [{ mediaType, data: convertUint8ArrayToBase64(bytes) }],
  };
}

/**
 * File contents `read_file` works on: at most the bytes of a snapshot, and
 * whether they are the whole file.
 */
export type FxFileSnapshot = {
  /**
   * Bytes read.
   */
  bytes: Uint8Array;

  /**
   * Whether `bytes` is the whole file.
   */
  complete: boolean;

  /**
   * Size of the file in bytes, from its stat when only a snapshot was read.
   */
  totalBytes: number;
};

/**
 * Reads at most `limitBytes` from the start of a file with `base64` in the
 * sandbox, so that the host never holds more of the file than that: a
 * session's read primitives load a whole file before they return, and the
 * workspace can hold a file of any size.
 *
 * The command reads the file rather than a pipeline so that a file it cannot
 * read fails the read instead of looking like an empty one, and it encodes
 * the bytes because a sandbox stream carries text: an unencoded read would
 * replace every byte that is not valid UTF-8. A sandbox that cannot run the
 * read, for example because it caps what a command may print, resolves to
 * `undefined` instead.
 */
async function readFileHead(options: {
  /**
   * Sandbox the file is in.
   */
  sandbox: FxToolSandbox;

  /**
   * Absolute path of the file.
   */
  path: string;

  /**
   * Maximum bytes to read.
   */
  limitBytes: number;

  /**
   * Aborts the read.
   */
  abortSignal: AbortSignal;
}): Promise<
  | {
      /**
       * Bytes read, at most `limitBytes`.
       */
      bytes: Uint8Array;

      /**
       * Whether the file has more bytes than `limitBytes`.
       */
      exceeded: boolean;
    }
  | undefined
> {
  const { sandbox, path, limitBytes, abortSignal } = options;
  const { session, workDir } = sandbox;
  /*
   * One byte past the limit tells the caller whether the file goes on, and
   * the capture stops the command once the encoded output passes what that
   * needs, so neither the command nor the host can grow without bound.
   */
  const limit = limitBytes + 1;
  const encodedLimit = Math.ceil(limit / 3) * 4;
  const capture = createFxOutputCapture({
    // Base64 can wrap its lines, which are kept and dropped when decoding.
    headBytes: encodedLimit + Math.ceil(encodedLimit / 76) + 8,
    tailBytes: 0,
  });
  const limitController = new AbortController();
  let stopped = false;
  const onChunk = (chunk: Uint8Array) => {
    capture.add(chunk);
    if (!stopped && !capture.complete) {
      stopped = true;
      limitController.abort(new Error('read limit'));
      // Stopping is best effort: the abort ends the streams, and a sandbox
      // that can kill the command is asked to do so as well.
      try {
        void Promise.resolve(child.kill()).catch(() => {});
      } catch {}
    }
  };
  const readAbortSignal = AbortSignal.any([
    abortSignal,
    limitController.signal,
  ]);
  let child: Awaited<ReturnType<typeof session.workspace.spawn>>;
  try {
    child = await session.workspace.spawn({
      command: `base64 ${shellQuote(path)}`,
      workingDirectory: workDir,
      abortSignal: readAbortSignal,
    });
  } catch (error) {
    // A sandbox that cannot start the read at all counts as a refused read.
    if (abortSignal.aborted) throw error;
    return undefined;
  }
  let exitCode: number | null = null;
  try {
    const [result] = await Promise.all([
      child.exited,
      readFxChunks({
        stream: child.stdout,
        onChunk,
        abortSignal: readAbortSignal,
      }),
      readFxChunks({
        stream: child.stderr,
        onChunk: () => {},
        abortSignal: readAbortSignal,
      }),
    ]);
    exitCode = result.exitCode;
  } catch (error) {
    if (abortSignal.aborted) throw error;
    if (!stopped) throw error;
  }
  /*
   * A backend that ends the streams when the caller aborts would otherwise
   * pass its partial output on as a complete read.
   */
  abortSignal.throwIfAborted();
  /*
   * A sandbox can refuse the read, e.g. because it caps what a command may
   * print or because the file is missing, so a failed read is reported for
   * the caller to report instead of reading the file as a whole.
   */
  if (!stopped && exitCode != null && exitCode !== 0) return undefined;
  const kept = capture.toBytes();
  const encoded = new TextDecoder().decode(kept).replace(/\s+/g, '');
  /*
   * Decoding ignores what is not base64, so a read that printed something
   * else, or arrived short, would decode to other bytes; such a read is
   * reported as refused rather than used as the file.
   */
  if (
    !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded) ||
    (capture.complete && encoded.length % 4 !== 0)
  ) {
    return undefined;
  }
  const usableEncoded = capture.complete
    ? encoded
    : encoded.slice(0, encoded.length - (encoded.length % 4));
  const decoded = convertBase64ToUint8Array(usableEncoded);
  return {
    bytes: decoded.subarray(0, limitBytes),
    exceeded: !capture.complete || decoded.length > limitBytes,
  };
}

/**
 * Reads at most `limitBytes` of a file with the encoded command, or resolves
 * to `undefined` when the sandbox cannot run that read.
 */
export async function readFileWithin(options: {
  /**
   * Sandbox the file is in.
   */
  sandbox: FxToolSandbox;

  /**
   * Absolute path of the file.
   */
  path: string;

  /**
   * Maximum bytes to keep.
   */
  limitBytes: number;

  /**
   * Aborts the read.
   */
  abortSignal: AbortSignal;
}): Promise<FxFileSnapshot | undefined> {
  const head = await readFileHead(options);
  if (head == null) return undefined;
  return {
    bytes: head.bytes,
    complete: !head.exceeded,
    totalBytes: head.bytes.length,
  };
}

/**
 * Reads the bytes of a snapshot of a file with a bounded, encoded `base64`
 * command in the sandbox, so that the host holds at most a snapshot of it
 * whatever size the file has when it is read. Throws when the sandbox cannot
 * run that command, since the session's own read primitives would load the
 * whole file instead.
 */
async function readFileSnapshot(options: {
  /**
   * Sandbox the file is in.
   */
  sandbox: FxToolSandbox;

  /**
   * Absolute path of the file.
   */
  path: string;

  /**
   * Size of the file from its stat.
   */
  size: number;

  /**
   * Aborts the read.
   */
  abortSignal: AbortSignal;
}): Promise<FxFileSnapshot> {
  const { sandbox, path, size, abortSignal } = options;
  /*
   * Every read goes through the bounded command, so the size its stat
   * reported is only a hint: a file that grew or was replaced before the
   * read still cannot make the host hold more than a snapshot.
   */
  const head = await readFileHead({
    sandbox,
    path,
    limitBytes: READ_SNAPSHOT_BYTES,
    abortSignal,
  });
  if (head == null) {
    throw new Error(
      `could not read ${path}: the sandbox could not run the bounded read (it may be missing or unreadable, or unsupported by the sandbox)`,
    );
  }
  /*
   * A snapshot that stops inside a UTF-8 character is cut back to the
   * character boundary, so that a text file decodes instead of being
   * reported as binary.
   */
  const bytes = head.exceeded
    ? head.bytes.subarray(
        0,
        toUtf8BoundaryEnd({ bytes: head.bytes, end: head.bytes.length }),
      )
    : head.bytes;
  return {
    bytes,
    complete: !head.exceeded,
    totalBytes: head.exceeded ? Math.max(size, bytes.length + 1) : bytes.length,
  };
}

/**
 * Runs fx's `read_file` on the sandbox: up to 400 numbered lines from
 * `start_line` (each clipped at 2000 characters, all within 256 KiB of
 * output) wrapped in `<path>` and `<content>`, with a notice when lines were
 * left out. Images are attached, and other binary files are omitted. A file
 * larger than a snapshot is only read up to the snapshot limit.
 */
export async function readFxFile(options: {
  /**
   * Sandbox the tool runs on.
   */
  sandbox: FxToolSandbox;

  /**
   * Tool input given by the model.
   */
  input: FxReadFileInput;

  /**
   * Aborts the tool.
   */
  abortSignal: AbortSignal;
}): Promise<FxBuiltinToolOutput> {
  const { sandbox, input, abortSignal } = options;
  const { session, workDir, home } = sandbox;
  const target = resolveFxPathField({
    toolName: 'read_file',
    field: 'path',
    value: input.path,
    workDir,
    home,
  });
  if (isFxToolOutput(target)) return target;
  const start = readFxIntegerField({
    toolName: 'read_file',
    field: 'start_line',
    value: input.start_line,
    min: 1,
  });
  if (isFxToolOutput(start)) return start;
  const count = readFxIntegerField({
    toolName: 'read_file',
    field: 'line_count',
    value: input.line_count,
    min: 1,
  });
  if (isFxToolOutput(count)) return count;
  const startLine = start ?? 1;
  const lineCount = Math.min(count ?? READ_LINES, READ_LINES);

  const stat = await statFxSandboxPath({
    workspace: session.workspace,
    workDir,
    path: target.abs,
    abortSignal,
  });
  if (stat == null) {
    return toFxToolFailure({
      toolName: 'read_file',
      message: 'read_file failed',
      details: { field: 'path', path: target.abs, error: 'FileNotFound' },
      suggestion:
        'Run glob_files to discover matching paths, or check the path relative to the workspace.',
    });
  }
  if (stat.type !== 'file') {
    return toFxToolFailure({
      toolName: 'read_file',
      message: 'read_file requires a regular file',
      details: { field: 'path', path: target.abs, error: 'NotRegularFile' },
      suggestion:
        'Use glob_files to inspect directory contents, then choose a regular file.',
    });
  }
  const snapshot = await readFileSnapshot({
    sandbox,
    path: target.abs,
    size: stat.size,
    abortSignal,
  });
  const { bytes, complete, totalBytes } = snapshot;
  const mediaType = detectImageMediaType({ bytes });
  if (mediaType != null) {
    return toImageResult({
      rel: target.rel,
      mediaType,
      bytes,
      size: totalBytes,
    });
  }
  const text = decodeFxModelSafeText({ bytes });
  if (text === undefined) {
    return {
      text: `<path>${target.rel}</path>\n<content>binary or non-utf8 file omitted (${totalBytes} bytes)</content>`,
    };
  }

  /*
   * Collects the lines fx keeps: from `start_line`, at most `lineCount`, each
   * clipped, as long as the rendered output (line numbers padded to the
   * widest one, a tab, the line and a newline) stays within the output cap.
   * The budget is recomputed when the number width grows.
   */
  const records: Array<{ number: number; text: string }> = [];
  let total = 0;
  let truncated = false;
  let stopped = false;
  let width = 1;
  let budget = 0;
  for (let at = 0, number = 1; at < text.length; number++) {
    const end = text.indexOf('\n', at);
    const line = text.slice(at, end === -1 ? text.length : end);
    total = number;
    if (!stopped && number >= startLine) {
      if (records.length >= lineCount) {
        truncated = true;
        stopped = true;
      } else {
        const digits = String(number).length;
        if (digits > width) {
          budget += records.length * (digits - width);
          width = digits;
        }
        const clipped =
          line.length > LINE_LENGTH
            ? `${line.slice(0, LINE_LENGTH)}... (line truncated)`
            : line;
        const rendered = budget + width + 1 + getUtf8ByteLength(clipped) + 1;
        if (rendered > READ_OUTPUT_BYTES) {
          truncated = true;
          stopped = true;
        } else {
          if (clipped !== line) truncated = true;
          records.push({ number, text: clipped });
          budget = rendered;
        }
      }
    }
    if (end === -1) break;
    at = end + 1;
  }

  let out = `<path>${target.rel}</path>\n<content>\n`;
  const last = records.at(-1);
  if (last != null) {
    const lastWidth = String(last.number).length;
    for (const record of records) {
      out += `${record.number}${' '.repeat(lastWidth - String(record.number).length)}\t${record.text}\n`;
    }
  } else if (total > 0 && startLine > total) {
    out += `... [start_line ${startLine} is beyond end of file; total lines ${total}]\n`;
  }
  const whole = !truncated && startLine === 1 && records.length === total;
  if ((!whole || !complete) && (records.length > 0 || truncated)) {
    out += complete
      ? `... [showing ${records.length} of ${total} lines; use start_line/line_count to read more.]\n`
      : `... [showing ${records.length} of at least ${total} lines; file snapshot was capped before EOF.]\n`;
  }
  return { text: `${out}</content>` };
}

/**
 * Runs fx's `write_file` on the sandbox: writes the complete contents,
 * creating parent directories, and reports `wrote <path> (<n> bytes)`, or
 * that nothing changed when the file already has the contents.
 */
export async function writeFxFile(options: {
  /**
   * Sandbox the tool runs on.
   */
  sandbox: FxToolSandbox;

  /**
   * Tool input given by the model.
   */
  input: FxWriteFileInput;

  /**
   * Aborts the tool.
   */
  abortSignal: AbortSignal;
}): Promise<FxBuiltinToolOutput> {
  const { sandbox, input, abortSignal } = options;
  const { session, workDir, home } = sandbox;
  const target = resolveFxPathField({
    toolName: 'write_file',
    field: 'path',
    value: input.path,
    workDir,
    home,
  });
  if (isFxToolOutput(target)) return target;
  if (typeof input.content !== 'string') {
    return toFxToolError({
      text: 'write_file field "content" must be a string',
    });
  }
  const { content } = input;
  const contentBytes = getUtf8ByteLength(content);
  if (contentBytes > CONTENT_BYTES) {
    return toFxToolError({
      text: 'write_file failed: content exceeds the 4 MiB preparation limit',
    });
  }
  const stat = await statFxSandboxPath({
    workspace: session.workspace,
    workDir,
    path: target.abs,
    abortSignal,
  });
  if (stat != null && stat.type !== 'file') {
    return toFxToolError({
      text: 'file mutation preparation failed: target is not a regular file',
    });
  }
  /*
   * A file can only have the content if it has the content's size, and the
   * read is bounded by that size, so a file of another size is not read:
   * the content cannot be in it, and reading it would load a file of any
   * size into host memory.
   */
  if (stat != null && stat.size === contentBytes) {
    const existing = await readFileWithin({
      sandbox,
      path: target.abs,
      limitBytes: contentBytes,
      abortSignal,
    });
    if (
      existing != null &&
      existing.complete &&
      existing.bytes.length === contentBytes &&
      decodeFxModelSafeText({ bytes: existing.bytes }) === content
    ) {
      return {
        text: `No changes to ${target.rel}; it already contains the requested content`,
      };
    }
  }
  await session.workspace.writeFiles({
    files: [{ path: target.abs, content }],
    abortSignal,
  });
  return {
    text: `wrote ${target.rel} (${contentBytes} bytes)`,
  };
}

/**
 * Runs fx's `edit_file` on the sandbox: replaces the one exact occurrence of
 * `old_string` with `new_string` and reports `edited <path> (<n> bytes)`,
 * with fx's failures for missing, repeated or identical strings.
 */
export async function editFxFile(options: {
  /**
   * Sandbox the tool runs on.
   */
  sandbox: FxToolSandbox;

  /**
   * Tool input given by the model.
   */
  input: FxEditFileInput;

  /**
   * Aborts the tool.
   */
  abortSignal: AbortSignal;
}): Promise<FxBuiltinToolOutput> {
  const { sandbox, input, abortSignal } = options;
  const { session, workDir, home } = sandbox;
  const target = resolveFxPathField({
    toolName: 'edit_file',
    field: 'path',
    value: input.path,
    workDir,
    home,
  });
  if (isFxToolOutput(target)) return target;
  for (const field of ['old_string', 'new_string'] as const) {
    if (typeof input[field] !== 'string') {
      return toFxToolError({
        text: `edit_file field "${field}" must be a string`,
      });
    }
  }
  const { old_string: oldString, new_string: newString } = input;
  if (oldString === newString) {
    return toFxToolError({
      text: 'edit_file failed: old_string and new_string are identical',
    });
  }
  const stat = await statFxSandboxPath({
    workspace: session.workspace,
    workDir,
    path: target.abs,
    abortSignal,
  });
  if (stat == null) {
    return toFxToolError({
      text: 'file mutation preparation failed: approved filesystem identity changed',
    });
  }
  if (stat.type !== 'file') {
    return toFxToolError({
      text: 'file mutation preparation failed: target is not a regular file',
    });
  }
  /*
   * The preimage limit is checked before the file is read, so a file of any
   * size is never loaded into host memory just to be rejected for its size.
   */
  if (stat.size > CONTENT_BYTES) {
    return toFxToolError({
      text: 'file mutation preparation failed: preimage exceeds the 4 MiB preparation limit',
    });
  }
  const preimage = await readFileWithin({
    sandbox,
    path: target.abs,
    limitBytes: CONTENT_BYTES,
    abortSignal,
  });
  if (preimage == null) {
    return toFxToolError({
      text: 'file mutation preparation failed: unable to read the approved preimage',
    });
  }
  if (!preimage.complete) {
    return toFxToolError({
      text: 'file mutation preparation failed: preimage exceeds the 4 MiB preparation limit',
    });
  }
  const before = decodeFxModelSafeText({ bytes: preimage.bytes });
  if (before === undefined) {
    return toFxToolError({
      text: 'file mutation preparation failed: unable to read the approved preimage',
    });
  }
  let occurrences = 0;
  if (oldString !== '') {
    for (
      let at = before.indexOf(oldString);
      at !== -1;
      at = before.indexOf(oldString, at + oldString.length)
    ) {
      occurrences++;
    }
  }
  if (occurrences === 0) {
    return toFxToolError({
      text: 'edit_file failed: old_string not found in file. Re-read the file to see its current contents; if the change is already applied, do not retry this edit.',
    });
  }
  if (occurrences > 1) {
    return toFxToolError({
      text: `edit_file failed: old_string is not unique (found ${occurrences} occurrences), provide more context`,
    });
  }
  const at = before.indexOf(oldString);
  const after =
    before.slice(0, at) + newString + before.slice(at + oldString.length);
  if (getUtf8ByteLength(after) > CONTENT_BYTES) {
    return toFxToolError({
      text: 'edit_file failed: postimage exceeds the 4 MiB preparation limit',
    });
  }
  await session.workspace.writeFiles({
    files: [{ path: target.abs, content: after }],
    abortSignal,
  });
  return {
    text: `edited ${target.rel} (${getUtf8ByteLength(after)} bytes)`,
  };
}
