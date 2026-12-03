export function appendFileSync(): void {}
export function mkdirSync(): void {}
export function readFileSync(): never {
  throw new Error('node:fs is not available in the browser.');
}
export function readFile(): Promise<never> {
  return Promise.reject(
    new Error('node:fs/promises is not available in the browser.'),
  );
}
export function execFile(): never {
  throw new Error('node:child_process is not available in the browser.');
}
export function platform(): string {
  return 'browser';
}
export function homedir(): string {
  return '/workspace';
}
export function tmpdir(): string {
  return '/tmp';
}

export default {
  appendFileSync,
  mkdirSync,
  readFileSync,
  readFile,
  execFile,
  platform,
  homedir,
  tmpdir,
};
