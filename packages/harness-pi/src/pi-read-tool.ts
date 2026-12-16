import {
  convertBase64ToUint8Array,
  convertUint8ArrayToBase64,
} from '@ai-sdk/provider-utils';
import type { AgentToolResult } from '@earendil-works/pi-agent-core';
import type { ImageContent, TextContent } from '@earendil-works/pi-ai';
import {
  convertToPng,
  createReadTool,
  DEFAULT_MAX_BYTES,
  formatDimensionNote,
  formatSize,
  resizeImage,
  truncateHead,
  type ReadOperations,
  type ReadToolDetails,
  type ReadToolInput,
} from './pi-coding-agent-compat.node';
import path from 'node:path';
import { utf8ByteLength } from './pi-utf8';

const textDecoder = new TextDecoder();

const MAX_IMAGE_DIMENSION = 16_384;
const MAX_IMAGE_PIXELS = 64_000_000;
const MAX_JPEG_SEGMENTS = 1024;
const MAX_ISOBMFF_DEPTH = 8;
const MAX_ISOBMFF_BOXES = 256;

/**
 * Width and height parsed from an image file header before full decoding.
 */
type ImageDimensions = {
  /**
   * Image width in pixels.
   */
  readonly width: number;

  /**
   * Image height in pixels.
   */
  readonly height: number;
};

/**
 * Decodes an ASCII byte slice from a `Uint8Array`.
 */
function readAscii(options: {
  readonly bytes: Uint8Array;
  readonly start: number;
  readonly end: number;
}): string {
  const { bytes, start, end } = options;
  let result = '';
  for (let i = start; i < end; i++) {
    result += String.fromCharCode(bytes[i]);
  }
  return result;
}

/**
 * Reads PNG dimensions from the `IHDR` chunk.
 */
function readPngDimensions(buffer: Uint8Array): ImageDimensions | null {
  if (
    buffer.length < 24 ||
    buffer[0] !== 0x89 ||
    buffer[1] !== 0x50 ||
    buffer[2] !== 0x4e ||
    buffer[3] !== 0x47 ||
    buffer[4] !== 0x0d ||
    buffer[5] !== 0x0a ||
    buffer[6] !== 0x1a ||
    buffer[7] !== 0x0a ||
    readAscii({ bytes: buffer, start: 12, end: 16 }) !== 'IHDR'
  ) {
    return null;
  }
  const view = new DataView(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength,
  );
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
  };
}

/**
 * Reads GIF dimensions from the logical screen descriptor.
 */
function readGifDimensions(buffer: Uint8Array): ImageDimensions | null {
  if (buffer.length < 10) return null;
  const header = readAscii({ bytes: buffer, start: 0, end: 6 });
  if (header !== 'GIF87a' && header !== 'GIF89a') return null;
  const view = new DataView(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength,
  );
  return {
    width: view.getUint16(6, true),
    height: view.getUint16(8, true),
  };
}

/**
 * Reads JPEG dimensions from the first Start Of Frame (`SOF*`) marker.
 */
function readJpegDimensions(buffer: Uint8Array): ImageDimensions | null {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return null;
  }
  const view = new DataView(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength,
  );
  let offset = 2;
  let segments = 0;
  while (offset + 1 < buffer.length && segments < MAX_JPEG_SEGMENTS) {
    segments += 1;
    if (buffer[offset] !== 0xff) return null;
    while (offset < buffer.length && buffer[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= buffer.length) return null;
    const marker = buffer[offset];
    offset += 1;
    if (marker === 0xd9 || marker === 0xda) return null;
    if ((marker >= 0xd0 && marker <= 0xd8) || marker === 0x01) {
      continue;
    }
    if (offset + 2 > buffer.length) return null;
    const segmentLength = view.getUint16(offset, false);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) {
      return null;
    }
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof) {
      if (segmentLength < 7) return null;
      return {
        height: view.getUint16(offset + 3, false),
        width: view.getUint16(offset + 5, false),
      };
    }
    offset += segmentLength;
  }
  return null;
}

