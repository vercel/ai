import type {
  AnyMessage,
  SessionUpdate,
  Stream as ACPStream,
} from '@agentclientprotocol/sdk';
import { z } from 'zod/v4';

const KNOWN_SESSION_UPDATES = new Set([
  'user_message_chunk',
  'agent_message_chunk',
  'agent_thought_chunk',
  'tool_call',
  'tool_call_update',
  'plan',
  'plan_update',
  'plan_removed',
  'available_commands_update',
  'current_mode_update',
  'config_option_update',
  'session_info_update',
  'usage_update',
]);

const sessionUpdateNotificationSchema = z.object({
  method: z.literal('session/update'),
  params: z.object({
    sessionId: z.unknown(),
    update: z.unknown(),
  }),
});

const rawSessionUpdateSchema = z.object({
  sessionUpdate: z.string(),
  toolCallId: z.unknown().optional(),
  messageId: z.unknown().optional(),
});

type CapturedSessionUpdate = {
  readonly rawUpdate: unknown;
  readonly forwarded: boolean;
};

export type ACPStreamCapture = {
  takeForUpdate(options: { update: SessionUpdate }): {
    readonly precedingRawValues: ReadonlyArray<unknown>;
    readonly rawUpdate: unknown;
  };
  drainRawValues(): ReadonlyArray<unknown>;
};

export function captureACPStream({ stream }: { stream: ACPStream }): {
  stream: ACPStream;
  capture: ACPStreamCapture;
} {
  const updates: CapturedSessionUpdate[] = [];
  const readable = stream.readable.pipeThrough(
    new TransformStream<AnyMessage, AnyMessage>({
      transform(message, controller) {
        const rawUpdate = getRawSessionUpdate({ message });
        if (!rawUpdate.isSessionUpdate) {
          controller.enqueue(message);
          return;
        }

        const parsedUpdate = rawSessionUpdateSchema.safeParse(rawUpdate.value);
        const forwarded =
          !rawUpdate.canFilterUnknown ||
          !parsedUpdate.success ||
          KNOWN_SESSION_UPDATES.has(parsedUpdate.data.sessionUpdate);
        updates.push({ rawUpdate: rawUpdate.value, forwarded });
        if (forwarded) controller.enqueue(message);
      },
    }),
  );

  return {
    stream: { ...stream, readable },
    capture: {
      takeForUpdate: ({ update }) => {
        const index = updates.findIndex(
          candidate =>
            candidate.forwarded &&
            sessionUpdatesMatch({
              rawUpdate: candidate.rawUpdate,
              update,
            }),
        );
        if (index === -1) {
          return { precedingRawValues: [], rawUpdate: update };
        }
        const consumed = updates.splice(0, index + 1);
        return {
          precedingRawValues: consumed
            .slice(0, -1)
            .map(candidate => candidate.rawUpdate),
          rawUpdate: consumed.at(-1)!.rawUpdate,
        };
      },
      drainRawValues: () =>
        updates.splice(0).map(candidate => candidate.rawUpdate),
    },
  };
}

function getRawSessionUpdate({ message }: { message: AnyMessage }):
  | { readonly isSessionUpdate: false }
  | {
      readonly isSessionUpdate: true;
      readonly value: unknown;
      readonly canFilterUnknown: boolean;
    } {
  const parsed = sessionUpdateNotificationSchema.safeParse(message);
  if (!parsed.success) {
    return { isSessionUpdate: false };
  }
  const { params } = parsed.data;
  return {
    isSessionUpdate: true,
    value: params.update,
    canFilterUnknown: typeof params.sessionId === 'string',
  };
}

function sessionUpdatesMatch({
  rawUpdate,
  update,
}: {
  rawUpdate: unknown;
  update: SessionUpdate;
}): boolean {
  const parsed = rawSessionUpdateSchema.safeParse(rawUpdate);
  if (!parsed.success) return false;
  if (parsed.data.sessionUpdate !== update.sessionUpdate) return false;
  if (
    update.sessionUpdate === 'tool_call' ||
    update.sessionUpdate === 'tool_call_update'
  ) {
    return parsed.data.toolCallId === update.toolCallId;
  }
  if (
    update.sessionUpdate === 'user_message_chunk' ||
    update.sessionUpdate === 'agent_message_chunk' ||
    update.sessionUpdate === 'agent_thought_chunk'
  ) {
    return parsed.data.messageId === update.messageId;
  }
  return true;
}
