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
  "import type { Tool } from './tool';",
  '',
  'type IsAny<T> = 0 extends 1 & T ? true : false;',
  'type AssertNotAny<T extends false> = T;',
  'type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type Expect<T extends true> = T;',
  'type HasExecute<T> = T extends { execute: (...args: any[]) => any } ? true : false;',
  'type InferOutput<T> = T extends Tool<any, infer OUTPUT> ? OUTPUT : never;',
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

  for (const noImplicitAny of [false, true]) {
    it(
      'keeps execute guaranteed with three explicit type arguments (noImplicitAny: ' +
        noImplicitAny +
        ')',
      { timeout: 60_000 },
      async () => {
        const diagnostics = await checkToolTypes({
          noImplicitAny,
          sourceText:
            preamble +
            [
              'const lookup = tool<{ data: string }, string, { userId: string }>({',
              '  inputSchema: z.object({ data: z.string() }),',
              '  contextSchema: z.object({ userId: z.string() }),',
              '  execute: (input, { context }) => input.data + context.userId,',
              '});',
              '',
              'lookup.execute(',
              "  { data: 'hello' },",
              "  { context: { userId: 'fixture' }, toolCallId: 'fixture', messages: [] },",
              ');',
              'const guaranteed: Expect<HasExecute<typeof lookup>> = true;',
              'const output: Expect<Mutual<InferOutput<typeof lookup>, string>> = true;',
              '',
            ].join('\n'),
        });

        expect(diagnostics).toEqual([]);
      },
    );

    it(
      'keeps execute optional without execute and three explicit type arguments (noImplicitAny: ' +
        noImplicitAny +
        ')',
      { timeout: 60_000 },
      async () => {
        const diagnostics = await checkToolTypes({
          noImplicitAny,
          sourceText:
            preamble +
            [
              'const lookup = tool<{ data: string }, string, { userId: string }>({',
              '  inputSchema: z.object({ data: z.string() }),',
              '  contextSchema: z.object({ userId: z.string() }),',
              '  outputSchema: z.string(),',
              '});',
              '',
              'const plain: Expect<',
              '  Mutual<typeof lookup, Tool<{ data: string }, string, { userId: string }>>',
              '> = true;',
              '// @ts-expect-error execute is optional when it is not provided',
              'lookup.execute(',
              "  { data: 'hello' },",
              "  { context: { userId: 'fixture' }, toolCallId: 'fixture', messages: [] },",
              ');',
              '',
            ].join('\n'),
        });

        expect(diagnostics).toEqual([]);
      },
    );

    it(
      'keeps execute guaranteed with two explicit type arguments (noImplicitAny: ' +
        noImplicitAny +
        ')',
      { timeout: 60_000 },
      async () => {
        const diagnostics = await checkToolTypes({
          noImplicitAny,
          sourceText:
            preamble +
            [
              'const lookup = tool<{ data: string }, string>({',
              '  inputSchema: z.object({ data: z.string() }),',
              '  execute: input => input.data,',
              '});',
              '',
              "lookup.execute({ data: 'hello' }, { toolCallId: 'fixture', messages: [], context: {} });",
              'const guaranteed: Expect<HasExecute<typeof lookup>> = true;',
              'const output: Expect<Mutual<InferOutput<typeof lookup>, string>> = true;',
              '',
              'const plain = tool<{ data: string }, string>({',
              '  inputSchema: z.object({ data: z.string() }),',
              '  outputSchema: z.string(),',
              '});',
              'const same: Expect<',
              '  Mutual<typeof plain, Tool<{ data: string }, string, {}>>',
              '> = true;',
              '// @ts-expect-error execute is optional when it is not provided',
              "plain.execute({ data: 'hello' }, { toolCallId: 'fixture', messages: [], context: {} });",
              '',
            ].join('\n'),
        });

        expect(diagnostics).toEqual([]);
      },
    );

    it(
      'keeps execute guaranteed with one explicit type argument (noImplicitAny: ' +
        noImplicitAny +
        ')',
      { timeout: 60_000 },
      async () => {
        const diagnostics = await checkToolTypes({
          noImplicitAny,
          sourceText:
            preamble +
            [
              'const lookup = tool<{ data: string }>({',
              '  inputSchema: z.object({ data: z.string() }),',
              '  execute: input => input.data,',
              '});',
              '',
              "lookup.execute({ data: 'hello' }, { toolCallId: 'fixture', messages: [], context: {} });",
              'const guaranteed: Expect<HasExecute<typeof lookup>> = true;',
              '',
              'const plain = tool<{ data: string }>({',
              '  inputSchema: z.object({ data: z.string() }),',
              '});',
              'const same: Expect<',
              '  Mutual<typeof plain, Tool<{ data: string }, never, {}>>',
              '> = true;',
              '',
            ].join('\n'),
        });

        expect(diagnostics).toEqual([]);
      },
    );
  }

  for (const noImplicitAny of [false, true]) {
    it(
      'keeps the context typed with two explicit type arguments for an input-only tool (noImplicitAny: ' +
        noImplicitAny +
        ')',
      { timeout: 60_000 },
      async () => {
        const diagnostics = await checkToolTypes({
          noImplicitAny,
          sourceText:
            preamble +
            [
              'const lookup = tool<{ data: string }, { userId: string }>({',
              '  inputSchema: z.object({ data: z.string() }),',
              '  contextSchema: z.object({ userId: z.string() }),',
              '  onInputStart: ({ context }) => {',
              '    const userId: string = context.userId;',
              '  },',
              '  onInputDelta: ({ context }) => {',
              '    const userId: string = context.userId;',
              '  },',
              '  onInputAvailable: ({ context }) => {',
              '    const userId: string = context.userId;',
              '  },',
              '});',
              '',
              'const same: Expect<',
              '  Mutual<typeof lookup, Tool<{ data: string }, never, { userId: string }>>',
              '> = true;',
              '',
            ].join('\n'),
        });

        expect(diagnostics).toEqual([]);
      },
    );

    it(
      'keeps the context typed with the older output and context or context-only type arguments (noImplicitAny: ' +
        noImplicitAny +
        ')',
      { timeout: 60_000 },
      async () => {
        const diagnostics = await checkToolTypes({
          noImplicitAny,
          sourceText:
            preamble +
            [
              'const noInput = tool<string, { userId: string }>({',
              '  inputSchema: z.never(),',
              '  outputSchema: z.string(),',
              '  contextSchema: z.object({ userId: z.string() }),',
              '  onInputAvailable: ({ context }) => {',
              '    const userId: string = context.userId;',
              '  },',
              '});',
              'const noInputSame: Expect<',
              '  Mutual<typeof noInput, Tool<never, string, { userId: string }>>',
              '> = true;',
              '',
              'const contextOnly = tool<{ userId: string }>({',
              '  inputSchema: z.never(),',
              '  contextSchema: z.object({ userId: z.string() }),',
              '  onInputAvailable: ({ context }) => {',
              '    const userId: string = context.userId;',
              '  },',
              '});',
              'const contextOnlySame: Expect<',
              '  Mutual<typeof contextOnly, Tool<never, never, { userId: string }>>',
              '> = true;',
              '',
            ].join('\n'),
        });

        expect(diagnostics).toEqual([]);
      },
    );
  }
});
