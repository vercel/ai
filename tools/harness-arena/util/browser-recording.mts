import { resolve } from 'node:path';

export type RunBrowserCommand = (
  args: string[],
  options?: { input?: string },
) => string;

export type BrowserRecording = {
  start: () => void;
  stop: () => void;
};

function parseRecordingPath(): string | undefined {
  const args = process.argv.slice(2);
  const index = args.indexOf('--record');
  if (index === -1) return undefined;
  const path = args[index + 1];
  return resolve(
    path == null || path.startsWith('--') ? 'recording.mp4' : path,
  );
}

export function createBrowserRecording({
  runBrowserCommand,
  log,
}: {
  runBrowserCommand: RunBrowserCommand;
  log: (message: string) => void;
}): BrowserRecording {
  const path = parseRecordingPath();
  let active = false;

  return {
    start() {
      if (path == null) return;
      runBrowserCommand(['record', 'start', path]);
      active = true;
      log(`Recording the browser session to ${path}.`);
    },
    stop() {
      if (!active) return;
      active = false;
      try {
        runBrowserCommand(['record', 'stop']);
        log(`Saved the recording of the browser session to ${path}.`);
      } catch (error) {
        log(
          `Could not save the recording of the browser session: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
  };
}