/**
 * Reads WebP dimensions from `VP8 `, `VP8L`, or `VP8X` chunks.
 */
function readWebpDimensions(buffer: Uint8Array): ImageDimensions | null {
  if (
    buffer.length < 30 ||
    readAscii({ bytes: buffer, start: 0, end: 4 }) !== 'RIFF' ||
    readAscii({ bytes: buffer, start: 8, end: 12 }) !== 'WEBP'
  ) {
    return null;
  }
  const view = new DataView(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength,
  );
  const chunkType = readAscii({ bytes: buffer, start: 12, end: 16 });
  if (chunkType === 'VP8X') {
    const width = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
    const height = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
    return { width, height };
  }
  if (chunkType === 'VP8L') {
    if (buffer[20] !== 0x2f) return null;
    const bits = view.getUint32(21, true);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
  if (chunkType === 'VP8 ') {
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) {
      return null;
    }
    return {
      width: view.getUint16(26, true) & 0x3fff,
      height: view.getUint16(28, true) & 0x3fff,
    };
  }
  return null;
}

/**
 * Walks ISO BMFF container boxes inside an AVIF file to locate the `ispe`
 * (image spatial extents) box with bounded depth and box count.
 */
function findAvifIspeDimensions(options: {
  readonly buffer: Uint8Array;
  readonly start: number;
  readonly end: number;
  readonly depth: number;
  readonly state: { boxes: number };
}): ImageDimensions | null {
  const { buffer, start, end, depth, state } = options;
  if (depth > MAX_ISOBMFF_DEPTH) return null;

  const view = new DataView(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength,
  );
  let offset = start;
  while (offset + 8 <= end && state.boxes < MAX_ISOBMFF_BOXES) {
    state.boxes += 1;
    let size = view.getUint32(offset, false);
    const type = readAscii({
      bytes: buffer,
      start: offset + 4,
      end: offset + 8,
    });
    let headerSize = 8;

    if (size === 1) {
      if (offset + 16 > end) return null;
      const hi = view.getUint32(offset + 8, false);
      const lo = view.getUint32(offset + 12, false);
      if (hi > 0) return null;
      size = lo;
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }

    if (size < headerSize || offset + size > end) return null;
    const payloadStart = offset + headerSize;
    const boxEnd = offset + size;

    if (type === 'ispe') {
      if (boxEnd - payloadStart < 12) return null;
      return {
        width: view.getUint32(payloadStart + 4, false),
        height: view.getUint32(payloadStart + 8, false),
      };
    }

    if (type === 'meta') {
      if (boxEnd - payloadStart >= 4) {
        const nested = findAvifIspeDimensions({
          buffer,
          start: payloadStart + 4,
          end: boxEnd,
          depth: depth + 1,
          state,
        });
        if (nested != null) return nested;
      }
    } else if (type === 'iprp' || type === 'ipco') {
      const nested = findAvifIspeDimensions({
        buffer,
        start: payloadStart,
        end: boxEnd,
        depth: depth + 1,
        state,
      });
      if (nested != null) return nested;
    }

    offset = boxEnd;
  }

  return null;
}

/**
 * Reads AVIF dimensions from its ISO BMFF `ispe` box.
 */
function readAvifDimensions(buffer: Uint8Array): ImageDimensions | null {
  if (
    buffer.length < 12 ||
    readAscii({ bytes: buffer, start: 4, end: 8 }) !== 'ftyp'
  ) {
    return null;
  }
  return findAvifIspeDimensions({
    buffer,
    start: 0,
    end: buffer.length,
    depth: 0,
    state: { boxes: 0 },
  });
}

/**
 * Parses image dimensions from the file header for PNG, JPEG, GIF, WebP, and
 * AVIF before invoking any host-side image decoder.
 */
