import { readFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';

const CORE_IMPORT_TYPE = 'import("@ai-sdk/provider-utils-core")';
const PUBLIC_IMPORT_TYPE = 'import("@ai-sdk/provider-utils")';

const cwd = process.cwd();
const deps =
  JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')).dependencies ??
  {};
const aliasProviderUtilsCore =
  Boolean(deps['@ai-sdk/provider-utils']) &&
  !deps['@ai-sdk/provider-utils-core'];

/*
 * TypeScript's declaration emitter can synthesize `import("@ai-sdk/provider-utils-core").*`
 * for inferred types re-exported by `@ai-sdk/provider-utils`. For packages that only depend
 * on `@ai-sdk/provider-utils`, tsdown would otherwise inline `@ai-sdk/provider-utils-core`
 * and emit a duplicate nominal `schemaSymbol`.
 */
const dtsProviderUtilsReexportPlugin = {
  name: 'ai-sdk:dts-provider-utils-reexport',
  transform: {
    order: 'pre' as const,
    filter: { id: /\.d\.[cm]?ts$/ },
    handler(code: string, id: string) {
      if (!code.includes(CORE_IMPORT_TYPE)) return null;
      const rel = relative(cwd, id);
      if (
        rel.startsWith('..') ||
        isAbsolute(rel) ||
        rel.includes('node_modules')
      ) {
        return null;
      }
      return {
        code: code.replaceAll(CORE_IMPORT_TYPE, PUBLIC_IMPORT_TYPE),
        map: null,
      };
    },
  },
};

export const tsdownBaseConfig = {
  target: 'es2022' as const,
  /*
   * Package tsconfigs emit declarations only so type checks cannot overwrite
   * runtime bundles. Builds override that setting; the declaration plugin
   * explicitly requests declaration-only output through the TypeScript API.
   */
  dts: {
    compilerOptions: {
      emitDeclarationOnly: false,
    },
  },
  sourcemap: true,
  fixedExtension: false,
  plugins: aliasProviderUtilsCore ? [dtsProviderUtilsReexportPlugin] : [],
};
