'use client';

import { ArenaHeader } from '@/components/arena/arena-header';
import {
  HarnessColumn,
  type ColumnController,
} from '@/components/arena/harness-column';
import { SettingsDialog } from '@/components/arena/settings-dialog';
import {
  SharedComposer,
  type ComposerColumnStatus,
} from '@/components/arena/shared-composer';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  MAX_COLUMNS,
  MIN_COLUMNS,
  pickNextHarness,
  type HarnessId,
  type ScenarioId,
} from '@/lib/harness-config';
import {
  clearStoredAgentSession,
  readStoredAgentSession,
} from '@/lib/stored-agent-session';
import {
  createInitialArenaState,
  readStoredArenaState,
  writeStoredArenaState,
  type StoredArenaState,
} from '@/lib/stored-arena-state';
import { clearStoredChatState } from '@/lib/stored-chat-state';
import type { WorldName } from '@/lib/world';
import type { FileUIPart, TextUIPart } from 'ai';
import { PlusIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

export function HarnessArena({ worldName }: { worldName: WorldName }) {
  const [arenaState, setArenaState] = useState<StoredArenaState | undefined>(
    undefined,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [columnStatuses, setColumnStatuses] = useState<
    Record<string, ComposerColumnStatus>
  >({});
  const controllersRef = useRef<Map<string, ColumnController>>(new Map());

  useEffect(() => {
    setArenaState(readStoredArenaState() ?? createInitialArenaState());
  }, []);

  useEffect(() => {
    if (arenaState == null) return;
    writeStoredArenaState({ state: arenaState });
  }, [arenaState]);

  const handleRegisterController = useCallback(
    (columnId: string, controller: ColumnController | undefined) => {
      if (controller == null) {
        controllersRef.current.delete(columnId);
      } else {
        controllersRef.current.set(columnId, controller);
      }
    },
    [],
  );

  const handleStatusChange = useCallback(
    (columnId: string, status: ComposerColumnStatus) => {
      setColumnStatuses(current => {
        const previous = current[columnId];
        if (
          previous != null &&
          previous.isTurnActive === status.isTurnActive &&
          previous.isStreaming === status.isStreaming &&
          previous.hasPendingApproval === status.hasPendingApproval
        ) {
          return current;
        }
        return { ...current, [columnId]: status };
      });
    },
    [],
  );

  if (arenaState == null) {
    return <div className="min-h-dvh bg-background" />;
  }

  const { scenario, hasStarted, columns, selectedColumnIds } = arenaState;
  const canAddColumn = !hasStarted && columns.length < MAX_COLUMNS;

  function getTargetColumns() {
    if (!hasStarted || columns.length === 1) {
      return columns;
    }
    return columns.filter(column => selectedColumnIds.includes(column.id));
  }

  function handleAddColumn() {
    if (!canAddColumn) return;
    const nextHarness = pickNextHarness({
      existingHarnesses: columns.map(column => column.harness),
    });
    const nextColumn = {
      id: crypto.randomUUID(),
      chatId: crypto.randomUUID(),
      harness: nextHarness,
    };
    setArenaState(current => {
      if (current == null || current.columns.length >= MAX_COLUMNS) {
        return current;
      }
      return {
        ...current,
        columns: [...current.columns, nextColumn],
        selectedColumnIds: [...current.selectedColumnIds, nextColumn.id],
      };
    });
  }

  function handleRemoveColumn(columnId: string) {
    if (hasStarted || columns.length <= MIN_COLUMNS) return;
    const removed = columns.find(column => column.id === columnId);
    if (removed != null) {
      clearStoredAgentSession({ chatId: removed.chatId });
      clearStoredChatState({ chatId: removed.chatId });
    }
    setColumnStatuses(current => {
      const next = { ...current };
      delete next[columnId];
      return next;
    });
    setArenaState(current => {
      if (current == null || current.columns.length <= MIN_COLUMNS) {
        return current;
      }
      const nextColumns = current.columns.filter(
        column => column.id !== columnId,
      );
      const nextSelected = current.selectedColumnIds.filter(
        id => id !== columnId,
      );
      return {
        ...current,
        columns: nextColumns,
        selectedColumnIds:
          nextSelected.length > 0
            ? nextSelected
            : nextColumns.map(column => column.id),
      };
    });
  }

  function handleChangeHarness(columnId: string, harness: HarnessId) {
    if (hasStarted) return;
    const target = columns.find(column => column.id === columnId);
    if (target != null) {
      clearStoredAgentSession({ chatId: target.chatId });
      clearStoredChatState({ chatId: target.chatId });
    }
    setArenaState(current => {
      if (current == null) return current;
      return {
        ...current,
        columns: current.columns.map(column =>
          column.id === columnId
            ? { ...column, harness, chatId: crypto.randomUUID() }
            : column,
        ),
      };
    });
  }

  function handleChangeScenario(nextScenario: ScenarioId) {
    if (hasStarted) return;
    for (const column of columns) {
      clearStoredAgentSession({ chatId: column.chatId });
      clearStoredChatState({ chatId: column.chatId });
    }
    setArenaState(current => {
      if (current == null) return current;
      return {
        ...current,
        scenario: nextScenario,
        columns: current.columns.map(column => ({
          ...column,
          chatId: crypto.randomUUID(),
        })),
      };
    });
  }

  function handleNewChat() {
    for (const column of columns) {
      clearStoredAgentSession({ chatId: column.chatId });
      clearStoredChatState({ chatId: column.chatId });
    }
    setColumnStatuses({});
    setArenaState(current => {
      if (current == null) return current;
      const nextColumns = current.columns.map(column => ({
        ...column,
        chatId: crypto.randomUUID(),
      }));
      return {
        ...current,
        hasStarted: false,
        columns: nextColumns,
        selectedColumnIds: nextColumns.map(column => column.id),
      };
    });
  }

  function handleToggleColumn(columnId: string) {
    setArenaState(current => {
      if (current == null) return current;
      const exists = current.selectedColumnIds.includes(columnId);
      const nextSelected = exists
        ? current.selectedColumnIds.filter(id => id !== columnId)
        : [...current.selectedColumnIds, columnId];
      return {
        ...current,
        selectedColumnIds: nextSelected,
      };
    });
  }

  async function handleSend({
    parts,
  }: {
    parts: Array<TextUIPart | FileUIPart>;
  }) {
    const targets = getTargetColumns();
    if (targets.length === 0) return;
    if (!hasStarted) {
      setArenaState(current =>
        current == null
          ? current
          : {
              ...current,
              hasStarted: true,
              selectedColumnIds: current.columns.map(column => column.id),
            },
      );
    }
    await Promise.all(
      targets.map(column =>
        controllersRef.current.get(column.id)?.sendPrompt({ parts }),
      ),
    );
  }

  async function handleSteer({
    parts,
  }: {
    parts: Array<TextUIPart | FileUIPart>;
  }) {
    const targets = getTargetColumns();
    if (targets.length === 0) return;
    await Promise.all(
      targets.map(column =>
        controllersRef.current.get(column.id)?.steerTurn({ parts }),
      ),
    );
  }

  async function handleQueue({
    parts,
  }: {
    parts: Array<TextUIPart | FileUIPart>;
  }) {
    const targets = getTargetColumns();
    if (targets.length === 0) return;
    await Promise.all(
      targets.map(column => {
        const controller = controllersRef.current.get(column.id);
        if (controller == null) return;
        const status = columnStatuses[column.id];
        if (status?.isTurnActive) {
          return controller.queuePrompt({ parts });
        }
        return controller.sendPrompt({ parts });
      }),
    );
  }

  async function handleCrash() {
    const targets = columns
      .map(column => {
        const stored = readStoredAgentSession({ chatId: column.chatId });
        if (stored == null) return;
        return {
          harness: column.harness,
          scenario,
          runId: stored.runId,
        };
      })
      .filter((target): target is NonNullable<typeof target> => target != null);

    try {
      await fetch('/api/crash', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targets }),
      });
    } catch {
      /*
       * A successful crash kills the server process before it can send a
       * response, so a network error is expected here.
       */
    }
  }

  return (
    <TooltipProvider>
      <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
        <ArenaHeader
          onCrash={handleCrash}
          onNewChat={handleNewChat}
          onOpenSettings={() => setSettingsOpen(true)}
          scenario={scenario}
          worldName={worldName}
        />

        <main className="flex min-h-0 flex-1 items-stretch overflow-x-auto pt-16">
          {columns.map((column, index) => (
            <HarnessColumn
              canRemove={columns.length > MIN_COLUMNS}
              chatId={column.chatId}
              columnId={column.id}
              harness={column.harness}
              index={index}
              key={column.chatId}
              locked={hasStarted}
              onChangeHarness={nextHarness =>
                handleChangeHarness(column.id, nextHarness)
              }
              onRegisterController={handleRegisterController}
              onRemove={() => handleRemoveColumn(column.id)}
              onStatusChange={handleStatusChange}
              scenario={scenario}
            />
          ))}

          <aside className="flex w-14 shrink-0 items-center justify-center border-l border-border/60 bg-card/15">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  aria-label="Add harness column"
                  disabled={!canAddColumn}
                  onClick={handleAddColumn}
                  size="icon-sm"
                  type="button"
                  variant="outline"
                >
                  <PlusIcon className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="left">
                {hasStarted
                  ? 'Start a new chat to add columns'
                  : columns.length >= MAX_COLUMNS
                    ? `Maximum ${MAX_COLUMNS} columns reached`
                    : 'Add harness column'}
              </TooltipContent>
            </Tooltip>
          </aside>
        </main>

        <SharedComposer
          columnStatuses={columnStatuses}
          columns={columns}
          hasStarted={hasStarted}
          onQueue={handleQueue}
          onSend={handleSend}
          onSteer={handleSteer}
          onToggleColumn={handleToggleColumn}
          selectedColumnIds={selectedColumnIds}
        />

        <SettingsDialog
          locked={hasStarted}
          onOpenChange={setSettingsOpen}
          onScenarioChange={handleChangeScenario}
          open={settingsOpen}
          scenario={scenario}
        />
      </div>
    </TooltipProvider>
  );
}
