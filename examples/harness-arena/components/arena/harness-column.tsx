'use client';

import { HarnessIcon } from '@/components/arena/harness-icon';
import { MessageRenderer } from '@/components/arena/message-renderer';
import type { ComposerColumnStatus } from '@/components/arena/shared-composer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { createAgentSession } from '@/lib/create-agent-session';
import {
  getHarnessApiBase,
  getHarnessOption,
  HARNESS_OPTIONS,
  type HarnessId,
  type ScenarioId,
} from '@/lib/harness-config';
import {
  readStoredAgentSession,
  writeStoredAgentSession,
} from '@/lib/stored-agent-session';
import {
  readStoredChatState,
  writeStoredChatState,
  type QueuedPrompt,
} from '@/lib/stored-chat-state';
import { cn } from '@/lib/utils';
import { useChat } from '@ai-sdk/react';
import {
  DefaultChatTransport,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  lastAssistantMessageIsCompleteWithToolCalls,
  type FileUIPart,
  type TextUIPart,
  type UIMessage,
} from 'ai';
import {
  AlertCircleIcon,
  ClockIcon,
  Loader2Icon,
  MinusIcon,
  RefreshCwIcon,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const RECONNECT_DELAY_MS = 2000;
const AUTO_SCROLL_THRESHOLD_PX = 80;

const COLUMN_ACCENTS = [
  'border-t-emerald-500/40',
  'border-t-sky-500/40',
  'border-t-amber-500/40',
  'border-t-violet-500/40',
];

export type ColumnController = {
  sendPrompt: (options: {
    parts: Array<TextUIPart | FileUIPart>;
  }) => Promise<void>;
  queuePrompt: (options: {
    parts: Array<TextUIPart | FileUIPart>;
  }) => Promise<void>;
  steerTurn: (options: {
    parts: Array<TextUIPart | FileUIPart>;
  }) => Promise<void>;
};

function isDisconnectError(error: Error | undefined): boolean {
  if (error?.name !== 'TypeError') return false;
  const message = error.message.toLowerCase();
  return (
    message.includes('fetch') ||
    message.includes('network') ||
    message === 'load failed'
  );
}

function countSteeringMessages(parts: UIMessage['parts']): number {
  let count = 0;
  for (const part of parts) {
    if (part.type === 'steering-message') {
      count++;
    }
  }
  return count;
}

export function HarnessColumn({
  columnId,
  chatId,
  index,
  harness,
  scenario,
  locked,
  canRemove,
  onChangeHarness,
  onRemove,
  onRegisterController,
  onStatusChange,
}: {
  columnId: string;
  chatId: string;
  index: number;
  harness: HarnessId;
  scenario: ScenarioId;
  locked: boolean;
  canRemove: boolean;
  onChangeHarness: (harness: HarnessId) => void;
  onRemove: () => void;
  onRegisterController: (
    columnId: string,
    controller: ColumnController | undefined,
  ) => void;
  onStatusChange: (columnId: string, status: ComposerColumnStatus) => void;
}) {
  const apiBase = getHarnessApiBase({ harness, scenario });
  const harnessOption = getHarnessOption({ id: harness });
  const [alertMessage, setAlertMessage] = useState<string | undefined>();
  const [restored] = useState(() => readStoredChatState<UIMessage>({ chatId }));

  /*
   * An API response that was in progress before a reload is read again from
   * its start via `readStream()`, so its partial assistant message is dropped
   * here and replaced by the reconnected stream replay.
   */
  const [initialMessages] = useState(() => {
    if (restored == null) return [];
    const { messages, turnInProgress } = restored;
    return turnInProgress && messages.at(-1)?.role === 'assistant'
      ? messages.slice(0, -1)
      : messages;
  });

  const [queuedPrompts, setQueuedPrompts] = useState<QueuedPrompt[]>(
    () => restored?.queuedPrompts ?? [],
  );
  const [resumePending, setResumePending] = useState(
    restored?.turnInProgress ?? false,
  );

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: `${apiBase}/chat`,
        body: async () => {
          let session = readStoredAgentSession({ chatId });
          if (session == null) {
            session = await createAgentSession({
              harness,
              scenario,
              chatId,
            });
            writeStoredAgentSession({ chatId, session });
          }
          const { sessionId, sandboxId, runId } = session;
          return { session: { sessionId, sandboxId, runId } };
        },
        prepareReconnectToStreamRequest: ({ api, id }) => {
          const stored = readStoredAgentSession({ chatId });
          const params = new URLSearchParams(
            stored == null ? {} : { runId: stored.runId },
          );
          return {
            api: `${api}/${encodeURIComponent(id)}/stream?${params}`,
          };
        },
      }),
    [apiBase, chatId, harness, scenario],
  );

  const {
    error,
    status,
    sendMessage,
    messages,
    regenerate,
    resumeStream,
    addToolApprovalResponse,
  } = useChat<UIMessage>({
    id: chatId,
    messages: initialMessages,
    transport,
    sendAutomaticallyWhen: options =>
      lastAssistantMessageIsCompleteWithToolCalls(options) ||
      lastAssistantMessageIsCompleteWithApprovalResponses(options),
  });

  const disconnected = status === 'error' && isDisconnectError(error);
  useEffect(() => {
    if (!disconnected) return;
    const timer = setTimeout(() => void resumeStream(), RECONNECT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [disconnected, error, resumeStream]);

  useEffect(() => {
    if (!resumePending) return;
    let superseded = false;
    void resumeStream().finally(() => {
      if (!superseded) setResumePending(false);
    });
    return () => {
      superseded = true;
    };
  }, [resumePending, resumeStream]);

  const streamInProgress =
    resumePending ||
    disconnected ||
    status === 'submitted' ||
    status === 'streaming';

  const lastMessage = messages.at(-1);
  const hasPendingApproval =
    lastMessage?.role === 'assistant' &&
    lastMessage.parts.some(
      part => isToolUIPart(part) && part.state === 'approval-requested',
    );
  const isTurnOpen = streamInProgress || hasPendingApproval;

  const lastMessageRef = useRef(lastMessage);
  lastMessageRef.current = lastMessage;
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);

  const scrollToBottom = useCallback(() => {
    const container = scrollContainerRef.current;
    if (container == null) return;
    container.scrollTop = container.scrollHeight;
  }, []);

  const handleScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (container == null) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    shouldAutoScrollRef.current =
      distanceFromBottom <= AUTO_SCROLL_THRESHOLD_PX;
  }, []);

  useEffect(() => {
    const content = contentRef.current;
    if (content == null || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (shouldAutoScrollRef.current) {
        scrollToBottom();
      }
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [scrollToBottom]);

  useEffect(() => {
    if (shouldAutoScrollRef.current) {
      scrollToBottom();
    }
  }, [messages, queuedPrompts, status, scrollToBottom]);

  useEffect(() => {
    if (queuedPrompts.length === 0) return;
    if (lastMessage?.role !== 'assistant') return;

    const steeringCount = countSteeringMessages(lastMessage.parts);
    const isStillWaiting = (item: QueuedPrompt) =>
      steeringCount <= item.queuedAtSteeringCount && isTurnOpen;
    const hasDelivered = queuedPrompts.some(item => !isStillWaiting(item));
    if (!hasDelivered) return;

    setQueuedPrompts(current => current.filter(isStillWaiting));
  }, [lastMessage, queuedPrompts, isTurnOpen]);

  useEffect(() => {
    writeStoredChatState({
      chatId,
      state: { messages, turnInProgress: streamInProgress, queuedPrompts },
    });
  }, [chatId, messages, streamInProgress, queuedPrompts]);

  useEffect(() => {
    onStatusChange(columnId, {
      isTurnActive: isTurnOpen,
      isStreaming: streamInProgress,
      hasPendingApproval,
    });
  }, [
    columnId,
    streamInProgress,
    isTurnOpen,
    hasPendingApproval,
    onStatusChange,
  ]);

  const submitFollowUp = useCallback(
    async ({
      kind,
      parts,
    }: {
      kind: 'prompt' | 'steer';
      parts: Array<TextUIPart | FileUIPart>;
    }) => {
      const endpoint = kind === 'steer' ? 'steer' : 'prompt';
      const label = kind === 'steer' ? 'Steer' : 'Queue';
      setAlertMessage(undefined);
      shouldAutoScrollRef.current = true;

      const stored = readStoredAgentSession({ chatId });
      if (stored == null) {
        setAlertMessage(
          kind === 'steer'
            ? 'No active session to steer'
            : 'No active session to queue into',
        );
        return;
      }

      const currentLast = lastMessageRef.current;
      const currentSteeringCount =
        currentLast?.role === 'assistant'
          ? countSteeringMessages(currentLast.parts)
          : 0;
      const queuedPrompt: QueuedPrompt = {
        id: crypto.randomUUID(),
        kind,
        parts,
        queuedAtSteeringCount: currentSteeringCount,
      };
      setQueuedPrompts(current => [...current, queuedPrompt]);

      try {
        const { sessionId, sandboxId, runId } = stored;
        const response = await fetch(`${apiBase}/${endpoint}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            session: { sessionId, sandboxId, runId },
            messages: [
              {
                id: queuedPrompt.id,
                role: 'user',
                parts,
              },
            ],
          }),
        });
        if (!response.ok) {
          setQueuedPrompts(current =>
            current.filter(item => item.id !== queuedPrompt.id),
          );
          setAlertMessage(
            (await response.text()) || `${label} failed (${response.status})`,
          );
          return;
        }
        const data = (await response.json()) as { submissionId?: string };
        if (data.submissionId) {
          setQueuedPrompts(current =>
            current.map(item =>
              item.id === queuedPrompt.id
                ? { ...item, submissionId: data.submissionId }
                : item,
            ),
          );
        }
      } catch (followUpError) {
        setQueuedPrompts(current =>
          current.filter(item => item.id !== queuedPrompt.id),
        );
        setAlertMessage(
          followUpError instanceof Error
            ? followUpError.message
            : String(followUpError),
        );
      }
    },
    [apiBase, chatId],
  );

  const sendPrompt = useCallback(
    async ({ parts }: { parts: Array<TextUIPart | FileUIPart> }) => {
      setAlertMessage(undefined);
      shouldAutoScrollRef.current = true;
      await sendMessage({ parts });
    },
    [sendMessage],
  );

  useEffect(() => {
    const controller: ColumnController = {
      sendPrompt,
      queuePrompt: ({ parts }) => submitFollowUp({ kind: 'prompt', parts }),
      steerTurn: ({ parts }) => submitFollowUp({ kind: 'steer', parts }),
    };
    onRegisterController(columnId, controller);
    return () => {
      onRegisterController(columnId, undefined);
    };
  }, [columnId, onRegisterController, sendPrompt, submitFollowUp]);

  const statusBadge = disconnected
    ? {
        label: 'reconnecting',
        className: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
      }
    : hasPendingApproval
      ? {
          label: 'approval',
          className: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
        }
      : streamInProgress
        ? {
            label: 'running',
            className: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
          }
        : status === 'error'
          ? {
              label: 'error',
              className:
                'border-destructive/40 bg-destructive/15 text-destructive',
            }
          : {
              label: 'idle',
              className: 'border-border bg-secondary/60 text-muted-foreground',
            };

  return (
    <section
      className={cn(
        'flex h-full min-h-0 min-w-[22rem] flex-1 basis-[26rem] flex-col border-t-2 border-r border-border/60 bg-card/20',
        COLUMN_ACCENTS[index % COLUMN_ACCENTS.length],
      )}
      data-column-id={columnId}
      data-harness={harness}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-background/85 px-3.5 py-2.5 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-2">
          <Select
            disabled={locked}
            onValueChange={value => onChangeHarness(value as HarnessId)}
            value={harness}
          >
            <SelectTrigger className="h-8 gap-2">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {HARNESS_OPTIONS.map(option => (
                <SelectItem key={option.id} value={option.id}>
                  <div className="flex items-center gap-2">
                    <HarnessIcon className="size-3.5" harness={option.id} />
                    <span>{option.label}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Badge className={cn('text-[10px]', statusBadge.className)}>
            {statusBadge.label}
          </Badge>
        </div>

        {canRemove && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                aria-label={`Remove ${harnessOption.label} column`}
                disabled={locked}
                onClick={onRemove}
                size="icon-xs"
                type="button"
                variant="ghost"
              >
                <MinusIcon className="size-3.5 text-muted-foreground" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="left">
              {locked ? 'Start a new chat to remove columns' : 'Remove column'}
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      {alertMessage && (
        <div
          className="mx-3.5 mt-3 flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          role="alert"
        >
          <AlertCircleIcon className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 break-words">{alertMessage}</span>
        </div>
      )}

      {disconnected && (
        <div className="mx-3.5 mt-3 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
          <Loader2Icon className="size-3.5 shrink-0 animate-spin" />
          <span>Connection lost. Reconnecting to durable stream...</span>
        </div>
      )}

      {error && !disconnected && (
        <div
          className="mx-3.5 mt-3 flex items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          role="alert"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertCircleIcon className="size-3.5 shrink-0" />
            <span className="truncate">{error.message}</span>
          </div>
          <Button
            onClick={() => void regenerate()}
            size="xs"
            type="button"
            variant="outline"
          >
            <RefreshCwIcon className="size-3" />
            Retry
          </Button>
        </div>
      )}

      <div
        className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-64"
        onScroll={handleScroll}
        ref={scrollContainerRef}
      >
        <div className="flex min-h-full flex-col gap-4" ref={contentRef}>
          {messages.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-20">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 min-w-9 items-center justify-center rounded-xl border border-border/70 bg-card px-2">
                  <HarnessIcon
                    className={harnessOption.wide ? 'h-3.5 w-auto' : 'size-5'}
                    harness={harness}
                  />
                </div>
                <p className="text-sm font-medium text-foreground">
                  {harnessOption.label}
                </p>
              </div>
            </div>
          ) : (
            messages.map((message, messageIndex) => (
              <MessageRenderer
                addToolApprovalResponse={addToolApprovalResponse}
                harness={harness}
                isStreaming={
                  streamInProgress &&
                  message.role === 'assistant' &&
                  messageIndex === messages.length - 1
                }
                key={message.id}
                message={message}
                scenario={scenario}
              />
            ))
          )}

          {status === 'submitted' && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2Icon className="size-3.5 animate-spin" />
              <span>Starting turn...</span>
            </div>
          )}

          {queuedPrompts.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {queuedPrompts.map(item => (
                <div
                  className="flex items-start gap-2 rounded-lg border border-border/60 bg-secondary/40 px-2.5 py-2 text-xs text-muted-foreground"
                  data-queued-prompt="true"
                  key={item.id}
                >
                  <ClockIcon className="mt-0.5 size-3 shrink-0" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-[10px] font-medium tracking-wider uppercase">
                      {item.kind === 'steer'
                        ? 'Pending steering message'
                        : 'Queued prompt'}
                    </div>
                    {item.parts.map((part, partIndex) =>
                      part.type === 'text' ? (
                        <p
                          className="whitespace-pre-wrap break-words text-foreground/85"
                          key={partIndex}
                        >
                          {part.text}
                        </p>
                      ) : (
                        <span className="text-[11px]" key={partIndex}>
                          [Image: {part.filename ?? 'attachment'}]
                        </span>
                      ),
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
