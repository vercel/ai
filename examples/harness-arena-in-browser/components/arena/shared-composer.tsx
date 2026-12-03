'use client';

import { HarnessIcon } from '@/components/arena/harness-icon';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { getHarnessOption, type HarnessId } from '@/lib/harness-config';
import type { ArenaColumn } from '@/lib/stored-arena-state';
import { cn } from '@/lib/utils';
import {
  convertFileListToFileUIParts,
  type FileUIPart,
  type TextUIPart,
} from 'ai';
import {
  ArrowUpIcon,
  ImagePlusIcon,
  ListPlusIcon,
  NavigationIcon,
  XIcon,
} from 'lucide-react';
import { useRef, useState } from 'react';

export type ComposerColumnStatus = {
  readonly isTurnActive: boolean;
  readonly isStreaming: boolean;
  readonly hasPendingApproval: boolean;
};

export function SharedComposer({
  columns,
  hasStarted,
  selectedColumnIds,
  columnStatuses,
  onToggleColumn,
  onSend,
  onSteer,
  onQueue,
}: {
  columns: readonly ArenaColumn[];
  hasStarted: boolean;
  selectedColumnIds: readonly string[];
  columnStatuses: Record<string, ComposerColumnStatus | undefined>;
  onToggleColumn: (columnId: string) => void;
  onSend: (options: { parts: Array<TextUIPart | FileUIPart> }) => Promise<void>;
  onSteer: (options: {
    parts: Array<TextUIPart | FileUIPart>;
  }) => Promise<void>;
  onQueue: (options: {
    parts: Array<TextUIPart | FileUIPart>;
  }) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<FileUIPart[]>([]);
  const [imageError, setImageError] = useState<string | undefined>();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const showCheckboxes = hasStarted && columns.length > 1;
  const targetColumns = showCheckboxes
    ? columns.filter(column => selectedColumnIds.includes(column.id))
    : columns;

  const anyTurnActive = columns.some(
    column => columnStatuses[column.id]?.isTurnActive,
  );
  const allTargetsActive =
    targetColumns.length > 0 &&
    targetColumns.every(column => columnStatuses[column.id]?.isTurnActive);

  const hasInput = text.trim().length > 0 || attachments.length > 0;
  const canSendOrQueue = hasInput && targetColumns.length > 0;
  const canSteer = hasInput && allTargetsActive;

  const harnessCounts = new Map<HarnessId, number>();
  for (const column of columns) {
    harnessCounts.set(
      column.harness,
      (harnessCounts.get(column.harness) ?? 0) + 1,
    );
  }

  function buildParts(): Array<TextUIPart | FileUIPart> {
    const parts: Array<TextUIPart | FileUIPart> = [];
    const trimmed = text.trim();
    if (trimmed.length > 0) {
      parts.push({ type: 'text', text: trimmed });
    }
    for (const attachment of attachments) {
      parts.push(attachment);
    }
    return parts;
  }

  function clearInput() {
    setText('');
    setAttachments([]);
    setImageError(undefined);
    if (fileInputRef.current != null) {
      fileInputRef.current.value = '';
    }
  }

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    if (files == null || files.length === 0) return;

    const nonImages = Array.from(files).filter(
      file => !file.type.startsWith('image/'),
    );
    if (nonImages.length > 0) {
      setImageError('Only image files can be attached.');
      event.target.value = '';
      return;
    }

    try {
      const converted = await convertFileListToFileUIParts(files);
      setAttachments(current => [...current, ...converted]);
      setImageError(undefined);
    } catch (error) {
      setImageError(
        error instanceof Error ? error.message : 'Failed to attach image.',
      );
    } finally {
      event.target.value = '';
    }
  }

  function handlePrimarySubmit(event?: React.FormEvent) {
    event?.preventDefault();
    if (!canSendOrQueue) return;
    const parts = buildParts();
    clearInput();
    if (anyTurnActive) {
      void onQueue({ parts });
    } else {
      void onSend({ parts });
    }
  }

  function handleSteerClick() {
    if (!canSteer) return;
    const parts = buildParts();
    clearInput();
    void onSteer({ parts });
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      handlePrimarySubmit();
    }
  }

  const placeholder = !hasStarted
    ? columns.length === 1
      ? 'Send a prompt...'
      : `Send a shared prompt to all ${columns.length} harnesses...`
    : anyTurnActive
      ? 'Steer active turns or queue the next prompt...'
      : columns.length === 1
        ? 'Send a follow-up prompt...'
        : 'Send a follow-up to the selected harnesses...';

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-background via-background/95 to-transparent px-4 pt-8 pb-4">
      <form
        className="pointer-events-auto mx-auto w-full max-w-4xl rounded-2xl border border-border/80 bg-card/95 p-3 backdrop-blur-xl"
        onSubmit={handlePrimarySubmit}
        style={{ boxShadow: 'var(--shadow-float)' }}
      >
        {showCheckboxes && (
          <div className="mb-2.5 flex flex-wrap items-center gap-2 border-b border-border/60 pb-2.5">
            <span className="text-[11px] font-medium text-muted-foreground">
              Send to:
            </span>
            {columns.map((column, index) => {
              const option = getHarnessOption({ id: column.harness });
              const checked = selectedColumnIds.includes(column.id);
              const columnStatus = columnStatuses[column.id];
              const isTurnActive = columnStatus?.isTurnActive ?? false;
              const hasPendingApproval =
                columnStatus?.hasPendingApproval ?? false;
              const isDuplicate = (harnessCounts.get(column.harness) ?? 0) > 1;
              return (
                <label
                  className={cn(
                    'flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-xs transition-colors select-none',
                    checked
                      ? 'border-border bg-secondary/80 text-foreground'
                      : 'border-border/50 bg-background/40 text-muted-foreground hover:text-foreground',
                  )}
                  key={column.id}
                >
                  <Checkbox
                    checked={checked}
                    onCheckedChange={() => onToggleColumn(column.id)}
                  />
                  <HarnessIcon className="size-3.5" harness={column.harness} />
                  <span>
                    {option.label}
                    {isDuplicate ? ` #${index + 1}` : ''}
                  </span>
                  {isTurnActive && (
                    <span
                      className={cn(
                        'size-1.5 rounded-full',
                        hasPendingApproval
                          ? 'bg-amber-400'
                          : 'bg-sky-400 animate-pulse',
                      )}
                      title={
                        hasPendingApproval
                          ? 'Awaiting tool approval'
                          : 'Turn active'
                      }
                    />
                  )}
                </label>
              );
            })}
          </div>
        )}

        {attachments.length > 0 && (
          <div className="mb-2.5 flex flex-wrap gap-2">
            {attachments.map((attachment, index) => (
              <div
                className="group relative overflow-hidden rounded-lg border border-border/70 bg-background/60"
                key={`${attachment.filename ?? 'image'}-${index}`}
              >
                <img
                  alt={attachment.filename ?? 'Attached image'}
                  className="size-14 object-cover"
                  src={attachment.url}
                />
                <button
                  aria-label="Remove image"
                  className="absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded-full bg-background/85 text-foreground opacity-90 transition-opacity hover:bg-background"
                  onClick={() =>
                    setAttachments(current =>
                      current.filter((_, itemIndex) => itemIndex !== index),
                    )
                  }
                  type="button"
                >
                  <XIcon className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        {imageError && (
          <p className="mb-2 text-xs text-destructive" role="alert">
            {imageError}
          </p>
        )}

        <Textarea
          className="max-h-40 min-h-12 w-full px-1 py-0.5"
          data-composer-input="true"
          onChange={event => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          rows={2}
          value={text}
        />

        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <input
              accept="image/*"
              className="hidden"
              multiple
              onChange={handleFileChange}
              ref={fileInputRef}
              type="file"
            />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  aria-label="Attach image"
                  onClick={() => fileInputRef.current?.click()}
                  size="icon-sm"
                  type="button"
                  variant="ghost"
                >
                  <ImagePlusIcon className="size-4 text-muted-foreground" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">Attach image</TooltipContent>
            </Tooltip>
          </div>

          <div className="flex items-center gap-2">
            {anyTurnActive ? (
              <>
                <Button
                  disabled={!canSteer}
                  onClick={handleSteerClick}
                  size="sm"
                  title={
                    allTargetsActive
                      ? 'Steer active turn(s)'
                      : 'All selected harnesses must have an active turn to steer'
                  }
                  type="button"
                  variant="secondary"
                >
                  <NavigationIcon className="size-3.5" />
                  Steer
                </Button>
                <Button
                  disabled={!canSendOrQueue}
                  size="sm"
                  type="submit"
                  variant="default"
                >
                  <ListPlusIcon className="size-3.5" />
                  Queue
                </Button>
              </>
            ) : (
              <Button
                disabled={!canSendOrQueue}
                size="sm"
                type="submit"
                variant="default"
              >
                <ArrowUpIcon className="size-3.5" />
                Send
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