function readImageDimensions(options: {
  readonly buffer: Uint8Array;
  readonly mimeType: string;
}): ImageDimensions | null {
  switch (baseMimeType(options.mimeType)) {
    case 'image/png':
      return readPngDimensions(options.buffer);
    case 'image/jpeg':
    case 'image/jpg':
      return readJpegDimensions(options.buffer);
    case 'image/gif':
      return readGifDimensions(options.buffer);
    case 'image/webp':
      return readWebpDimensions(options.buffer);
    case 'image/avif':
      return readAvifDimensions(options.buffer);
    default:
      return null;
  }
}

/**
 * Extracts the lowercased MIME type without parameters.
 */
function baseMimeType(mimeType: string): string {
  return mimeType.split(';')[0]?.trim().toLowerCase() ?? mimeType.toLowerCase();
}

/**
 * Maps a MIME type to one of the inline image formats supported directly, or
 * returns `null` when conversion to PNG is needed.
 */
function normalizeSupportedImageMimeType(mimeType: string): string | null {
  switch (baseMimeType(mimeType)) {
    case 'image/png':
      return 'image/png';
    case 'image/jpeg':
    case 'image/jpg':
      return 'image/jpeg';
    case 'image/gif':
      return 'image/gif';
    case 'image/webp':
      return 'image/webp';
    default:
      return null;
  }
}

/**
 * Converts and optionally resizes an image buffer in memory, matching Pi's
 * read tool image handling without touching the host filesystem.
 */
async function processImageBuffer(options: {
  /**
   * Raw image bytes read from the sandbox.
   */
  buffer: Uint8Array;

  /**
   * Detected MIME type of the image.
   */
  mimeType: string;

  /**
   * Whether to resize the image to Pi's inline image limits.
   */
  autoResizeImages: boolean;
}): Promise<
  | {
      ok: true;
      data: string;
      mimeType: string;
      hints: string[];
    }
  | {
      ok: false;
      message: string;
    }
> {
  const { buffer, mimeType, autoResizeImages } = options;
  const dimensions = readImageDimensions({ buffer, mimeType });
  if (dimensions == null) {
    return {
      ok: false,
      message:
        '[Image omitted: could not determine safe image dimensions before decoding.]',
    };
  }
  if (
    dimensions.width <= 0 ||
    dimensions.height <= 0 ||
    dimensions.width > MAX_IMAGE_DIMENSION ||
    dimensions.height > MAX_IMAGE_DIMENSION ||
    dimensions.width * dimensions.height > MAX_IMAGE_PIXELS
  ) {
    return {
      ok: false,
      message: `[Image omitted: image dimensions ${dimensions.width}x${dimensions.height} exceed the host decoding limit.]`,
    };
  }

  const normalizedMimeType = normalizeSupportedImageMimeType(mimeType);
  const inputBytes = new Uint8Array(
    buffer.buffer,
    buffer.byteOffset,
    buffer.byteLength,
  );
  let bytes: Uint8Array;
  let resolvedMimeType: string;
  let convertedFrom: string | undefined;

  if (normalizedMimeType != null) {
    bytes = inputBytes;
    resolvedMimeType = normalizedMimeType;
  } else {
    const converted = await convertToPng(
      convertUint8ArrayToBase64(inputBytes),
      mimeType,
    );
    if (converted == null) {
      return {
        ok: false,
        message:
          '[Image omitted: could not be converted to a supported inline image format.]',
      };
    }
    bytes = convertBase64ToUint8Array(converted.data);
    resolvedMimeType = converted.mimeType;
    convertedFrom = baseMimeType(mimeType);
  }

  if (autoResizeImages) {
    const resized = await resizeImage(bytes, resolvedMimeType);
    if (resized == null) {
      return {
        ok: false,
        message:
          '[Image omitted: could not be resized below the inline image size limit.]',
      };
    }
    const hints: string[] = [];
    if (convertedFrom && convertedFrom !== resized.mimeType) {
      hints.push(
        `[Image converted from ${convertedFrom} to ${resized.mimeType}.]`,
      );
    }
    const dimensionNote = formatDimensionNote(resized);
    if (dimensionNote) hints.push(dimensionNote);
    return {
      ok: true,
      data: resized.data,
      mimeType: resized.mimeType,
      hints,
    };
  }

  const hints: string[] = [];
  if (convertedFrom && convertedFrom !== resolvedMimeType) {
    hints.push(
      `[Image converted from ${convertedFrom} to ${resolvedMimeType}.]`,
    );
  }
  return {
    ok: true,
    data: convertUint8ArrayToBase64(bytes),
    mimeType: resolvedMimeType,
    hints,
  };
}

