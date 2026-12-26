import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import {
  gatewayModelDefinitions,
  getGatewayModelEntry,
  type GatewayModelRowSpec,
} from './gateway-model-catalog';

const isEdgeRuntime =
  (globalThis as { EdgeRuntime?: unknown }).EdgeRuntime !== undefined;

// GatewayModelOptions mirrors the catalog rules in types. Resolve it for every
// model and compare the result with the catalog. Routers advertise no options in
// the catalog but keep the open `gateway` options in types, like unlisted IDs.
it.skipIf(isEdgeRuntime)(
  'matches the namespaces and gateway options of every catalog model',
  { timeout: 30_000 },
  async () => {
    const [
      { isTypeAliasDeclaration },
      { createFileSystemLayer },
      {
        API,
        ModuleResolutionKind,
        isStringLiteralType,
        isTypeReference,
        isUnionType,
      },
    ] = await Promise.all([
      import('typescript/ast/is'),
      import('typescript/fs'),
      import('typescript/sync'),
    ]);
    const models = (
      Object.entries(gatewayModelDefinitions) as Array<
        [string, Readonly<Record<string, GatewayModelRowSpec>>]
      >
    ).flatMap(([type, rows]) =>
      Object.keys(rows)
        .filter(id => rows[id].router !== true)
        .map(id => ({ type, id })),
    );
    const fileName = resolve(import.meta.dirname, 'resolved-model-options.ts');
    const source = [
      `import type { GatewayModelOptions } from './gateway-model-options';`,
      `type Keys<T> = keyof { [K in keyof T as string extends K ? never : K]: 0 };`,
      ...models.map(({ type, id }, index) => {
        const options = `GatewayModelOptions<'${type}', '${id}'>`;
        return `export type Model${index} = [Keys<${options}>, Keys<NonNullable<${options}['gateway']>>];`;
      }),
    ].join('\n');

    const api = new API();
    let resolved: Array<Array<Array<string | undefined>>>;
    try {
      const snapshot = api.createSnapshot({
        fileSystem: createFileSystemLayer([[fileName, source]]),
        createPrograms: [
          {
            rootFiles: [fileName],
            compilerOptions: {
              moduleResolution: ModuleResolutionKind.Bundler,
              skipLibCheck: true,
              strict: true,
              types: [],
            },
          },
        ],
      });
      try {
        const program = snapshot.operation.createdPrograms[0];
        const checker = program.getProject().checker;
        resolved = program
          .getSourceFile(fileName)!
          .statements.filter(isTypeAliasDeclaration)
          .slice(1)
          .map(statement => {
            const tupleType = checker.getTypeAtLocation(statement.name);
            return (
              isTypeReference(tupleType)
                ? checker.getTypeArguments(tupleType)
                : []
            ).map(keys =>
              (isUnionType(keys) ? keys.getTypes() : [keys])
                .map(key => (isStringLiteralType(key) ? key.value : undefined))
                .sort(),
            );
          });
      } finally {
        snapshot.dispose();
      }
    } finally {
      api.close();
    }

    expect(
      Object.fromEntries(models.map(({ id }, index) => [id, resolved[index]])),
    ).toEqual(
      Object.fromEntries(
        models.map(({ id }) => {
          const { providerOptions } = getGatewayModelEntry(id)!;
          return [
            id,
            [
              Object.keys(providerOptions).sort(),
              Object.keys(providerOptions.gateway)
                .filter(key => providerOptions.gateway[key] !== false)
                .sort(),
            ],
          ];
        }),
      ),
    );
  },
);
