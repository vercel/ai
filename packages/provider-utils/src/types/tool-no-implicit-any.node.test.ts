import { describe, expect, it } from 'vitest';

async function checkToolTypes({
  sourceText,
  noImplicitAny,
}: {
  sourceText: string;
  noImplicitAny: boolean;
}) {
  const [
    { default: path },
    { createFileSystemLayer },
    {
      API,
      ModuleKind,
      ModuleResolutionKind,
      ScriptTarget,
      flattenDiagnosticMessage,
    },
  ] = await Promise.all([
    import('node:path'),
    import('typescript/fs'),
    import('typescript/sync'),
  ]);

  const compilerOptions = {
    module: ModuleKind.ESNext,
    moduleResolution: ModuleResolutionKind.Bundler,
    noEmit: true,
    noImplicitAny,
    skipLibCheck: true,
    strict: true,
    target: ScriptTarget.ES2022,
    types: ['node'],
  };

  const fileName = path.resolve('src/types/tool-no-implicit-any-fixture.ts');
  const api = new API();
  const snapshot = api.createSnapshot({
    fileSystem: createFileSystemLayer([[fileName, sourceText]]),
    createPrograms: [{ rootFiles: [fileName], compilerOptions }],
  });

  try {
    const program = snapshot.operation.createdPrograms[0];
    return [
      ...program.getGlobalDiagnostics(),
      ...program.getProgramDiagnostics(),
      ...program.getSyntacticDiagnostics(),
      ...program.getSemanticDiagnostics(),
    ].map(
      diagnostic =>
        'TS' +
        diagnostic.code +
        ': ' +
        flattenDiagnosticMessage(diagnostic, '\n'),
    );
  } finally {
    snapshot.dispose();
  }
}

const preamble = [
  "import { tool } from './tool';",
  "import { z } from 'zod/v4';",
  '',
  'type IsAny<T> = 0 extends 1 & T ? true : false;',
  'type AssertNotAny<T extends false> = T;',
  'type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type Expect<T extends true> = T;',
  '',
].join('\n');

describe('tool() inference with noImplicitAny disabled', () => {
  for (const noImplicitAny of [false, true]) {
    it(
      'infers the execute input from inputSchema (noImplicitAny: ' +
        noImplicitAny +
        ')',
      { timeout: 60_000 },
      async () => {
        const diagnostics = await checkToolTypes({
          noImplicitAny,
          sourceText:
            preamble +
            [
              'tool({',
              '  inputSchema: z.object({ data: z.string() }),',
              '  execute: async args => {',
              '    const notAny: AssertNotAny<IsAny<typeof args>> = false;',
              '    const inferred: Expect<Mutual<typeof args, { data: string }>> = true;',
              '    return args.data;',
              '  },',
              '});',
              '',
            ].join('\n'),
        });

        expect(diagnostics).toEqual([]);
      },
    );

    it(
      'infers execute input and context with a contextSchema (noImplicitAny: ' +
        noImplicitAny +
        ')',
      { timeout: 60_000 },
      async () => {
        const diagnostics = await checkToolTypes({
          noImplicitAny,
          sourceText:
            preamble +
            [
              'tool({',
              '  inputSchema: z.object({ data: z.string() }),',
              '  contextSchema: z.object({ userId: z.string() }),',
              '  execute: async (args, { context }) => {',
              '    const argsNotAny: AssertNotAny<IsAny<typeof args>> = false;',
              '    const contextNotAny: AssertNotAny<IsAny<typeof context>> = false;',
              '    const inferredArgs: Expect<Mutual<typeof args, { data: string }>> = true;',
              '    const inferredContext: Expect<',
              '      Mutual<typeof context, { userId: string }>',
              '    > = true;',
              '    return args.data + context.userId;',
              '  },',
              '});',
              '',
            ].join('\n'),
        });

        expect(diagnostics).toEqual([]);
      },
    );
  }
});
