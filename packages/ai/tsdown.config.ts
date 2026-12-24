import { defineConfig, mergeConfig } from 'tsdown';

import { tsdownBaseConfig } from '@vercel/ai-tsdown-config';

function getRuntimeChunkName(moduleId: string): string | undefined {
  const id = moduleId.replace(/\\/g, '/');
  if (id.endsWith('.d.ts')) {
    return undefined;
  }

  const match = id.match(/\/packages\/ai\/src\/(.+)\.ts$/);
  if (!match) {
    return undefined;
  }

  const rel = match[1];
  if (rel === 'index' || rel === 'global' || rel === 'ui/index') {
    return undefined;
  }

  // Isolate Zod-dependent and transport-specific modules into a small set of
  // cohesive chunks so importing zero-Zod helpers never pulls Zod, `dist/index.js`
  // remains a pure import/export barrel, and Node.js ESM module loading stays fast.
  if (
    rel === 'prompt/message' ||
    rel === 'prompt/content-part' ||
    rel === 'types/json-value' ||
    rel === 'types/provider-metadata' ||
    rel === 'util/classic-zod' ||
    rel === 'util/classic-zod-factories'
  ) {
    return 'classic-schemas';
  }
  if (
    rel === 'util/zod' ||
    rel === 'util/zod-mini-factories' ||
    rel === 'util/mini-json-value-schemas' ||
    // Shared by the message chunk and UI validators. Importing ui-runtime
    // from the chunk schema would create a cycle through HttpChatTransport.
    rel === 'util/array-until-first-invalid-element' ||
    rel === 'ui/async-tool-step' ||
    rel === 'types/citation'
  ) {
    return 'zod-mini';
  }
  if (rel === 'ui-message-stream/ui-message-chunks') {
    return 'ui-message-chunks';
  }
  if (rel === 'ui/validate-ui-messages') {
    return 'validate-ui-messages';
  }
  if (rel === 'ui/websocket-chat-transport') {
    return 'websocket-chat-transport';
  }
  // HttpChatTransport must not import ui-runtime: TextStreamChatTransport
  // extends it when that chunk is evaluated.
  if (
    rel === 'ui/default-chat-transport' ||
    rel === 'ui/http-chat-transport' ||
    rel === 'ui/create-ui-api-call-error'
  ) {
    return 'default-chat-transport';
  }
  if (rel.startsWith('realtime/')) {
    return 'realtime';
  }
  if (
    rel === 'ui/ui-messages' ||
    rel === 'ui/convert-file-list-to-file-ui-parts' ||
    rel === 'ui/last-assistant-message-is-complete-with-tool-calls' ||
    rel === 'ui/last-assistant-message-is-complete-with-approval-responses' ||
    rel === 'ui-message-stream/ui-message-stream-headers'
  ) {
    return 'helpers';
  }
  if (
    rel === 'ui/convert-to-model-messages' ||
    rel === 'ui/direct-chat-transport' ||
    rel === 'ui-message-stream/to-ui-message-chunk' ||
    rel === 'ui-message-stream/to-ui-message-stream' ||
    rel === 'model/resolve-model' ||
    rel === 'util/retry-with-exponential-backoff' ||
    rel === 'util/prepare-retries'
  ) {
    return 'core';
  }
  if (
    rel.startsWith('ui/') ||
    rel.startsWith('ui-message-stream/') ||
    rel.startsWith('text-stream/')
  ) {
    return 'ui-runtime';
  }
  if (
    rel.startsWith('middleware/') ||
    rel.startsWith('messages/') ||
    rel.startsWith('model/') ||
    rel.startsWith('error/') ||
    rel.startsWith('util/') ||
    rel.startsWith('logger/') ||
    rel.startsWith('types/') ||
    rel === 'version'
  ) {
    return 'helpers';
  }
  if (rel.startsWith('test/')) {
    return 'test-mocks';
  }

  return 'core';
}

export default defineConfig(
  mergeConfig(tsdownBaseConfig, {
    // One graph keeps the public, internal, test, and ui entrypoints on the
    // same type declarations, so types from `ai` and `ai/ui` stay compatible.
    entry: {
      index: 'src/index.ts',
      'internal/index': 'internal/index.ts',
      'test/index': 'test/index.ts',
      'ui/index': 'ui/index.ts',
    },
    // Keep `dist/index.js` as a pure import/export barrel pointing to split
    // runtime chunks so bundlers (including Turbopack, Webpack, esbuild, and
    // Rolldown) can drop unused modules via `"sideEffects": false` without
    // per-statement `/* @__PURE__ */` annotations.
    inputOptions: {
      preserveEntrySignatures: 'allow-extension',
    },
    outputOptions: {
      codeSplitting: {
        includeDependenciesRecursively: false,
        groups: [
          {
            debugName: 'ai-runtime-chunks',
            name: getRuntimeChunkName,
            test: moduleId => getRuntimeChunkName(moduleId) !== undefined,
          },
        ],
      },
    },
    // `zod/v4/mini` has no runtime or type-level side effects when unused;
    // marking it side-effect-free prevents `tsdown` from emitting a bare
    // `import "zod/v4/mini";` in the bundled declaration chunk.
    treeshake: {
      moduleSideEffects: id => (id === 'zod/v4/mini' ? false : undefined),
    },
    deps: {
      neverBundle: [
        'react',
        'svelte',
        'vue',
        'chai',
        'chai/*',
        'vitest',
        'vitest/*',
        '@vitest/*',
        'vitest/dist/*',
        'vitest/dist/chunks/*',
        'vitest/dist/node/*',
        'vitest/dist/node/chunks/*',
      ],
    },
    define: {
      __PACKAGE_VERSION__: JSON.stringify(
        (await import('./package.json', { with: { type: 'json' } })).default
          .version,
      ),
    },
  }),
);
