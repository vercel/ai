'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  getCanonicalToolArg,
  getCanonicalToolCall,
} from '@/lib/canonical-tool';
import type { HarnessId } from '@/lib/harness-config';
import { cn } from '@/lib/utils';
import type { DynamicToolUIPart, ToolUIPart } from 'ai';
import {
  CheckIcon,
  ChevronRightIcon,
  FileCode2Icon,
  FolderSearchIcon,
  GlobeIcon,
  ShieldAlertIcon,
  SparklesIcon,
  TerminalIcon,
  WrenchIcon,
  XIcon,
} from 'lucide-react';
import { useState } from 'react';

type AnyToolPart = ToolUIPart | DynamicToolUIPart;

type ToolPartWithMetadata = AnyToolPart & {
  toolMetadata?: Record<string, unknown>;
};

export type AddToolApprovalResponse = (options: {
  id: string;
  approved: boolean;
  reason?: string;
}) => void;

function getRawToolName({ part }: { part: AnyToolPart }): string {
  if (part.type === 'dynamic-tool') {
    return part.toolName;
  }
  return part.type.replace(/^tool-/, '');
}

function normalizeOutput({ output }: { output: unknown }): string | undefined {
  if (output === undefined) return undefined;
  if (typeof output === 'string') return output;

  if (typeof output === 'object' && output !== null) {
    const record = output as Record<string, unknown>;
    if (typeof record.text === 'string') {
      return record.text;
    }
    if (typeof record.output === 'string') {
      return record.output;
    }
    if (typeof record.content === 'string') {
      return record.content;
    }
    if (Array.isArray(record.content)) {
      const texts = record.content
        .map(item =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as Record<string, unknown>).text === 'string'
            ? ((item as Record<string, unknown>).text as string)
            : undefined,
        )
        .filter((value): value is string => value !== undefined);
      if (texts.length > 0) {
        return texts.join('\n');
      }
    }
    if (
      Array.isArray(record.entries) &&
      record.entries.every(item => typeof item === 'string')
    ) {
      return record.entries.join('\n');
    }
  }

  return JSON.stringify(output, null, 2);
}

function getStateMeta({ state }: { state: AnyToolPart['state'] }): {
  label: string;
  className: string;
} {
  switch (state) {
    case 'input-streaming':
      return {
        label: 'Preparing',
        className: 'border-border bg-secondary/60 text-muted-foreground',
      };
    case 'input-available':
      return {
        label: 'Running',
        className: 'border-sky-500/30 bg-sky-500/10 text-sky-400',
      };
    case 'approval-requested':
      return {
        label: 'Approval',
        className: 'border-amber-500/40 bg-amber-500/15 text-amber-400',
      };
    case 'approval-responded':
      return {
        label: 'Responded',
        className: 'border-sky-500/30 bg-sky-500/10 text-sky-400',
      };
    case 'output-available':
      return {
        label: 'Done',
        className: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
      };
    case 'output-denied':
      return {
        label: 'Denied',
        className: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
      };
    case 'output-error':
      return {
        label: 'Error',
        className: 'border-destructive/40 bg-destructive/15 text-destructive',
      };
  }
}

function getToolIcon({ kind }: { kind?: string }) {
  switch (kind) {
    case 'shell':
      return TerminalIcon;
    case 'readFile':
    case 'writeFile':
    case 'editFile':
    case 'deleteFile':
      return FileCode2Icon;
    case 'glob':
    case 'grep':
    case 'listDirectory':
      return FolderSearchIcon;
    case 'webSearch':
    case 'webFetch':
      return GlobeIcon;
    case 'skill':
      return SparklesIcon;
    default:
      return WrenchIcon;
  }
}

