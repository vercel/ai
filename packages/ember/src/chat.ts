import { trackedArray, trackedObject } from '@ember/reactive/collections';
import {
  AbstractChat,
  type ChatInit as BaseChatInit,
  type ChatState,
  type ChatStatus,
  type CreateUIMessage,
  type UIMessage,
} from 'ai';
import { linkToParent, splitArguments } from './link-to-parent';
import { patchMessage, toPlain, toReactiveMessage } from './reactive-message';

export type { CreateUIMessage, UIMessage };

export type ChatInit<UI_MESSAGE extends UIMessage = UIMessage> =
  BaseChatInit<UI_MESSAGE> & {
    /**
     * Throttle wait time in milliseconds for publishing message updates to the
     * page. Positive values enable throttling: the first update renders at
     * once, later ones are coalesced until the interval ends, and the final
     * message is always published before the status becomes `ready` or
     * `error`. Stream processing and callbacks still run for every chunk.
     *
     * Same as `throttle` in `@ai-sdk/vue`'s `useChat`.
     */
    throttle?: number;
  };

/**
 * A chat whose `messages`, `status`, and `error` are tracked,
 * so templates and getters that read them update on their own.
 *
 * While a response streams, a token changes only the text of the part it
 * belongs to: the list of messages, the message, and its other parts are not
 * rendered again.
 *
 * Pass a parent (usually the component) as the first argument
 * to stop the request when the parent is destroyed:
 *
 *   chat = new Chat(this, { transport });
 */
export class Chat<
  UI_MESSAGE extends UIMessage = UIMessage,
> extends AbstractChat<UI_MESSAGE> {
  readonly #state: EmberChatState<UI_MESSAGE>;

  constructor(init?: ChatInit<UI_MESSAGE>);
  constructor(parent: object, init: ChatInit<UI_MESSAGE>);
  constructor(
    parentOrInit?: object | ChatInit<UI_MESSAGE>,
    maybeInit?: ChatInit<UI_MESSAGE>,
  ) {
    const { parent, options } = splitArguments(
      arguments.length,
      parentOrInit,
      maybeInit,
    );
    const { throttle, ...init } = options ?? {};
    const state = new EmberChatState<UI_MESSAGE>(init.messages, throttle);

    super(Object.assign({}, init, { state }));
    this.#state = state;

    // `regenerate` is the one AbstractChat method that reads the public
    // `messages` (by an index into the internal list): publish pending
    // throttled updates first, so both lists agree
    const regenerate = this.regenerate;
    this.regenerate = options => {
      state.flush();
      return regenerate(options);
    };

    linkToParent(this, parent, () => {
      state.dispose();
      void this.dispose();
    });
  }

  /**
   * The messages, as tracked objects that update in place while a response
   * streams. Treat them as read-only; assign `chat.messages` to change them.
   */
  override get messages(): UI_MESSAGE[] {
    return this.#state.published;
  }

  override set messages(messages: UI_MESSAGE[]) {
    super.messages = messages;
  }

  override get lastMessage(): UI_MESSAGE | undefined {
    // AbstractChat decides on the parts of the last message: while a
    // throttled update waits, only the internal message is current
    return this.#state.synced
      ? this.#state.published.at(-1)
      : this.#state.messages.at(-1);
  }
}

/**
 * `AbstractChat` reads and writes `messages`, a plain array that is always
 * current. It holds the stream's own message objects, which the stream keeps
 * changing in place.
 *
 * The page reads `published`: a tracked array of tracked messages, each with a
 * tracked array of tracked parts. Publishing patches them key by key from the
 * plain array, writing only the values that changed, so a streamed token
 * dirties one tag: the `text` of one part.
 *
 * Follows `@ai-sdk/vue`'s chat state (internal list, published list,
 * throttle, flush before a terminal status).
 */
class EmberChatState<
  UI_MESSAGE extends UIMessage,
