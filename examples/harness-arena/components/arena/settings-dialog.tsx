'use client';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  getScenarioOption,
  SCENARIO_OPTIONS,
  type ScenarioId,
} from '@/lib/harness-config';

export function SettingsDialog({
  open,
  onOpenChange,
  scenario,
  onScenarioChange,
  locked,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scenario: ScenarioId;
  onScenarioChange: (scenario: ScenarioId) => void;
  locked: boolean;
}) {
  const activeScenario = getScenarioOption({ id: scenario });

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>
            Configure the global scenario applied to all active harness columns.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <label
            className="text-xs font-medium text-foreground"
            htmlFor="arena-scenario-select"
          >
            Scenario
          </label>
          <Select
            disabled={locked}
            onValueChange={value => onScenarioChange(value as ScenarioId)}
            value={scenario}
          >
            <SelectTrigger className="h-9 w-full" id="arena-scenario-select">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SCENARIO_OPTIONS.map(option => (
                <SelectItem key={option.id} value={option.id}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            {activeScenario.description}
          </p>
          {locked && (
            <p className="text-xs text-amber-400">
              Scenario is locked while a chat is in progress. Start a new chat
              to change it.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
