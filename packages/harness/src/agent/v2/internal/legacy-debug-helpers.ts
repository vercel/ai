import { asArray, getErrorMessage } from '@ai-sdk/provider-utils';
import type { TelemetryOptions } from 'ai';
import { resolveDebugConfig } from '../../internal/resolve-observability';
import type {
  HarnessDebugConfig,
  HarnessDebugLevel,
  HarnessDiagnostic,
  HarnessDiagnosticConsumer,
} from '../../observability/types';
import type { HarnessAgentStreamPart } from './create-stream-writer';

/**
 * Minimal diagnostic reporter for the deprecated `debug` and `onLog` settings.
 */
export type LegacyDiagnosticReporter = (options: {
  /**
   * Diagnostic severity.
   */
  level: HarnessDebugLevel;

  /**
   * Dotted subsystem name (e.g. `harness.drive`, `harness.turn`).
   */
  subsystem: string;

  /**
   * Human-readable diagnostic message.
   */
  message: string;

  /**
   * Session ID that produced the diagnostic.
   */
  sessionId: string;

  /**
   * Optional structured attributes.
   */
  attrs?: Record<string, unknown>;

  /**
   * Optional error payload.
   */
  error?: unknown;
}) => void;

/**
 * Severity rank for filtering `HarnessDiagnostic` events by `debug.level`.
 */
const DIAGNOSTIC_LEVEL_RANK: Readonly<Record<HarnessDebugLevel, number>> = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
  trace: 4,
};

/**
 * Emits deprecation warnings for `debug` / `onLog` when configured and creates
 * a minimal diagnostic sink, or returns `undefined` when no sink is active.
 */
export function createLegacyDiagnosticReporter(options: {
  /**
   * Deprecated `debug` configuration.
   */
  debug?: HarnessDebugConfig;

  /**
   * Deprecated `onLog` callback.
   */
  onLog?: (event: HarnessDiagnostic) => void;

  /**
   * Telemetry options whose integrations may implement `ingestDiagnostic`.
   */
  telemetry?: TelemetryOptions;
}): LegacyDiagnosticReporter | undefined {
  if (options.debug !== undefined) {
    console.warn(
      '[@ai-sdk/harness] HarnessAgent: `debug` is deprecated; use `telemetry` instead.',
    );
  }
  if (options.onLog !== undefined) {
    console.warn(
      '[@ai-sdk/harness] HarnessAgent: `onLog` is deprecated; use `telemetry` instead.',
    );
  }

  const resolved = resolveDebugConfig(options.debug);
  const integrations =
    options.telemetry?.integrations != null
      ? asArray(options.telemetry.integrations)
      : [];
  const diagnosticConsumers = integrations.filter(
    (
      integration,
    ): integration is (typeof integrations)[number] &
      HarnessDiagnosticConsumer =>
      typeof (integration as HarnessDiagnosticConsumer).ingestDiagnostic ===
      'function',
  );
  if (
    !resolved.enabled &&
    options.onLog == null &&
    diagnosticConsumers.length === 0
  ) {
    return undefined;
  }

  const maxRank = DIAGNOSTIC_LEVEL_RANK[resolved.level] ?? 3;
  const subsystems = resolved.subsystems;

  return entry => {
    if (DIAGNOSTIC_LEVEL_RANK[entry.level] > maxRank) return;
    if (
      subsystems != null &&
      !subsystems.some(
        prefix =>
          entry.subsystem === prefix ||
          entry.subsystem.startsWith(`${prefix}.`),
      )
    ) {
      return;
    }

    const formattedError =
      entry.error != null
        ? entry.error instanceof Error
          ? {
              name: entry.error.name,
              message: entry.error.message,
              stack: entry.error.stack,
            }
          : { message: getErrorMessage(entry.error) }
        : undefined;

    const diagnostic: HarnessDiagnostic = {
      level: entry.level,
      message: entry.message,
      subsystem: entry.subsystem,
      kind: 'event',
      sessionId: entry.sessionId,
      timestamp: Date.now(),
      attrs: entry.attrs,
      error: formattedError,
    };

    if (resolved.enabled) {
      try {
        const errorSuffix =
          formattedError != null
            ? ` (${formattedError.name ?? 'Error'}: ${formattedError.message})`
            : '';
        process.stderr.write(
          `[harness:${diagnostic.level}] ${diagnostic.subsystem} ${diagnostic.message}${errorSuffix}\n`,
        );
      } catch {
        // Never let stderr writes break agent execution.
      }
    }

    try {
      options.onLog?.(diagnostic);
    } catch {
      // Isolate consumer callback failures.
    }
    for (const consumer of diagnosticConsumers) {
      try {
        consumer.ingestDiagnostic?.(diagnostic);
      } catch {
        // Isolate diagnostic consumer failures.
      }
    }
  };
}

/**
 * Emits a minimal diagnostic for turn/step boundary stream parts when a legacy
 * diagnostic reporter is active.
 */
export function reportLegacyStreamPartDiagnostic(options: {
  /**
   * Active legacy diagnostic reporter.
   */
  reportDiagnostic: LegacyDiagnosticReporter;

  /**
   * Stream part observed on the drive writer.
   */
  part: HarnessAgentStreamPart;

  /**
   * Session ID owning the drive.
   */
  sessionId: string;

  /**
   * Harness identifier.
   */
  harnessId: string;
}): void {
  const { reportDiagnostic, part, sessionId, harnessId } = options;
  if (part.type === 'start-turn') {
    reportDiagnostic({
      level: 'debug',
      subsystem: 'harness.turn',
      message: 'turn started',
      sessionId,
      attrs: {
        harnessId,
        submissionIds: part.submissionIds,
      },
    });
  } else if (part.type === 'finish-step') {
    reportDiagnostic({
      level: 'debug',
      subsystem: 'harness.step',
      message: 'step finished',
      sessionId,
      attrs: {
        harnessId,
        finishReason: part.finishReason.unified,
      },
    });
  } else if (part.type === 'finish-turn') {
    reportDiagnostic({
      level: 'debug',
      subsystem: 'harness.turn',
      message: 'turn finished',
      sessionId,
      attrs: {
        harnessId,
        finishReason: part.finishReason.unified,
      },
    });
  }
}
