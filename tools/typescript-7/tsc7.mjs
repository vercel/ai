#!/usr/bin/env node
// Runs TypeScript 7's `tsc`. Its package's binary is also called `tsc`, which
// would clash with TypeScript 6 (still used for builds), so it's exposed as `tsc7`.
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const packageDir = dirname(require.resolve('typescript/package.json'));
await import(pathToFileURL(join(packageDir, 'bin', 'tsc')).href);
