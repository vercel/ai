import type { ChatMessage } from '@/lib/chat';
import { Markdown } from './markdown';

type Part = ChatMessage['parts'][number];

/** Renders the reasoning and text of a model reply, in their order. */
export function Reply({ message }: { message: ChatMessage }) {
  return (
    <div className="space-y-3">
      {message.parts.map((part, index) => (
        <ReplyPart key={index} part={part} />
      ))}
    </div>
  );
}

function ReplyPart({ part }: { part: Part }) {
  switch (part.type) {
    case 'reasoning':
      return (
        <Reasoning text={part.text} isStreaming={part.state === 'streaming'} />
      );
    case 'text':
      return <Markdown text={part.text} />;
    default:
      return null;
  }
}

/**
 * The model's reasoning, open while it streams so that the user sees that
 * the model is working, and collapsed once it is done.
 */
function Reasoning({
  text,
  isStreaming,
}: {
  text: string;
  isStreaming: boolean;
}) {
  // Some models only signal that they reason, without the text.
  if (!text.trim() && !isStreaming) return null;

  return (
    <details
      // Remounts when the reasoning ends, so that it collapses.
      key={isStreaming ? 'streaming' : 'done'}
      open={isStreaming}
      className="group rounded-md border border-neutral-200 text-neutral-600"
    >
      <summary className="cursor-pointer px-3 py-1.5 text-xs font-medium select-none">
        {isStreaming ? 'Reasoning…' : 'Reasoning'}
      </summary>
      <div className="border-t border-neutral-200 px-3 py-2 text-xs">
        <Markdown text={text} />
      </div>
    </details>
  );
}
