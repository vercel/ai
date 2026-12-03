'use client';

import { MarkdownResponse } from '@/components/arena/markdown-response';
import { RecipeCard } from '@/components/arena/recipe-card';
import {
  ToolView,
  type AddToolApprovalResponse,
} from '@/components/arena/tool-view';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import type { HarnessId, ScenarioId } from '@/lib/harness-config';
import { parsePartialRecipe } from '@/lib/parse-partial-json';
import { cn } from '@/lib/utils';
import { isToolUIPart, type UIMessage } from 'ai';
import { BrainIcon, ChevronRightIcon, CornerDownRightIcon } from 'lucide-react';
import { useState } from 'react';

function ReasoningBlock({
  text,
  isStreaming,
}: {
  text: string;
  isStreaming: boolean;
}) {
  const [open, setOpen] = useState(isStreaming);

  if (!text.trim()) return null;

  return (
    <Collapsible
      className="my-1.5 rounded-lg border border-border/50 bg-muted/30"
      onOpenChange={setOpen}
      open={open}
    >
      <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground">
        <ChevronRightIcon
          className={cn('size-3 transition-transform', open && 'rotate-90')}
        />
        <BrainIcon className="size-3" />
        <span>{isStreaming ? 'Thinking...' : 'Reasoning'}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t border-border/40 px-3 py-2 text-xs text-muted-foreground">
        <MarkdownResponse className="text-xs text-muted-foreground">
          {text}
        </MarkdownResponse>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function MessageRenderer({
  harness,
  scenario,
  message,
  isStreaming,
  addToolApprovalResponse,
}: {
  harness: HarnessId;
  scenario: ScenarioId;
  message: UIMessage;
  isStreaming: boolean;
  addToolApprovalResponse: AddToolApprovalResponse;
}) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[88%] space-y-2 rounded-2xl rounded-br-sm border border-border/60 bg-secondary px-3.5 py-2.5 text-sm text-secondary-foreground">
          {message.parts.map((part, index) => {
            if (part.type === 'text') {
              return (
                <p className="whitespace-pre-wrap break-words" key={index}>
                  {part.text}
                </p>
              );
            }
            if (part.type === 'file' && part.mediaType.startsWith('image/')) {
              return (
                <img
                  alt={part.filename ?? 'Uploaded image'}
                  className="max-h-56 max-w-full rounded-lg border border-border/60 object-contain"
                  key={index}
                  src={part.url}
                />
              );
            }
            return null;
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      {message.parts.map((part, index) => {
        if (part.type === 'text') {
          if (!part.text) return null;
          if (scenario === 'recipe-structured-output') {
            const partialRecipe = parsePartialRecipe({ text: part.text });
            if (partialRecipe != null) {
              return (
                <RecipeCard
                  isStreaming={isStreaming}
                  key={index}
                  recipe={partialRecipe}
                />
              );
            }
            if (isStreaming && part.text.trimStart().startsWith('{')) {
              return <RecipeCard isStreaming key={index} recipe={{}} />;
            }
          }
          return <MarkdownResponse key={index}>{part.text}</MarkdownResponse>;
        }

        if (part.type === 'reasoning') {
          return (
            <ReasoningBlock
              isStreaming={isStreaming && index === message.parts.length - 1}
              key={index}
              text={part.text}
            />
          );
        }

        if (
          (part.type === 'file' || part.type === 'reasoning-file') &&
          part.mediaType.startsWith('image/')
        ) {
          return (
            <img
              alt={
                part.type === 'file'
                  ? (part.filename ?? 'Generated image')
                  : 'Generated image'
              }
              className="my-2 max-h-64 max-w-full rounded-lg border border-border/60 object-contain"
              key={index}
              src={part.url}
            />
          );
        }

        if (part.type === 'steering-message') {
          return (
            <div
              className="my-2 rounded-xl border border-border/70 bg-secondary/70 px-3 py-2 text-xs text-secondary-foreground"
              data-delivered-prompt="true"
              key={index}
            >
              <div className="mb-1 flex items-center gap-1 text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
                <CornerDownRightIcon className="size-3" />
                <span>Delivered follow-up</span>
              </div>
              <div className="space-y-1.5">
                {part.parts.map((innerPart, innerIndex) => {
                  if (innerPart.type === 'text') {
                    return (
                      <p
                        className="whitespace-pre-wrap break-words text-xs"
                        key={innerIndex}
                      >
                        {innerPart.text}
                      </p>
                    );
                  }
                  if (
                    innerPart.type === 'file' &&
                    innerPart.mediaType.startsWith('image/')
                  ) {
                    return (
                      <img
                        alt={innerPart.filename ?? 'Attached image'}
                        className="max-h-40 max-w-full rounded-md border border-border/60 object-contain"
                        key={innerIndex}
                        src={innerPart.url}
                      />
                    );
                  }
                  return null;
                })}
              </div>
            </div>
          );
        }

        if (isToolUIPart(part)) {
          return (
            <ToolView
              addToolApprovalResponse={addToolApprovalResponse}
              harness={harness}
              key={part.toolCallId}
              part={part}
            />
          );
        }

        return null;
      })}
    </div>
  );
}
