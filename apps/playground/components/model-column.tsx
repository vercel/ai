import { type Chat, useChat } from '@ai-sdk/react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { ChatMessage } from '@/lib/chat';
import { isImagePart } from '@/lib/images';
import type { ModelOption } from '@/lib/models';
import { MessageImages } from './attachments';
import { CodeButton } from './code-dialog';
import { Reply } from './message';
import { ModelInfo } from './model-info';
import { ModelPicker } from './model-picker';

export function ModelColumn({
  chat,
  models,
  modelId,
  onModelIdChange,
  onBusyChange,
  onRemove,
  teamName,
  topUpUrl,
}: {
  chat: Chat<ChatMessage>;
  models: ModelOption[];
  modelId: string;
  onModelIdChange: (modelId: string) => void;
  onBusyChange: (isBusy: boolean) => void;
  /** Missing when this is the only column, which cannot be removed. */
  onRemove?: () => void;
  teamName: string;
  topUpUrl: string;
}) {
  // Several columns stream at once, and each update parses the markdown of
  // the reply again. Ten updates per second still look fluent.
  const { messages, status, error } = useChat({ chat, throttle: 100 });
  const isWaiting = status === 'submitted';
  const isBusy = isWaiting || status === 'streaming';

  // The playground disables sending while any column is busy.
  const reportBusy = useEffectEvent(onBusyChange);
  useEffect(() => {
    reportBusy(isBusy);
  }, [isBusy]);

  const model = models.find(option => option.id === modelId);
  const lastPrompt = messages.findLast(message => message.role === 'user');

  // Replaces the last reply, or retries after an error, with the model that
  // the column has now, which can differ from the one that replied.
  const regenerate = () => {
    chat.regenerate({ body: { model: modelId } });
  };
  const { scrollRef, contentRef, onScroll } = useStickToBottom(messages.length);

  return (
    // On phones, each column fills the width and the user swipes between
    // them. Wider screens show columns side by side, at least 320 pixels wide.
    <section className="flex min-h-0 w-full shrink-0 snap-start flex-col sm:w-auto sm:min-w-80 sm:flex-1 sm:shrink">
      <div className="flex items-center gap-2 border-b border-neutral-200 p-3">
        <div className="min-w-0 flex-1">
          <ModelPicker
            models={models}
            modelId={modelId}
            onModelIdChange={onModelIdChange}
          />
        </div>
        <CodeButton
          modelId={modelId}
          prompt={lastPrompt && getText(lastPrompt)}
        />
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${modelId}`}
            title="Remove this model"
            className="rounded-md px-2 py-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
          >
            ✕
          </button>
        )}
      </div>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto text-sm"
      >
        {messages.length === 0 && model ? (
          <div className="flex min-h-full items-center p-4">
            <ModelInfo model={model} teamName={teamName} topUpUrl={topUpUrl} />
          </div>
        ) : (
          <div ref={contentRef}>
            {messages.map((message, index) => (
              <div
                key={message.id}
                // Prompts and replies alternate in color.
                className={`px-4 py-3 ${
                  message.role === 'user' ? 'bg-neutral-100' : 'bg-white'
                }`}
              >
                <div className="mb-1 text-xs font-medium text-neutral-500">
                  {message.role === 'user'
                    ? 'You'
                    : (message.metadata?.model ?? 'Model')}
                </div>
                {message.role === 'user' ? (
                  <>
                    <MessageImages images={message.parts.filter(isImagePart)} />
                    <div className="whitespace-pre-wrap">
                      {getText(message)}
                    </div>
                  </>
                ) : (
                  <Reply message={message} />
                )}
                {message.role === 'assistant' && (
                  <div className="mt-1 flex items-center gap-3 text-xs text-neutral-500">
                    {message.metadata?.cost != null && (
                      <span className="tabular-nums">
                        {formatCost(message.metadata.cost)}
                      </span>
                    )}
                    <CopyButton text={getText(message)} />
                    {index === messages.length - 1 && !isBusy && !error && (
                      <button
                        type="button"
                        onClick={regenerate}
                        title={`Ask ${modelId} for another reply`}
                        className="hover:text-neutral-900"
                      >
                        Regenerate
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
            {isWaiting && (
              <div className="px-4 py-3 text-neutral-500">Waiting…</div>
            )}
            {error && (
              <div role="alert" className="px-4 py-3 text-red-700">
                <Linkified text={error.message} />{' '}
                <button
                  type="button"
                  onClick={regenerate}
                  className="font-medium underline"
                >
                  Retry
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function getText(message: ChatMessage): string {
  return message.parts
    .map(part => (part.type === 'text' ? part.text : ''))
    .join('');
}

/**
 * Keeps the newest reply in view while it streams, and when its cost
 * arrives. Scrolling up stops this until the user scrolls back to the end or
 * sends the next prompt.
 */
function useStickToBottom(messageCount: number) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const isAtBottom = useRef(true);

  const onScroll = () => {
    const element = scrollRef.current;
    if (!element) return;

    isAtBottom.current =
      element.scrollHeight - element.scrollTop - element.clientHeight < 40;
  };

  // A new prompt always scrolls to the end.
  useEffect(() => {
    isAtBottom.current = true;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messageCount]);

  // Streamed text and the cost make the content taller.
  const hasContent = messageCount > 0;
  useEffect(() => {
    const element = scrollRef.current;
    const content = contentRef.current;
    if (!element || !content) return;

    const observer = new ResizeObserver(() => {
      if (isAtBottom.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(content);

    return () => observer.disconnect();
  }, [hasContent]);

  return { scrollRef, contentRef, onScroll };
}

const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumSignificantDigits: 2,
});

function formatCost(cost: number): string {
  // Two decimals for cents and more, two significant digits below a cent.
  return cost >= 0.01 ? `$${cost.toFixed(2)}` : dollars.format(cost);
}

/** Copies the text of a reply, which is the markdown that the model wrote. */
function CopyButton({ text }: { text: string }) {
  const [isCopied, setIsCopied] = useState(false);

  useEffect(() => {
    if (!isCopied) return;

    const timeout = setTimeout(() => setIsCopied(false), 2000);
    return () => clearTimeout(timeout);
  }, [isCopied]);

  if (!text) return null;

  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard.writeText(text).then(() => setIsCopied(true))
      }
      className="hover:text-neutral-900"
    >
      {isCopied ? 'Copied' : 'Copy'}
    </button>
  );
}

// Matches URLs in plain text, without punctuation that ends the sentence.
const URL_PATTERN = /https?:\/\/[^\s)]+[^\s).,;:!?]/g;

/** Renders the URLs in a text, such as an AI Gateway error, as links. */
function Linkified({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(URL_PATTERN)) {
    const url = match[0];
    parts.push(text.slice(lastIndex, match.index));
    parts.push(
      <a
        key={match.index}
        href={url}
        target="_blank"
        rel="noreferrer"
        className="break-all underline"
      >
        {decodeUrl(url)}
      </a>,
    );
    lastIndex = match.index + url.length;
  }

  parts.push(text.slice(lastIndex));
  return <>{parts}</>;
}

/** Decodes escaped characters so that a URL is readable as link text. */
function decodeUrl(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}