> implements ChatState<UI_MESSAGE> {
  #messages: UI_MESSAGE[];
  #sources: UI_MESSAGE[] = [];
  #dirty = new Set<number>();
  #throttleWaitMs: number | undefined;
  #timeout: ReturnType<typeof setTimeout> | undefined;
  #pending = false;
  #active = true;

  /** Each key is tracked on its own. */
  readonly #tracked: {
    published: UI_MESSAGE[];
    status: ChatStatus;
    error: Error | undefined;
    queuedMessages: UI_MESSAGE[];
  };

  constructor(messages: UI_MESSAGE[] = [], throttleWaitMs?: number) {
    this.#messages = messages.slice();
    this.#throttleWaitMs =
      throttleWaitMs != null &&
      Number.isFinite(throttleWaitMs) &&
      throttleWaitMs > 0
        ? throttleWaitMs
        : undefined;
    // built directly, not through #publish (which reads, then writes tracked
    // state), so a Chat can be created while a template renders
    this.#tracked = trackedObject({
      published: trackedArray(
        this.#messages.map(message => toReactiveMessage(message)),
      ),
      status: 'ready' as ChatStatus,
      error: undefined as Error | undefined,
      queuedMessages: [] as UI_MESSAGE[],
    });
    this.#sources = this.#messages.slice();
  }

  /** The tracked view of the messages, read by `chat.messages`. */
  get published(): UI_MESSAGE[] {
    return this.#tracked.published;
  }

  get messages(): UI_MESSAGE[] {
    return this.#messages;
  }

  set messages(messages: UI_MESSAGE[]) {
    const previous = this.#messages;
    this.#messages = messages.slice();
    for (let index = 0; index < messages.length; index++) {
      if (messages[index] !== previous[index]) this.#dirty.add(index);
    }
    this.#schedule();
  }

  get status(): ChatStatus {
    return this.#tracked.status;
  }

  set status(status: ChatStatus) {
    // a terminal status must never show before the final message
    if (status === 'ready' || status === 'error') this.#flush();
    this.#tracked.status = status;
  }

  get error(): Error | undefined {
    return this.#tracked.error;
  }

  set error(error: Error | undefined) {
    this.#tracked.error = error;
  }

  get experimental_queuedMessages(): UI_MESSAGE[] {
    return this.#tracked.queuedMessages;
  }

  set experimental_queuedMessages(queuedMessages: UI_MESSAGE[]) {
    this.#tracked.queuedMessages = queuedMessages;
  }

  pushMessage = (message: UI_MESSAGE) => {
    this.#messages.push(message);
    this.#dirty.add(this.#messages.length - 1);
    this.#schedule();
  };

  popMessage = () => {
    this.#messages.pop();
    this.#schedule();
  };

  replaceMessage = (index: number, message: UI_MESSAGE) => {
    this.#messages[index] = message;
    this.#dirty.add(index);
    this.#schedule();
  };

  /** A deep plain copy (tracked proxies stripped) for the stream to change. */
  snapshot = <T>(thing: T): T => toPlain(thing);

  /** Whether the published messages have every update. */
  get synced(): boolean {
    return !this.#pending && this.#dirty.size === 0;
  }

  /** Publish pending throttled updates now. */
  flush(): void {
    if (this.#active) this.#flush();
  }

  /** Stop publishing (the chat was destroyed). */
  dispose(): void {
    this.#active = false;
    this.#pending = false;
    this.#dirty.clear();
    if (this.#timeout != null) {
      clearTimeout(this.#timeout);
      this.#timeout = undefined;
    }
  }

  #schedule(): void {
    if (!this.#active) return;
    if (this.#throttleWaitMs == null) {
      this.#publish();
      return;
    }
    if (this.#timeout == null) {
      // publish the leading update at once, coalesce the rest until the interval ends
      this.#publish();
      this.#timeout = setTimeout(this.#intervalEnd, this.#throttleWaitMs);
    } else {
      this.#pending = true;
    }
  }

  #intervalEnd = () => {
    this.#timeout = undefined;
    if (!this.#active || !this.#pending) return;
    this.#pending = false;
    this.#publish();
    this.#timeout = setTimeout(this.#intervalEnd, this.#throttleWaitMs);
  };

  #flush(): void {
    if (this.#timeout != null) {
      clearTimeout(this.#timeout);
      this.#timeout = undefined;
    }
    if (
      this.#pending ||
      this.#dirty.size > 0 ||
      this.#sources.length !== this.#messages.length
    ) {
      this.#pending = false;
      this.#publish();
    }
  }

  #publish(): void {
    if (!this.#active) return;
    const source = this.#messages;
    const published = this.#tracked.published;

    // A structural change (messages removed or replaced) swaps the array in
    // one write. Appends and in-place updates keep it, so `{{#each}}` over it
    // is not invalidated per token.
    let structural = source.length < published.length;
    const next: UI_MESSAGE[] = new Array<UI_MESSAGE>(source.length);
    for (let index = 0; index < source.length; index++) {
      const message = source[index]!;
      const current = published[index];
      const changed =
        this.#dirty.has(index) || this.#sources[index] !== message;
      if (current === undefined) {
        next[index] = toReactiveMessage(message);
      } else if (!changed || patchMessage(current, message)) {
        next[index] = current;
      } else {
        next[index] = toReactiveMessage(message);
        structural = true;
      }
    }

    this.#sources = source.slice();
    this.#dirty.clear();

    if (structural) {
      this.#tracked.published = trackedArray(next);
    } else if (next.length > published.length) {
      published.push(...next.slice(published.length));
    }
  }
}
