import type { SerializableValue } from '@ai-sdk/provider';
import type { HarnessAgentLogEvent } from './create-log';

/**
 * Exhaustive fixed event types from HarnessAgentLogEvent. Adding or removing a
 * fixed type requires updating this table; namespace variants are checked in
 * isValidHarnessAgentLogEvent instead.
 */
const eventTypes = {
  submission: true,
  'effect-start': true,
  'effect-progress': true,
  'effect-end': true,
  'finish-step': true,
  'turn-start': true,
  'finish-turn': true,
  'drive-start': true,
  'pause-request': true,
  'continue-request': true,
  'telemetry-context': true,
  'crash-request': true,
  'drive-crash': true,
  'drive-error': true,
  'tool-execution-start': true,
  'tool-approval-request': true,
  'tool-approval-response': true,
  'client-tool-request': true,
  'client-tool-result': true,
  'store:set': true,
  'store:delete': true,
} satisfies Record<
  Exclude<HarnessAgentLogEvent['type'], `harness:${string}`>,
  true
>;

/**
 * Checks the common stored event fields and supported event type, not the
 * variant-specific data payload. This is deliberately not a type predicate.
 * Keep these checks aligned with HarnessAgentLogEvent in types.ts: fixed types
 * are enforced by the table, but common-field and namespace changes also
 * require updating this function and its tests.
 */
export function isValidHarnessAgentLogEvent(value: SerializableValue): boolean {
  return (
    value != null &&
    typeof value === 'object' &&
    Object.hasOwn(value, 'type') &&
    typeof value.type === 'string' &&
    Object.hasOwn(value, 'data') &&
    Object.hasOwn(value, 'id') &&
    typeof value.id === 'string' &&
    (Object.hasOwn(eventTypes, value.type) || value.type.startsWith('harness:'))
  );
}
