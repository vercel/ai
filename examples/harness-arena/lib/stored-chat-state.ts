import type { FileUIPart, TextUIPart, UIMessage } from 'ai';

export type QueuedPrompt = {
  id: string;
  submissionId?: string;
  kind?: 'prompt' | 'steer';
  parts: Array<TextUIPart | FileUIPart>;
  queuedAtSteeringCount: number;
};

export type StoredChatState<MESSAGE extends UIMessage> = {
  messages: MESSAGE[];
  turnInProgress: boolean;
  queuedPrompts?: QueuedPrompt[];
};

function storageKeyFor({ chatId }: { chatId: string }): string {
  return `harness-arena:chat:${chatId}`;
}

export function readStoredChatState<MESSAGE extends UIMessage>({
  chatId,
}: {
  chatId: string;
}): StoredChatState<MESSAGE> | undefined {
  if (typeof window === 'undefined') return undefined;
  const text = window.sessionStorage.getItem(storageKeyFor({ chatId }));
  if (text == null) return undefined;
  try {
    const value = JSON.parse(text) as Partial<StoredChatState<MESSAGE>>;
    if (
      !Array.isArray(value.messages) ||
      typeof value.turnInProgress !== 'boolean'
    ) {
      return undefined;
    }
    return {
      messages: value.messages,
      turnInProgress: value.turnInProgress,
      ...(Array.isArray(value.queuedPrompts) && {
        queuedPrompts: value.queuedPrompts,
      }),
    };
  } catch {
    return undefined;
  }
}

export function writeStoredChatState<MESSAGE extends UIMessage>({
  chatId,
  state,
}: {
  chatId: string;
  state: StoredChatState<MESSAGE>;
}): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(
    storageKeyFor({ chatId }),
    JSON.stringify(state),
  );
}

export function clearStoredChatState({ chatId }: { chatId: string }): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(storageKeyFor({ chatId }));
}
