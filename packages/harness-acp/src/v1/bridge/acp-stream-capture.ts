import type {
  AnyMessage,
  SessionUpdate,
  Stream as ACPStream,
} from '@agentclientprotocol/sdk';
import { isRecord } from '@ai-sdk/harness/bridge';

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

type CapturedSessionUpdate = {
  readonly sessionId: string | undefined;
  readonly rawUpdate: unknown;
  readonly forwarded: boolean;
};

export type ACPFilteredSessionUpdateHandler = (options: {
  readonly sessionId: string | undefined;
  readonly rawUpdate: unknown;
}) => boolean;

export type ACPStreamCapture = {
  takeForUpdate(options: { update: SessionUpdate }): {
    readonly precedingRawValues: ReadonlyArray<unknown>;
    readonly rawUpdate: unknown;
  };
  drainLeadingFilteredRawValues(): ReadonlyArray<unknown>;
  drainRawValues(): ReadonlyArray<unknown>;
};

export function captureACPStream({
  stream,
  onFilteredSessionUpdate,
}: {
  stream: ACPStream;
  onFilteredSessionUpdate?: ACPFilteredSessionUpdateHandler;
}): {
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

        const sessionUpdate = getStringProperty({
          value: rawUpdate.value,
          property: 'sessionUpdate',
        });
        const forwarded =
          !rawUpdate.canFilterUnknown ||
          sessionUpdate == null ||
          KNOWN_SESSION_UPDATES.has(sessionUpdate);
        if (
          !forwarded &&
          updates.length === 0 &&
          onFilteredSessionUpdate != null &&
          onFilteredSessionUpdate({
            sessionId: rawUpdate.sessionId,
            rawUpdate: rawUpdate.value,
          })
        ) {
          return;
        }
        updates.push({
          sessionId: rawUpdate.sessionId,
          rawUpdate: rawUpdate.value,
          forwarded,
        });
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
      drainLeadingFilteredRawValues: () => {
        const firstForwardedIndex = updates.findIndex(
          candidate => candidate.forwarded,
        );
        if (firstForwardedIndex === 0) {
          return [];
        }
        const count =
          firstForwardedIndex === -1 ? updates.length : firstForwardedIndex;
        return updates.splice(0, count).map(candidate => candidate.rawUpdate);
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
      readonly sessionId: string | undefined;
      readonly value: unknown;
      readonly canFilterUnknown: boolean;
    } {
  const record = message as unknown as Record<string, unknown>;
  if (record.method !== 'session/update' || !isRecord(record.params)) {
    return { isSessionUpdate: false };
  }
  const params = record.params;
  const sessionId =
    typeof params.sessionId === 'string' ? params.sessionId : undefined;
  return {
    isSessionUpdate: true,
    sessionId,
    value: params.update,
    canFilterUnknown: sessionId != null && isRecord(params.update),
  };
}

function sessionUpdatesMatch({
  rawUpdate,
  update,
}: {
  rawUpdate: unknown;
  update: SessionUpdate;
}): boolean {
  if (!isRecord(rawUpdate)) return false;
  if (rawUpdate.sessionUpdate !== update.sessionUpdate) return false;
  if (
    update.sessionUpdate === 'tool_call' ||
    update.sessionUpdate === 'tool_call_update'
  ) {
    return rawUpdate.toolCallId === update.toolCallId;
  }
  if (
    update.sessionUpdate === 'user_message_chunk' ||
    update.sessionUpdate === 'agent_message_chunk' ||
    update.sessionUpdate === 'agent_thought_chunk'
  ) {
    return rawUpdate.messageId === update.messageId;
  }
  return true;
}

function getStringProperty({
  value,
  property,
}: {
  value: unknown;
  property: string;
}): string | undefined {
  if (!isRecord(value)) return undefined;
  const propertyValue = value[property];
  return typeof propertyValue === 'string' ? propertyValue : undefined;
}
