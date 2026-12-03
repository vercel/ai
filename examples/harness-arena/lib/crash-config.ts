export function isCrashEnabled(): boolean {
  const value = process.env.NEXT_PUBLIC_HARNESS_ARENA_ENABLE_CRASH;
  return value === '1' || value === 'true';
}
