import {
  AbstractChat,
  type ChatInit,
  type ChatState,
  type ChatStatus,
  type UIMessage,
} from 'ai';
import { ref, type Ref } from 'vue';
class VueChatState<
  UI_MESSAGE extends UIMessage,
> implements ChatState<UI_MESSAGE> {
  private messagesRef: Ref<UI_MESSAGE[]>;
  private statusRef = ref<ChatStatus>('ready');
  private errorRef = ref<Error | undefined>(undefined);
  private queuedMessagesRef = ref([]) as Ref<UI_MESSAGE[]>;
  private queuedSteeringMessagesRef = ref([]) as Ref<UI_MESSAGE[]>;

  constructor(messages?: UI_MESSAGE[]) {
    this.messagesRef = ref([...(messages ?? [])]) as Ref<UI_MESSAGE[]>;
  }

  get messages(): UI_MESSAGE[] {
    return this.messagesRef.value;
  }

  set messages(messages: UI_MESSAGE[]) {
    this.messagesRef.value = [...messages];
  }

  get status(): ChatStatus {
    return this.statusRef.value;
  }

  set status(status: ChatStatus) {
    this.statusRef.value = status;
  }

  get error(): Error | undefined {
    return this.errorRef.value;
  }

  set error(error: Error | undefined) {
    this.errorRef.value = error;
  }

  get experimental_queuedMessages(): UI_MESSAGE[] {
    return this.queuedMessagesRef.value;
  }

  set experimental_queuedMessages(experimental_queuedMessages: UI_MESSAGE[]) {
    this.queuedMessagesRef.value = experimental_queuedMessages;
  }

  get experimental_queuedSteeringMessages(): UI_MESSAGE[] {
    return this.queuedSteeringMessagesRef.value;
  }

  set experimental_queuedSteeringMessages(
    experimental_queuedSteeringMessages: UI_MESSAGE[],
  ) {
    this.queuedSteeringMessagesRef.value = experimental_queuedSteeringMessages;
  }

  pushMessage = (message: UI_MESSAGE) => {
    this.messagesRef.value = [...this.messagesRef.value, message];
  };

  popMessage = () => {
    this.messagesRef.value = this.messagesRef.value.slice(0, -1);
  };

  replaceMessage = (index: number, message: UI_MESSAGE) => {
    // message is cloned here because vue's deep reactivity shows unexpected behavior, particularly when updating tool invocation parts
    const nextMessages = [...this.messagesRef.value];
    nextMessages[index] = { ...message };
    this.messagesRef.value = nextMessages;
  };

  snapshot = <T>(value: T): T => value;
}

/**
 * @deprecated Use the {@link useChat} composable instead. It exposes reactive
 * refs and automatically recreates the chat when its init object changes.
 */
export class Chat<
  UI_MESSAGE extends UIMessage,
> extends AbstractChat<UI_MESSAGE> {
  constructor({ messages, ...init }: ChatInit<UI_MESSAGE>) {
    super({
      ...init,
      state: new VueChatState(messages),
    });
  }
}