export function ToolView({
  harness,
  part,
  addToolApprovalResponse,
}: {
  harness: HarnessId;
  part: ToolPartWithMetadata;
  addToolApprovalResponse: AddToolApprovalResponse;
}) {
  const rawName = getRawToolName({ part });
  const shouldSuppress =
    harness === 'pi' &&
    part.type === 'dynamic-tool' &&
    part.toolName === 'fileChange';

  const [open, setOpen] = useState(
    () =>
      part.state === 'approval-requested' ||
      part.state === 'output-error' ||
      part.state === 'output-denied',
  );

  if (shouldSuppress) {
    return null;
  }

  const canonical = getCanonicalToolCall(part.toolMetadata);
  const title = canonical
    ? `${canonical.kind}: ${getCanonicalToolArg(canonical)}`
    : rawName;
  const Icon = getToolIcon({ kind: canonical?.kind });
  const stateMeta = getStateMeta({ state: part.state });
  const formattedOutput =
    part.state === 'output-available'
      ? normalizeOutput({ output: part.output })
      : undefined;
  const isApprovalRequested = part.state === 'approval-requested';
  const effectiveOpen = isApprovalRequested ? true : open;

  return (
    <Collapsible
      className={cn(
        'my-2 overflow-hidden rounded-lg border border-border/70 bg-card/60',
        isApprovalRequested && 'border-amber-500/40',
      )}
      onOpenChange={setOpen}
      open={effectiveOpen}
    >
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-accent/40">
        <ChevronRightIcon
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground transition-transform',
            effectiveOpen && 'rotate-90',
          )}
        />
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
          {title}
        </span>
        <Badge className={cn('text-[10px]', stateMeta.className)}>
          {stateMeta.label}
        </Badge>
      </CollapsibleTrigger>

      <CollapsibleContent className="border-t border-border/60 bg-muted/40 px-3 py-2.5 text-xs">
        {part.input !== undefined && (
          <div className="mb-2 last:mb-0">
            <div className="mb-1 text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
              Input
            </div>
            <pre className="max-h-48 overflow-auto rounded-md border border-border/60 bg-background/70 p-2 font-mono text-[11px] whitespace-pre-wrap break-all text-foreground/90">
              {typeof part.input === 'string'
                ? part.input
                : JSON.stringify(part.input, null, 2)}
            </pre>
          </div>
        )}

        {formattedOutput !== undefined && (
          <div className="mb-2 last:mb-0">
            <div className="mb-1 text-[10px] font-medium tracking-wider text-muted-foreground uppercase">
              Output
            </div>
            <pre className="max-h-60 overflow-auto rounded-md border border-border/60 bg-background/70 p-2 font-mono text-[11px] whitespace-pre-wrap break-words text-foreground/90">
              {formattedOutput}
            </pre>
          </div>
        )}

        {part.state === 'output-error' && part.errorText && (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 p-2 font-mono text-[11px] text-destructive">
            {part.errorText}
          </div>
        )}

        {part.state === 'approval-requested' && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2">
            <div className="flex items-center gap-1.5 text-amber-300">
              <ShieldAlertIcon className="size-3.5 shrink-0" />
              <span>Tool approval required</span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                data-approval-id={part.approval.id}
                data-approval-response="approve"
                onClick={() =>
                  addToolApprovalResponse({
                    id: part.approval.id,
                    approved: true,
                  })
                }
                size="xs"
                type="button"
                variant="default"
              >
                <CheckIcon className="size-3" />
                Approve
              </Button>
              <Button
                data-approval-id={part.approval.id}
                data-approval-response="deny"
                onClick={() =>
                  addToolApprovalResponse({
                    id: part.approval.id,
                    approved: false,
                    reason: 'The user denied the tool call.',
                  })
                }
                size="xs"
                type="button"
                variant="destructive"
              >
                <XIcon className="size-3" />
                Deny
              </Button>
            </div>
          </div>
        )}

        {part.state === 'approval-responded' && (
          <div className="mt-2 rounded-md border border-border/60 bg-background/60 px-2.5 py-1.5 text-muted-foreground">
            {part.approval.approved
              ? 'Approved. Waiting for tool execution.'
              : `Denied${part.approval.reason ? `: ${part.approval.reason}` : '.'}`}
          </div>
        )}

        {part.state === 'output-denied' && (
          <div className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-amber-300">
            {part.approval.reason
              ? `Denied: ${part.approval.reason}`
              : 'Tool call was denied.'}
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
