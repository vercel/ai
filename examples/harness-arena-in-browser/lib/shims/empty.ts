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
export function chmod(): Promise<never> {
  return Promise.reject(
    new Error('node:fs/promises is not available in the browser.'),
  );
}
export function mkdir(): Promise<never> {
  return Promise.reject(
    new Error('node:fs/promises is not available in the browser.'),
  );
}
export function realpath(): Promise<never> {
  return Promise.reject(
    new Error('node:fs/promises is not available in the browser.'),
  );
}
export function rename(): Promise<never> {
  return Promise.reject(
    new Error('node:fs/promises is not available in the browser.'),
  );
}
export function unlink(): Promise<never> {
  return Promise.reject(
    new Error('node:fs/promises is not available in the browser.'),
  );
}
export function writeFile(): Promise<never> {
  return Promise.reject(
    new Error('node:fs/promises is not available in the browser.'),
  );
}
export function execFile(): never {
  throw new Error('node:child_process is not available in the browser.');
}
export function spawn(): never {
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
  chmod,
  mkdir,
  realpath,
  rename,
  unlink,
  writeFile,
  execFile,
  spawn,
  platform,
  homedir,
  tmpdir,
};
