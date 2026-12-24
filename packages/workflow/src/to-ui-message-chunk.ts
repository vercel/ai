import {
  toUIMessageChunk as coreToUIMessageChunk,
  type ToUIMessageChunkOptions as CoreToUIMessageChunkOptions,
  type UIMessageChunk,
} from 'ai';
import type { ModelCallStreamPart } from './do-stream-step.js';

export type WorkflowToUIMessageChunkOptions = Pick<
  CoreToUIMessageChunkOptions,
  'sendReasoning' | 'sendSources' | 'onError' | 'redactToolErrors'
>;

export type CreateModelCallToUIChunkTransformOptions =
  WorkflowToUIMessageChunkOptions & {
    /**
     * Number of transformed UIMessageChunks to omit from the output.
     * Must be a non-negative safe integer.
     */
    uiStartIndex?: number;
  };

/**
 * Convert a single ModelCallStreamPart to a UIMessageChunk.
 * Returns undefined for parts that don't map to UI chunks.
 */
export function toUIMessageChunk(
  part: ModelCallStreamPart,
  options?: WorkflowToUIMessageChunkOptions,
): UIMessageChunk | undefined {
  switch (part.type) {
    case 'reset-step':
      return { type: 'reset-step' };

    case 'start-step':
      return { type: 'start-step' };

    case 'finish-step':
      return { type: 'finish-step' };

    case 'tool-output-denied':
      return {
        type: 'tool-output-denied',
        toolCallId: part.toolCallId,
      };

    case 'tool-approval-request':
      if ('toolCallId' in part) {
        return {
          type: 'tool-approval-request',
          approvalId: part.approvalId,
          toolCallId: part.toolCallId,
          ...(part.inputSchemaInput !== undefined
            ? { inputSchemaInput: part.inputSchemaInput }
            : {}),
          ...(part.signature != null ? { signature: part.signature } : {}),
        };
      }
      return coreToUIMessageChunk(part, options);

    // Workflow-only and non-UI parts. `finish` is emitted by
    // `createModelCallToUIChunkTransform`'s flush hook; the raw workflow
    // `finish` part is only an end-of-run marker (and may carry commitAttemptId).
    case 'commit-step':
    case 'finish':
    case 'model-call-start':
    case 'model-call-response-metadata':
    case 'model-call-end':
      return undefined;

    default:
      // Custom `data-*` parts are UI chunks that application code writes to
      // the same workflow stream with `getWritable()`, from tools or from
      // other steps. Core's `toUIMessageChunk` only knows model stream parts
      // and throws on them, so they are forwarded unchanged here, matching
      // `ToolLoopAgent` and `createUIMessageStream`.
      if (isDataUIMessageChunk(part)) {
        return part as unknown as UIMessageChunk;
      }
      return coreToUIMessageChunk(part, options);
  }
}

function isDataUIMessageChunk(part: { type?: unknown }): boolean {
  return typeof part.type === 'string' && part.type.startsWith('data-');
}

/**
 * Create a TransformStream that converts ModelCallStreamPart to UIMessageChunk.
 * Wraps toUIMessageChunk with start/start-step/finish-step lifecycle chunks.
 *
 * When resuming a stream, provide `uiStartIndex` and replay the source
 * ModelCallStreamPart stream from index 0. The transform will omit the UI
 * chunks that the client has already received. Raw model stream parts and UI
 * message chunks do not have a one-to-one relationship, so a UI chunk index
 * must not be used as the source stream's start index.
 *
 * A model step can run more than once, and two executions can write to the
 * stream at the same time. Each execution tags its parts with an `attemptId`
 * and announces itself with a `reset-step` part. The transform forwards the
 * parts of the latest announced execution and withholds those of the others.
 * When the workflow names another execution as the one it continued with
 * (`commitAttemptId`), the transform resets the step and forwards that
 * execution's parts instead. An execution's `error` part ends the reader's
 * chat, so it is withheld, with the parts after it, until the workflow names
 * that execution or the stream ends. Parts without an `attemptId` are always
 * forwarded.
 *
 * A step that writes parts on behalf of the workflow can also run more than
 * once. Those parts carry a `writeId`, and the transform forwards each of
 * them once.
 */
export function createModelCallToUIChunkTransform({
  uiStartIndex = 0,
  ...chunkOptions
}: CreateModelCallToUIChunkTransformOptions = {}): TransformStream<
  ModelCallStreamPart,
  UIMessageChunk
