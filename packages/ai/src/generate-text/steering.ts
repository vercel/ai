import {
  createIdGenerator,
  type ModelMessage,
  type UserModelMessage,
} from '@ai-sdk/provider-utils';
import { InvalidArgumentError } from '../error/invalid-argument-error';

const generateSteeringId = createIdGenerator({ prefix: 'steer', size: 24 });

const steeringRunStarter = Symbol.for('vercel.ai.steering.start');

/**
 * Why a steering message was not delivered:
 *
 * - `finished`: the run ended before the message could be delivered.
 * - `removed-by-prepare-step`: `prepareStep` returned messages without it.
 * - `removed`: the message was removed with `remove()`.
 * - `stop-condition`: a stop condition ended the run.
 * - `waiting-for-tool-results`: the run ended to wait for tool results,
 *   e.g. a tool approval or a tool without an `execute` function.
 * - `aborted`: the run was aborted.
 * - `error`: the run failed.
 */
export type SteeringNotDeliveredReason =
  | 'finished'
  | 'removed-by-prepare-step'
  | 'removed'
  | 'stop-condition'
  | 'waiting-for-tool-results'
  | 'aborted'
  | 'error';

/**
 * The outcome of a steering message.
 */
export type SteeringOutcome =
  | {
      readonly type: 'delivered';

      /** The id of the steering message. */
      readonly id: string;

      /** The user message that was added to the run. */
      readonly message: UserModelMessage;

      /** The number of the step whose model call received the message. */
      readonly stepNumber: number;
    }
  | {
      readonly type: 'not-delivered';

      /** The id of the steering message. */
      readonly id: string;

      /** The user message that was not added to the run. */
      readonly message: UserModelMessage;

      /** Why the message was not delivered. */
      readonly reason: SteeringNotDeliveredReason;
    };

/**
 * Sends user messages to a running generation. Pass it to `generateText`,
 * `streamText`, or an agent call with the `experimental_steering` option.
 */
export interface Steering {
  /**
   * Adds a user message to the run at the next step boundary, after the
   * current step and its tool calls are done. If the run would end because the
   * model finished its answer, it continues for another step unless a stop
   * condition is met.
   *
   * Messages that are sent before the run starts are delivered in the first
   * step. A steering object can only be used for one generation.
   *
   * @param message - The user message, or its text.
   * @param options.id - The id of the message. Sending a message again with
   * the same id returns the outcome of the first message.
   * @param options.interrupt - Cancels the current model call when it has not
   * produced any output yet, and makes it again in the same step with the
   * message. Otherwise the message is added at the next step boundary. Running
   * tools are never interrupted. A cancelled model call can still be billed by
   * the provider, and it is not included in the usage. The step is not counted
   * again, so stop conditions do not limit how often a step is redone.
   *
   * @returns The outcome of the message. It never rejects.
   */
  steer(
    message: string | UserModelMessage,
    options?: { id?: string; interrupt?: boolean },
  ): Promise<SteeringOutcome>;

  /**
   * Adds a user message to the run once the model has finished its current
   * task, i.e. when it gives a final answer without tool calls. The run then
   * continues with the message unless a stop condition is met. Queued
   * messages are delivered one per task, in order, after any waiting steering
   * messages.
   *
   * @param message - The user message, or its text.
   * @param options.id - The id of the message. Sending a message again with
   * the same id returns the outcome of the first message.
   *
   * @returns The outcome of the message. It never rejects.
   */
  queue(
    message: string | UserModelMessage,
    options?: { id?: string },
  ): Promise<SteeringOutcome>;

  /**
   * Interrupts for a steered message that is still waiting for the next step,
   * like sending it with `interrupt: true`. Use it to add a message that was
   * already steered without waiting for the next step boundary.
   *
   * @param id - The id of the message.
   *
   * @returns Whether the message is waiting for the next step.
   */
  interrupt(id: string): boolean;

  /**
   * Removes a steered or queued message that is still waiting to be added to
   * the run. Its outcome is `not-delivered` with the reason `removed`.
   *
   * A message that was not sent yet is not delivered when it is sent, e.g.
   * when a request to remove it arrives before the request that sends it.
   *
   * @param id - The id of the message.
   *
   * @returns Whether the message was removed. Messages that were already added
   * to a step, or whose outcome is known, can't be removed.
   */
  remove(id: string): boolean;
}

/**
 * The run side of a steering object.
 */
