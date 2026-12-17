export type ReplaySnapshot = { restore(): unknown };

// Producers register by identity so consumers never inspect arbitrary values.
// Capture at enqueue time to include edits. The scope is unique to one replay
// buffer, allowing snapshots in that buffer to share storage.
export const replaySources = new WeakMap<
  object,
  { capture(scope: object): ReplaySnapshot | undefined }
>();