> {
  if (!Number.isSafeInteger(uiStartIndex) || uiStartIndex < 0) {
    throw new RangeError('uiStartIndex must be a non-negative safe integer');
  }

  let uiChunkIndex = 0;

  const enqueue = (
    controller: TransformStreamDefaultController<UIMessageChunk>,
    chunk: UIMessageChunk,
  ) => {
    if (uiChunkIndex++ >= uiStartIndex) {
      controller.enqueue(chunk);
    }
  };

  const forward = (
    controller: TransformStreamDefaultController<UIMessageChunk>,
    part: ModelCallStreamPart,
  ) => {
    const uiChunk = toUIMessageChunk(part, chunkOptions);
    if (uiChunk) {
      enqueue(controller, uiChunk);
    }
  };

  // Parts of the executions of the model call in progress, by attempt id, in
  // announcement order. Kept until the workflow names the execution it
  // continued with, because that can be one that was withheld.
  const attempts = new Map<string, Array<ModelCallStreamPart>>();
  // The execution whose parts are being forwarded.
  let forwardedAttemptId: string | undefined;
  // Where the forwarded execution's withheld parts start in its retained
  // parts: at its first `error` part. An error ends the reader's chat, and the
  // workflow may still continue with another execution, so an execution's
  // error and what follows it are forwarded once the workflow names that
  // execution, or when the stream ends.
  let withheldFrom: number | undefined;
  const forwardWithheld = (
    controller: TransformStreamDefaultController<UIMessageChunk>,
  ) => {
    if (withheldFrom == null || forwardedAttemptId == null) return;
    const parts = attempts.get(forwardedAttemptId) ?? [];
    for (const withheldPart of parts.slice(withheldFrom)) {
      forward(controller, withheldPart);
    }
    withheldFrom = undefined;
  };
  // False until the stream shows where an execution starts or ends. A reader
  // that joins in the middle of an execution adopts it.
  let hasSeenAttemptBoundary = false;
  // Ids of the parts already seen that the workflow asked a step to write.
  const seenWriteIds = new Set<string>();

  return new TransformStream<ModelCallStreamPart, UIMessageChunk>({
    start: controller => {
      enqueue(controller, { type: 'start' });
      enqueue(controller, { type: 'start-step' });
    },
    flush: controller => {
      forwardWithheld(controller);
      enqueue(controller, { type: 'finish-step' });
      enqueue(controller, { type: 'finish' });
    },
    transform: (part, controller) => {
      if (part.writeId != null) {
        // A step that writes parts for the workflow can run again.
        if (seenWriteIds.has(part.writeId)) return;
        seenWriteIds.add(part.writeId);
        if (seenWriteIds.size > MAX_RETAINED_WRITE_IDS) {
          seenWriteIds.delete(seenWriteIds.values().next().value as string);
        }
      }

      if (part.commitAttemptId != null) {
        hasSeenAttemptBoundary = true;
        // A commit for an execution that is not retained was applied before,
        // or names a model call this reader did not see. A step that writes a
        // commit can run again, so a repeated commit must not end the model
        // call that is in progress by then.
        const committed = attempts.get(part.commitAttemptId);
        if (committed != null) {
          if (part.commitAttemptId !== forwardedAttemptId) {
            // The reader was shown another execution. Replace it.
            enqueue(controller, { type: 'reset-step' });
            for (const committedPart of committed) {
              forward(controller, committedPart);
            }
          } else {
            forwardWithheld(controller);
          }
          attempts.clear();
          forwardedAttemptId = undefined;
          withheldFrom = undefined;
        }
      }

      if (part.type === 'commit-step') {
        return;
      }

      const attemptId = part.attemptId;

      if (part.type === 'reset-step') {
        hasSeenAttemptBoundary = true;
        // Another execution replaces the forwarded one.
        withheldFrom = undefined;
        if (attemptId == null) {
          // Written by a version that does not identify executions.
          attempts.clear();
          forwardedAttemptId = undefined;
        } else {
          attempts.set(attemptId, []);
          forwardedAttemptId = attemptId;
          // Without a commit, executions of earlier model calls stay here.
          // Keep the few that can still be named.
          while (attempts.size > MAX_RETAINED_ATTEMPTS) {
            attempts.delete(attempts.keys().next().value as string);
          }
        }
        forward(controller, part);
        return;
      }

      if (attemptId == null) {
        forward(controller, part);
        return;
      }

      if (!hasSeenAttemptBoundary) {
        hasSeenAttemptBoundary = true;
        attempts.set(attemptId, []);
        forwardedAttemptId = attemptId;
      }

      // Parts of an execution that was never announced here, or that belongs
      // to a model call the workflow has moved past, are dropped.
      const retained = attempts.get(attemptId);
      retained?.push(part);
      if (attemptId === forwardedAttemptId) {
        if (part.type === 'error' && retained != null) {
          withheldFrom ??= retained.length - 1;
        }
        if (withheldFrom == null) {
          forward(controller, part);
        }
      }
    },
  });
}

/**
 * How many executions of a model call the transform retains at once. More
 * than two executions of one model call are not expected.
 */
const MAX_RETAINED_ATTEMPTS = 3;

/**
 * How many ids of written parts the transform remembers. A repeated part
 * follows the original closely, since both come from executions of one step.
 */
const MAX_RETAINED_WRITE_IDS = 1024;
