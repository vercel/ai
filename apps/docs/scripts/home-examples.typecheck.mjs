// Displayed code is stored as strings, so the normal app type check cannot
// validate it. Check every selectable example against the workspace SDK.
// Run from the repository root: pnpm --filter ai-sdk-docs exec node scripts/home-examples.typecheck.mjs
import { fileURLToPath } from 'node:url';
import { createFileSystemLayer } from 'typescript/fs';
import {
  API,
  JsxEmit,
  ModuleKind,
  ModuleResolutionKind,
  ScriptTarget,
  formatDiagnosticsWithColorAndContext,
} from 'typescript/sync';
import { CORE_EXAMPLES, providersFor } from '../lib/home/code-examples.ts';
import { UI_EXAMPLES } from '../lib/home/ui-examples.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const files = new Map();
for (const example of CORE_EXAMPLES) {
  for (const mode of ['gateway', 'provider', 'custom']) {
    for (const provider of providersFor(example.kind, mode)) {
      files.set(`${root}packages/ai/src/home-check-${example.filename}-${provider}-${mode}.ts`, example.getCode(provider, mode));
    }
  }
}
for (const example of UI_EXAMPLES) {
  files.set(`${root}packages/ai/src/home-check-${example.filename}`, example.getCode('openai', 'gateway'));
}

const options = {
  target: ScriptTarget.ESNext,
  module: ModuleKind.ESNext,
  moduleResolution: ModuleResolutionKind.Bundler,
  jsx: JsxEmit.ReactJSX,
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  esModuleInterop: true,
  typeRoots: [`${root}packages/ai/node_modules/@types`],
  types: ['node'],
  pathsBasePath: root,
  paths: {
    ai: ['packages/ai/src/index.ts'],
    '@ai-sdk/*': ['packages/*/src/index.ts'],
    react: ['apps/docs/node_modules/@types/react/index.d.ts'],
    'react/jsx-runtime': ['apps/docs/node_modules/@types/react/jsx-runtime.d.ts'],
  },
};

// The compiler sees virtual files beside the SDK, where zod and Node types
// resolve normally. No generated source or test build is written to the repo.
const api = new API({ cwd: root });
let diagnosticCount = 0;
try {
  const snapshot = api.createSnapshot({
    fileSystem: createFileSystemLayer([...files.entries()]),
    createPrograms: [
      {
        rootFiles: [...files.keys()],
        compilerOptions: options,
      },
    ],
  });
  try {
    const program = snapshot.operation.createdPrograms[0];
    const fileNames = [...files.keys()];
    const diagnostics = [
      ...program.getSyntacticDiagnostics(fileNames),
      ...program.getSemanticDiagnostics(fileNames),
    ];
    diagnosticCount = diagnostics.length;
    if (diagnostics.length) {
      console.error(formatDiagnosticsWithColorAndContext(diagnostics, api));
    }
  } finally {
    snapshot.dispose();
  }
} finally {
  api.close();
}
console.log(`Checked ${files.size} displayed examples; ${diagnosticCount} diagnostics`);
process.exitCode = diagnosticCount ? 1 : 0;