/**
 * Selects lines from an in-memory UTF-8 buffer and applies Pi's head truncation.
 */
function selectLinesFromBuffer(options: {
  /**
   * File content as a UTF-8 byte array.
   */
  buffer: Uint8Array;

  /**
   * Zero-based line index to start reading from.
   */
  startLine: number;

  /**
   * Optional maximum number of lines to read.
   */
  limit?: number;
}) {
  const { buffer, startLine, limit } = options;
  const allLines = textDecoder.decode(buffer).split('\n');
  const endLine =
    limit === undefined
      ? undefined
      : Math.min(startLine + limit, allLines.length);
  const truncation = truncateHead(
    allLines.slice(startLine, endLine).join('\n'),
  );
  const firstLineBytes = truncation.firstLineExceedsLimit
    ? utf8ByteLength(allLines[startLine] ?? '')
    : 0;
  return { totalFileLines: allLines.length, truncation, firstLineBytes };
}

/**
 * Extracts the structured output matching Pi's read tool `outputSchema`: the
 * text for text files (and omitted images), or the image block plus its note
 * for images.
 */
function toReadOutput(
  content: Array<TextContent | ImageContent>,
): string | { type: 'image'; data: string; mimeType: string; note: string } {
  const text = content.find(block => block.type === 'text')?.text ?? '';
  const image = content.find(block => block.type === 'image');
  return image
    ? {
        type: 'image',
        data: image.data,
        mimeType: image.mimeType,
        note: text,
      }
    : text;
}

/**
 * Executes a sandbox file read using only the provided `ReadOperations` and
 * pure POSIX path resolution, never probing the host filesystem.
 */
