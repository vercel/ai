import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { SyntaxKind } from 'typescript/ast';
import {
  isCallExpression,
  isExportDeclaration,
  isImportDeclaration,
} from 'typescript/ast/is';
import {
  API,
  DiagnosticCategory,
  ModuleKind,
  ScriptTarget,
  flattenDiagnosticMessage,
} from 'typescript/sync';

// Shared metadata is loaded from source, without evaluating provider clients or
// requiring built packages. Only these pure catalog modules may cross packages.
const sharedCatalogs = new Map(
  ['openai', 'anthropic', 'google'].map(provider => [
    `@ai-sdk/${provider}/internal`,
    new URL(
      `../../packages/${provider}/src/${provider}-model-catalog.ts`,
      import.meta.url,
    ),
  ]),
);

export async function loadCatalog(entryUrl) {
  const compiled = new Map();
  const sourceRoot = new URL('./', entryUrl);
  const api = new API();

  // Load the local TypeScript graph in memory. This works before package builds
  // and on the repository's minimum Node.js version without a custom TS loader.
  async function compile(url, ancestors = [], root = sourceRoot) {
    if (ancestors.includes(url.href)) {
      throw new Error(`Circular catalog dependency: ${fileURLToPath(url)}`);
    }
    if (compiled.has(url.href)) return compiled.get(url.href);
    const source = await readFile(url, 'utf8');
    const { outputText, diagnostics } = api.transpileModule(source, {
      fileName: fileURLToPath(url),
      compilerOptions: {
        module: ModuleKind.ESNext,
        target: ScriptTarget.ES2022,
      },
      reportDiagnostics: true,
    });
    const errors =
      diagnostics?.filter(
        diagnostic => diagnostic.category === DiagnosticCategory.Error,
      ) ?? [];
    if (errors.length > 0) {
      const messages = errors.map(error =>
        flattenDiagnosticMessage(error, '\n'),
      );
      throw new Error(
        `Cannot load ${fileURLToPath(url)}: ${messages.join('\n')}`,
      );
    }

    const retained = api.createSourceFile(fileURLToPath(url), outputText);
    let replacements;
    try {
      const module = retained.sourceFile;
      replacements = [];
      for (const statement of module.statements) {
        if (!isImportDeclaration(statement) && !isExportDeclaration(statement))
          continue;
        const specifier = statement.moduleSpecifier;
        if (specifier == null) continue;
        const name = specifier.text;
        const sharedCatalog = sharedCatalogs.get(name);
        if (sharedCatalog != null) {
          const dependencyUrl = await compile(
            sharedCatalog,
            [...ancestors, url.href],
            new URL('./', sharedCatalog),
          );
          replacements.push({
            start: specifier.getStart(module),
            end: specifier.getEnd(),
            value: JSON.stringify(dependencyUrl),
          });
          continue;
        }
        if (!name.startsWith('./') && !name.startsWith('../')) {
          throw new Error(`Catalog runtime imports must be local: ${name}`);
        }
        const dependency = new URL(name, url);
        if (!dependency.pathname.endsWith('.ts')) {
          dependency.pathname = dependency.pathname.endsWith('.js')
            ? dependency.pathname.slice(0, -3) + '.ts'
            : dependency.pathname + '.ts';
        }
        if (!dependency.href.startsWith(root.href)) {
          throw new Error(
            `Catalog dependency is outside provider sources: ${name}`,
          );
        }
        const dependencyUrl = await compile(
          dependency,
          [...ancestors, url.href],
          root,
        );
        replacements.push({
          start: specifier.getStart(module),
          end: specifier.getEnd(),
          value: JSON.stringify(dependencyUrl),
        });
      }
      rejectDynamicImports(module);
    } finally {
      retained.dispose();
    }
    let output = outputText;
    for (const { start, end, value } of replacements.reverse()) {
      output = output.slice(0, start) + value + output.slice(end);
    }
    const moduleUrl = `data:text/javascript;base64,${Buffer.from(output).toString('base64')}`;
    compiled.set(url.href, moduleUrl);
    return moduleUrl;
  }

  let entryModuleUrl;
  try {
    entryModuleUrl = await compile(entryUrl);
  } finally {
    api.close();
  }
  return import(entryModuleUrl);
}

function rejectDynamicImports(node) {
  if (
    isCallExpression(node) &&
    node.expression.kind === SyntaxKind.ImportKeyword
  ) {
    throw new Error('Catalog modules must use static imports.');
  }
  node.forEachChild(rejectDynamicImports);
}
