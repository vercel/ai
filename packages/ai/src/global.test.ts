import { describe, expect, it } from 'vitest';

const isEdgeRuntime =
  (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime !== undefined;

describe.skipIf(isEdgeRuntime)('global declaration compatibility', () => {
  it.each(
    [[], ['v7'], ['v6'], ['v5'], ['v5', 'v6']].map(versions => ({ versions })),
  )(
    'type-checks alongside patched versions $versions',
    // Loading TypeScript and checking declarations can exceed the default 5s on CI.
    { timeout: 30_000 },
    async ({ versions }) => {
      const [
        { readFile },
        { default: path },
        { isImportDeclaration },
        { createFileSystemWithLib },
        { API, ScriptTarget, flattenDiagnosticMessage },
      ] = await Promise.all([
        import('node:fs/promises'),
        import('node:path'),
        import('typescript/ast/is'),
        import('typescript/fs'),
        import('typescript/sync'),
      ]);
      const api = new API();
      let diagnostics: string[] = [];

      try {
        const globalSource = await readFile(
          new URL('./global.ts', import.meta.url),
          'utf8',
        );
        const retained = api.createSourceFile('global.ts', globalSource);
        let declarations: string;
        try {
          // Check the actual global declarations with small, distinct model types.
          // This isolates declaration merging from unrelated SDK implementation code.
          declarations = retained.sourceFile.statements
            .filter(statement => !isImportDeclaration(statement))
            .map(statement =>
              globalSource.slice(
                statement.getStart(retained.sourceFile),
                statement.end,
              ),
            )
            .join('\n');
        } finally {
          retained.dispose();
        }
        const currentTypes = `
export {};
type ProviderV2 = { specificationVersion: 'v2' };
type ProviderV3 = { specificationVersion: 'v3' };
type ProviderV4 = { specificationVersion: 'v4' };
type LogWarningsFunction = (options: {
  warnings: Array<{ type: 'other'; message: string }>;
  provider?: string;
  model?: string;
}) => void;
type Telemetry = { onEnd?: (event: { version: 'v7' }) => void };
`;
        const files = new Map<string, string>([
          [path.resolve('test/v7-globals.d.ts'), currentTypes + declarations],
        ]);

        for (const [index, version] of versions.entries()) {
          const isV5 = version === 'v5';
          files.set(
            path.resolve(`test/other-${index}-globals.d.ts`),
            version === 'v7'
              ? currentTypes.replace(
                  "type ProviderV4 = { specificationVersion: 'v4' };",
                  "type ProviderV4 = { specificationVersion: 'v4'; copy?: true };",
                ) + declarations
              : `
export {};
declare const key: unique symbol;
type Warning = { type: 'other'; message: string };
declare global {
  interface AISDKGlobalTypes {
    [key]: {
      provider: { specificationVersion: '${isV5 ? 'v2' : 'v3'}' };
      logWarnings: ${isV5 ? '(warnings: Warning[]) => void' : '(options: { warnings: Warning[]; provider?: string; model?: string }) => void'};
      telemetry: ${isV5 ? 'never' : "{ onEnd?: (event: { version: 'v6' }) => void }"};
    };
  }
  var AI_SDK_DEFAULT_PROVIDER: AISDKGlobalTypes[keyof AISDKGlobalTypes]['provider'] | undefined;
  var AI_SDK_LOG_WARNINGS: AISDKGlobalTypes[keyof AISDKGlobalTypes]['logWarnings'] | undefined | false;
  ${isV5 ? '' : "var AI_SDK_TELEMETRY_INTEGRATIONS: Array<AISDKGlobalTypes[keyof AISDKGlobalTypes]['telemetry']> | undefined;"}
}
`,
          );
        }

        files.set(
          path.resolve('test/global-assignments.ts'),
          `
globalThis.AI_SDK_DEFAULT_PROVIDER = { specificationVersion: 'v4' };
// @ts-expect-error Invalid providers remain rejected.
globalThis.AI_SDK_DEFAULT_PROVIDER = { specificationVersion: 'invalid' };
const logger = (options: { warnings: Array<{ type: 'other'; message: string }> }) => {};
globalThis.AI_SDK_LOG_WARNINGS = logger;
globalThis.AI_SDK_LOG_WARNINGS = false;
// @ts-expect-error Only callbacks, false, or undefined are accepted.
globalThis.AI_SDK_LOG_WARNINGS = true;
globalThis.AI_SDK_TELEMETRY_INTEGRATIONS = [{ onEnd: (event: { version: 'v7' }) => {} }];
// @ts-expect-error Invalid telemetry remains rejected.
globalThis.AI_SDK_TELEMETRY_INTEGRATIONS = [false];
${versions.includes('v5') ? "globalThis.AI_SDK_LOG_WARNINGS = (warnings: Array<{ type: 'other'; message: string }>) => {};" : ''}
${
  versions.length === 0
    ? `
globalThis.AI_SDK_LOG_WARNINGS = ({ warnings, provider, model }) => {
  const message: string = warnings[0].message;
  // @ts-expect-error Warning options retain their contextual types.
  const invalid: number = warnings[0].message;
};
`
    : ''
}
`,
        );

        const snapshot = api.createSnapshot({
          fileSystem: createFileSystemWithLib([...files.entries()]),
          createPrograms: [
            {
              rootFiles: [...files.keys()],
              compilerOptions: {
                noEmit: true,
                skipLibCheck: false,
                strict: true,
                target: ScriptTarget.ES2022,
                types: [],
              },
            },
          ],
        });
        try {
          const program = snapshot.operation.createdPrograms[0];
          diagnostics = [
            ...program.getGlobalDiagnostics(),
            ...program.getProgramDiagnostics(),
            ...program.getSyntacticDiagnostics(),
            ...program.getSemanticDiagnostics(),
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
    },
  );
});