async function executeRead(options: {
  /**
   * Sandbox file operations used to inspect and read files.
   */
  operations: ReadOperations;

  /**
   * Working directory that relative paths resolve against.
   */
  workDir: string;

  /**
   * Tool input given by the model.
   */
  input: ReadToolInput;

  /**
   * Whether to auto-resize images.
   */
  autoResizeImages: boolean;

  /**
   * Aborts the read.
   */
  abortSignal?: AbortSignal;
}): Promise<AgentToolResult<ReadToolDetails | undefined>> {
  const { operations, workDir, input, autoResizeImages, abortSignal } = options;

  return new Promise((resolve, reject) => {
    if (abortSignal?.aborted) {
      reject(new Error('Operation aborted'));
      return;
    }

    let aborted = false;
    const onAbort = () => {
      aborted = true;
      reject(new Error('Operation aborted'));
    };
    abortSignal?.addEventListener('abort', onAbort, { once: true });

    (async () => {
      try {
        const absolutePath = path.posix.resolve(workDir, input.path);
        await operations.access(absolutePath);
        if (aborted) return;

        const mimeType = operations.detectImageMimeType
          ? await operations.detectImageMimeType(absolutePath)
          : undefined;
        if (aborted) return;

        let content: Array<TextContent | ImageContent>;
        let details: ReadToolDetails | undefined;

        if (mimeType) {
          const buffer = await operations.readFile(absolutePath);
          if (aborted) return;

          const processed = await processImageBuffer({
            buffer,
            mimeType,
            autoResizeImages,
          });
          if (aborted) return;

          if (!processed.ok) {
            const textNote = `Read image file [${mimeType}]\n${processed.message}`;
            content = [{ type: 'text', text: textNote }];
          } else {
            let textNote = `Read image file [${processed.mimeType}]`;
            if (processed.hints.length > 0) {
              textNote += `\n${processed.hints.join('\n')}`;
            }
            content = [
              { type: 'text', text: textNote },
              {
                type: 'image',
                data: processed.data,
                mimeType: processed.mimeType,
              },
            ];
          }
        } else {
          const buffer = await operations.readFile(absolutePath);
          if (aborted) return;

          const startLine = input.offset ? Math.max(0, input.offset - 1) : 0;
          const startLineDisplay = startLine + 1;
          const { totalFileLines, truncation, firstLineBytes } =
            selectLinesFromBuffer({
              buffer,
              startLine,
              limit: input.limit,
            });

          if (startLine >= totalFileLines) {
            throw new Error(
              `Offset ${input.offset} is beyond end of file (${totalFileLines} lines total)`,
            );
          }

          const userLimitedLines =
            input.limit === undefined
              ? undefined
              : Math.min(startLine + input.limit, totalFileLines) - startLine;

          let outputText: string;
          if (truncation.firstLineExceedsLimit) {
            const firstLineSize = formatSize(firstLineBytes);
            outputText = `[Line ${startLineDisplay} is ${firstLineSize}, exceeds ${formatSize(DEFAULT_MAX_BYTES)} limit. Use bash: sed -n '${startLineDisplay}p' ${input.path} | head -c ${DEFAULT_MAX_BYTES}]`;
            details = { truncation };
          } else if (truncation.truncated) {
            const endLineDisplay =
              startLineDisplay + truncation.outputLines - 1;
            const nextOffset = endLineDisplay + 1;
            outputText = truncation.content;
            if (truncation.truncatedBy === 'lines') {
              outputText += `\n\n[Showing lines ${startLineDisplay}-${endLineDisplay} of ${totalFileLines}. Use offset=${nextOffset} to continue.]`;
            } else {
              outputText += `\n\n[Showing lines ${startLineDisplay}-${endLineDisplay} of ${totalFileLines} (${formatSize(DEFAULT_MAX_BYTES)} limit). Use offset=${nextOffset} to continue.]`;
            }
            details = { truncation };
          } else if (
            userLimitedLines !== undefined &&
            startLine + userLimitedLines < totalFileLines
          ) {
            const remaining = totalFileLines - (startLine + userLimitedLines);
            const nextOffset = startLine + userLimitedLines + 1;
            outputText = `${truncation.content}\n\n[${remaining} more lines in file. Use offset=${nextOffset} to continue.]`;
          } else {
            outputText = truncation.content;
          }

          content = [{ type: 'text', text: outputText }];
        }

        if (aborted) return;
        abortSignal?.removeEventListener('abort', onAbort);
        resolve({
          content,
          details,
          structuredContent: toReadOutput(content),
        });
      } catch (error) {
        abortSignal?.removeEventListener('abort', onAbort);
        if (!aborted) reject(error);
      }
    })();
  });
}

/**
 * Creates Pi's read tool, reading files from a sandbox without probing the
 * host filesystem.
 *
 * Pi's built-in `createReadTool()` resolves input paths through
 * `resolveReadPathAsync()`, which calls `node:fs/promises` `access()` directly
 * on the host filesystem to probe macOS screenshot, NFD, and curly-quote
 * filename variants. That leaks host path existence and can rewrite a sandbox
 * path to a different variant than the one approved by tool policy.
 *
 * This wrapper preserves Pi's read tool definition, parameter schema, image
 * handling, offset/limit slicing, and head truncation while resolving paths
 * purely as POSIX paths against `workDir` and performing all I/O through
 * `operations`.
 */
export function createPiReadTool(options: {
  /**
   * Sandbox file operations used to inspect and read files.
   */
  operations: ReadOperations;

  /**
   * Working directory that relative paths resolve against.
   */
  workDir: string;

  /**
   * Whether to auto-resize images. Defaults to `true`.
   */
  autoResizeImages?: boolean;
}): ReturnType<typeof createReadTool> {
  const { operations, workDir, autoResizeImages = true } = options;
  return {
    ...createReadTool(workDir, { operations, autoResizeImages }),
    execute: (_toolCallId, input, abortSignal) =>
      executeRead({
        operations,
        workDir,
        input,
        autoResizeImages,
        abortSignal,
      }),
  };
}