export type SteeringRun = {
  hasPendingMessages(): boolean;
  /** Wake a held tool wait as soon as a user message arrives. */
  watchMessage(onMessage: () => void): () => void;

  /**
   * Moves the oldest queued message to the waiting messages for the next
   * step. Returns `false` when no message is queued.
   */
  promoteQueuedMessage(): boolean;

  /**
   * Takes the waiting messages for the next step. They are resolved by
   * `resolveTakenMessages` once the prompt of the step is known.
   */
  takeMessages(): Array<UserModelMessage>;

  /**
   * Resolves the taken messages as delivered when they are part of the
   * messages that are sent to the model, and returns the delivered messages
   * with their ids.
   */
  resolveTakenMessages(options: {
    stepNumber: number;
    sentMessages: ReadonlyArray<ModelMessage>;
  }): Array<{ id: string; message: UserModelMessage }>;

  /**
   * Watches for interrupting messages while a model call has not produced any
   * output yet. Calls `onInterrupt` at most once, right away when an
   * interrupting message is already waiting. Returns a function that stops
   * watching.
   */
  watchInterrupt(onInterrupt: () => void): () => void;

  end(reason: SteeringNotDeliveredReason): void;
};

type PendingSteer = {
  id: string;
  message: UserModelMessage;
  resolve: (outcome: SteeringOutcome) => void;
};

class DefaultSteering implements Steering {
  private state: 'idle' | 'running' | 'ended' = 'idle';
  private endReason: SteeringNotDeliveredReason = 'finished';
  private pending: Array<PendingSteer> = [];
  private queued: Array<PendingSteer> = [];
  private taken: Array<PendingSteer> = [];
  private outcomes = new Map<string, Promise<SteeringOutcome>>();
  // ids that were removed before their message was sent:
  private removedIds = new Set<string>();
  // An interrupt that arrived while no model call was watching, e.g. during
  // prepareStep or tool execution. It is dropped when the messages are taken
  // at a step boundary, because they are then delivered without cancelling a
  // model call.
  private interruptRequested = false;
  private onMessage?: () => void;
  private onInterrupt: (() => void) | undefined;

  steer(
    message: string | UserModelMessage,
    options?: { id?: string; interrupt?: boolean },
  ): Promise<SteeringOutcome> {
    const isNew =
      options?.id == null ||
      (!this.outcomes.has(options.id) && !this.removedIds.has(options.id));
    const outcome = this.add({
      message,
      id: options?.id,
      target: this.pending,
    });

    if (isNew) this.onMessage?.();
    if (options?.interrupt === true && isNew) {
      this.requestInterrupt();
    }

    return outcome;
  }

  private requestInterrupt() {
    const onInterrupt = this.onInterrupt;

    if (onInterrupt == null) {
      this.interruptRequested = true;
      return;
    }

    this.onInterrupt = undefined;
    onInterrupt();
  }

  queue(
    message: string | UserModelMessage,
    options?: { id?: string },
  ): Promise<SteeringOutcome> {
    return this.add({ message, id: options?.id, target: this.queued });
  }

  interrupt(id: string): boolean {
    if (!this.pending.some(waiting => waiting.id === id)) {
      return false;
    }

    this.requestInterrupt();
    return true;
  }

  remove(id: string): boolean {
    if (this.state === 'ended') {
      return false;
    }

    for (const target of [this.pending, this.queued]) {
      const index = target.findIndex(waiting => waiting.id === id);

      if (index !== -1) {
        const [removed] = target.splice(index, 1);

        // an interrupt that waits for a model call has nothing to add anymore:
        if (this.pending.length === 0) {
          this.interruptRequested = false;
        }

        removed.resolve({
          type: 'not-delivered',
          id,
          message: removed.message,
          reason: 'removed',
        });
        return true;
      }
    }

    if (this.outcomes.has(id)) {
      return false;
    }

    this.removedIds.add(id);
    return true;
  }

  private add({
    message,
    id = generateSteeringId(),
    target,
  }: {
    message: string | UserModelMessage;
    id?: string;
    target: Array<PendingSteer>;
  }): Promise<SteeringOutcome> {
    const existingOutcome = this.outcomes.get(id);
    if (existingOutcome != null) {
      return existingOutcome;
    }

    const userMessage: UserModelMessage =
      typeof message === 'string'
        ? { role: 'user', content: message }
        : message;

    const outcome =
      this.state === 'ended'
        ? Promise.resolve<SteeringOutcome>({
            type: 'not-delivered',
            id,
            message: userMessage,
            reason: this.endReason,
          })
        : this.removedIds.delete(id)
          ? Promise.resolve<SteeringOutcome>({
              type: 'not-delivered',
              id,
              message: userMessage,
              reason: 'removed',
            })
          : new Promise<SteeringOutcome>(resolve => {
              target.push({ id, message: userMessage, resolve });
            });

    this.outcomes.set(id, outcome);

    return outcome;
  }

