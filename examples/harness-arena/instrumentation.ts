const telemetryGlobal = globalThis as typeof globalThis & {
  __harnessArenaTelemetryRegistered?: boolean;
};

function isTelemetryEnabled(): boolean {
  return Boolean(
    process.env.VERCEL ||
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT ||
    process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT,
  );
}

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (!isTelemetryEnabled()) return;
  if (telemetryGlobal.__harnessArenaTelemetryRegistered) return;
  telemetryGlobal.__harnessArenaTelemetryRegistered = true;

  const [{ registerTelemetry }, { createAgentRun }, { aiSdkTelemetry }] =
    await Promise.all([
      import('ai'),
      import('@vercel/agent-runs'),
      import('@vercel/agent-runs/ai-sdk'),
    ]);

  const run = createAgentRun({});
  registerTelemetry(
    aiSdkTelemetry(run, {
      turn: {
        capture: {
          emit: true,
          recordInputs: true,
          recordOutputs: true,
        },
      },
    }),
  );
}
