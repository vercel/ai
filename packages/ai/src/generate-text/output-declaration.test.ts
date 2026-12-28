import { describe, expect, it } from 'vitest';

const isEdgeRuntime =
  (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime !== undefined;

describe.skipIf(isEdgeRuntime)('Output declaration emit', () => {
  it(
    'emits declarations for exported values with inferred output types',
    // Loading TypeScript and checking declarations can exceed the default 5s on CI.
    { timeout: 30_000 },
    async () => {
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
        declaration: true,
        emitDeclarationOnly: true,
        module: ModuleKind.ESNext,
        moduleResolution: ModuleResolutionKind.Bundler,
        skipLibCheck: true,
        strict: true,
        target: ScriptTarget.ES2022,
        types: [],
      };
      const fileName = path.resolve('test/exported-output.ts');
      const sourceText = `
import { Output, type Prompt } from 'ai';

export const aiUtils = {
  acceptPrompt: (prompt: Prompt) => prompt,
  textOutput: Output.text(),
};
`;
      const api = new API();
      let diagnostics: string[] = [];
      let declaration = '';

      try {
        const snapshot = api.createSnapshot({
          fileSystem: createFileSystemLayer([[fileName, sourceText]]),
          createPrograms: [
            {
              rootFiles: [fileName],
              compilerOptions,
            },
          ],
        });
        try {
          const program = snapshot.operation.createdPrograms[0];
          const emitResult = program.emitToString();
          declaration =
            [...emitResult.outputFiles.entries()].find(([outputFileName]) =>
              outputFileName.endsWith('.d.ts'),
            )?.[1].text ?? '';
          diagnostics = [
            ...program.getGlobalDiagnostics(),
            ...program.getProgramDiagnostics(),
            ...program.getSyntacticDiagnostics(),
            ...program.getSemanticDiagnostics(),
            ...emitResult.diagnostics,
          ].map(
            diagnostic =>
              `TS${diagnostic.code}: ${flattenDiagnosticMessage(
                diagnostic,
                '\n',
              )}`,
          );
        } finally {
          snapshot.dispose();
        }
      } finally {
        api.close();
      }

      expect(diagnostics).toEqual([]);
      expect(declaration).toContain('export declare const aiUtils');
      expect(declaration).toContain('textOutput:');
    },
  );
});