  [steeringRunStarter](): SteeringRun {
    if (this.state !== 'idle') {
      throw new InvalidArgumentError({
        parameter: 'experimental_steering',
        value: this,
        message:
          'The steering object was already used by a generation. Create a new one with experimental_createSteering() for each call.',
      });
    }

    this.state = 'running';

    return {
      hasPendingMessages: () =>
        this.state === 'running' && this.pending.length > 0,

      promoteQueuedMessage: () => {
        const next = this.state === 'running' ? this.queued.shift() : undefined;
        if (next == null) {
          return false;
        }

        this.pending.push(next);
        return true;
      },

      takeMessages: () => {
        if (this.state !== 'running') {
          return [];
        }

        this.taken = [...this.taken, ...this.pending];
        this.pending = [];
        this.interruptRequested = false;

        return this.taken.map(({ message }) => message);
      },

      watchMessage: onMessage => {
        this.onMessage = onMessage;
        return () => {
          this.onMessage = undefined;
        };
      },

      watchInterrupt: onInterrupt => {
        if (this.state !== 'running') {
          return () => {};
        }

        if (this.interruptRequested) {
          this.interruptRequested = false;
          onInterrupt();
          return () => {};
        }

        this.onInterrupt = onInterrupt;

        return () => {
          if (this.onInterrupt === onInterrupt) {
            this.onInterrupt = undefined;
          }
        };
      },

      resolveTakenMessages: ({ stepNumber, sentMessages }) => {
        const taken = this.taken;
        this.taken = [];

        const delivered: Array<{ id: string; message: UserModelMessage }> = [];

        for (const { id, message, resolve } of taken) {
          if (isSent({ message, sentMessages })) {
            delivered.push({ id, message });
            resolve({ type: 'delivered', id, message, stepNumber });
          } else {
            resolve({
              type: 'not-delivered',
              id,
              message,
              reason: 'removed-by-prepare-step',
            });
          }
        }

        return delivered;
      },

      end: reason => {
        if (this.state !== 'running') {
          return;
        }

        const notDelivered = [...this.taken, ...this.pending, ...this.queued];
        this.taken = [];
        this.pending = [];
        this.queued = [];
        this.state = 'ended';
        this.endReason = reason;
        this.removedIds.clear();
        this.interruptRequested = false;
        this.onInterrupt = undefined;

        for (const { id, message, resolve } of notDelivered) {
          resolve({ type: 'not-delivered', id, message, reason });
        }
      },
    };
  }
}

// prepareStep can map messages to new objects, e.g. to add provider options or
// to turn text into a text part, so a message also counts as sent when a user
// message has the same content parts, ignoring the provider options of parts:
function isSent({
  message,
  sentMessages,
}: {
  message: UserModelMessage;
  sentMessages: ReadonlyArray<ModelMessage>;
}): boolean {
  const content = normalizeContent(message.content);

  return sentMessages.some(
    sentMessage =>
      sentMessage === message ||
      (sentMessage.role === 'user' &&
        normalizeContent(sentMessage.content) === content),
  );
}

function normalizeContent(content: UserModelMessage['content']): string {
  const parts =
    typeof content === 'string'
      ? [{ type: 'text' as const, text: content }]
      : content;

  return JSON.stringify(
    parts.map(({ providerOptions: _providerOptions, ...part }) => part),
  );
}

/**
 * Creates a steering object that sends user messages to a running generation.
 *
 * @example
 * ```ts
 * const steering = experimental_createSteering();
 *
 * const result = streamText({
 *   model,
 *   tools,
 *   stopWhen: isStepCount(20),
 *   experimental_steering: steering,
 * });
 *
 * const outcome = await steering.steer('Use Paris, Texas instead.');
 * ```
 */
export function createSteering(): Steering {
  return new DefaultSteering();
}

/**
 * Starts a run for a steering object that was passed to a generation.
 */
export function startSteeringRun(
  steering: Steering | undefined,
): SteeringRun | undefined {
  if (steering == null) {
    return undefined;
  }

  const start = (steering as Partial<DefaultSteering>)[steeringRunStarter];

  if (typeof start !== 'function') {
    throw new InvalidArgumentError({
      parameter: 'experimental_steering',
      value: steering,
      message:
        'The steering object must be created with experimental_createSteering().',
    });
  }

  return start.call(steering);
}
