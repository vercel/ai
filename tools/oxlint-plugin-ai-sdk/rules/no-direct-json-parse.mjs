import { getStaticPropertyName, isMemberAccess } from '../ast-utils.mjs';

const alternatives =
  'Use `safeParseJSON` or `parseJSON` from `@ai-sdk/provider-utils` instead (`secureJsonParse` if the code must be synchronous).';

/**
 * `ai-sdk/no-direct-json-parse`: JSON must be parsed with the helpers from
 * `@ai-sdk/provider-utils`, which reject prototype-polluting keys and support
 * schema validation. Reports every reference to `JSON.parse` and every
 * `.json()` call without arguments.
 *
 * The rule has no type information, so it identifies response bodies by the
 * method name. Calls on imported bindings, e.g. `z.json()` and
 * `Output.json()`, are schema builders and are ignored.
 */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow direct use of `JSON.parse` and `response.json()`.',
    },
  },
  create(context) {
    const importedNames = new Set();

    return {
      Program(node) {
        for (const statement of node.body) {
          if (statement.type !== 'ImportDeclaration') continue;
          for (const specifier of statement.specifiers) {
            importedNames.add(specifier.local.name);
          }
        }
      },
      MemberExpression(node) {
        if (
          isMemberAccess({ node, objectName: 'JSON', propertyName: 'parse' })
        ) {
          context.report({
            node,
            message: `Do not use \`JSON.parse\` directly. ${alternatives}`,
          });
        }
      },
      CallExpression(node) {
        const { callee } = node;
        if (
          node.arguments.length > 0 ||
          callee.type !== 'MemberExpression' ||
          getStaticPropertyName({
            key: callee.property,
            computed: callee.computed,
          }) !== 'json' ||
          (callee.object.type === 'Identifier' &&
            importedNames.has(callee.object.name))
        ) {
          return;
        }

        context.report({
          node,
          message: `Do not use \`response.json()\` directly. For provider API calls, use \`postJsonToApi\` or \`getFromApi\` with \`createJsonResponseHandler\`. Otherwise, read \`response.text()\` and parse it. ${alternatives}`,
        });
      },
    };
  },
};
