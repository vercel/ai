'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { isCrashEnabled } from '@/lib/crash-config';
import { getScenarioOption, type ScenarioId } from '@/lib/harness-config';
import type { WorldName } from '@/lib/world';
import {
  Rows3Icon,
  SettingsIcon,
  SquarePenIcon,
  ZapOffIcon,
} from 'lucide-react';

export function ArenaHeader({
  scenario,
  worldName,
  onNewChat,
  onOpenSettings,
  onCrash,
}: {
  scenario: ScenarioId;
  worldName: WorldName;
  onNewChat: () => void;
  onOpenSettings: () => void;
  onCrash?: () => void;
}) {
  const scenarioOption = getScenarioOption({ id: scenario });
  const crashEnabled = isCrashEnabled();
  const worldLabel = worldName === 'vercel' ? 'Vercel' : 'local';

  return (
    <header className="fixed inset-x-0 top-0 z-30 flex h-16 items-center justify-between border-b border-border/70 bg-background/90 px-4 backdrop-blur-xl">
      <div className="flex min-w-0 flex-col justify-center gap-0.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex items-center gap-2">
            <Rows3Icon className="size-4 text-foreground" />
            <h1 className="text-base font-semibold tracking-tight text-foreground">
              Harness Arena
            </h1>
          </div>
          <Badge className="text-xs" variant="secondary">
            {scenarioOption.label}
          </Badge>
        </div>
        <p className="truncate text-sm text-muted-foreground">
          Compare durable harnesses on a {worldLabel} world, operating on a
          Vercel Sandbox.
        </p>
      </div>

      <div className="flex items-center gap-1.5">
        {crashEnabled && onCrash != null && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                aria-label="Crash"
                onClick={onCrash}
                size="icon-sm"
                type="button"
                variant="destructive"
              >
                <ZapOffIcon className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Force-crash server</TooltipContent>
          </Tooltip>
        )}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              aria-label="New chat"
              onClick={onNewChat}
              size="icon-sm"
              type="button"
              variant="outline"
            >
              <SquarePenIcon className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">New chat</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              aria-label="Settings"
              onClick={onOpenSettings}
              size="icon-sm"
              type="button"
              variant="outline"
            >
              <SettingsIcon className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Settings</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
}
