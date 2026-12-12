/**
 * Repo-local oxlint plugin for AI SDK conventions.
 */

/**
 * `ai-sdk/require-validate-url`: every `getFromApi` call must pass an inline
 * options object with an explicit `validateUrl` property. The option is
 * optional in the public type (a required property would break external
 * callers of `@ai-sdk/provider-utils`), so this rule restores the forcing
 * function for in-repo code: omitting the flag skips URL validation, and that
 * decision must be visible at the call site.
 * See contributing/secure-url-handling.md.
 */
const requireValidateUrl = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require an explicit `validateUrl` property on every `getFromApi` call.',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        if (
          node.callee.type !== 'Identifier' ||
          node.callee.name !== 'getFromApi'
        ) {
          return;
        }

        const [options] = node.arguments;

        // Fail closed: an options value built elsewhere cannot be verified
        // statically, so require an inline object literal.
        if (options === undefined || options.type !== 'ObjectExpression') {
          context.report({
            node,
            message:
              'Pass `getFromApi` an inline options object with an explicit `validateUrl` (see contributing/secure-url-handling.md).',
          });
          return;
        }

        const hasValidateUrl = options.properties.some(
          property =>
            property.type === 'Property' &&
            !property.computed &&
            ((property.key.type === 'Identifier' &&
              property.key.name === 'validateUrl') ||
              (property.key.type === 'Literal' &&
                property.key.value === 'validateUrl')),
        );

        if (!hasValidateUrl) {
          context.report({
            node,
            message:
              'Set `validateUrl` explicitly on this `getFromApi` call: `true` when the URL comes from a provider response body, `false` for config-derived URLs (see contributing/secure-url-handling.md).',
          });
        }
      },
    };
  },
};

const unwrap = node => {
  while (
    node != null &&
    (node.type === 'ParenthesizedExpression' ||
      node.type === 'TSAsExpression' ||
      node.type === 'TSSatisfiesExpression' ||
      node.type === 'TSNonNullExpression')
  ) {
    node = node.expression;
  }
  return node;
};

const isIdent = (node, name) => {
  const n = unwrap(node);
  return n?.type === 'Identifier' && n.name === name;
};

const isNullish = node => {
  const n = unwrap(node);
  return (
    (n?.type === 'Literal' && n.value === null) ||
    (n?.type === 'Identifier' && n.name === 'undefined')
  );
};

const isTypeofObject = (node, param) => {
  const n = unwrap(node);
  if (n?.type !== 'BinaryExpression' || (n.operator !== '===' && n.operator !== '==')) {
    return false;
  }
  const isTypeof = side => {
    const s = unwrap(side);
    return s?.type === 'UnaryExpression' && s.operator === 'typeof' && isIdent(s.argument, param);
  };
  const isObjStr = side => {
    const s = unwrap(side);
    return s?.type === 'Literal' && s.value === 'object';
  };
  return (isTypeof(n.left) && isObjStr(n.right)) || (isTypeof(n.right) && isObjStr(n.left));
};

const isNonNullish = (node, param) => {
  const n = unwrap(node);
  if (isIdent(n, param)) return true;
  if (n?.type !== 'BinaryExpression' || (n.operator !== '!==' && n.operator !== '!=')) {
    return false;
  }
  return (
    (isIdent(n.left, param) && isNullish(n.right)) ||
    (isIdent(n.right, param) && isNullish(n.left))
  );
};

const isNotArray = (node, param) => {
  const n = unwrap(node);
  if (n?.type !== 'UnaryExpression' || n.operator !== '!') return false;
  const call = unwrap(n.argument);
  return (
    call?.type === 'CallExpression' &&
    call.callee.type === 'MemberExpression' &&
    !call.callee.computed &&
    isIdent(call.callee.object, 'Array') &&
    call.callee.property.type === 'Identifier' &&
    call.callee.property.name === 'isArray' &&
    call.arguments.length === 1 &&
    isIdent(call.arguments[0], param)
  );
};

const flattenAnd = (node, out = []) => {
  const n = unwrap(node);
  if (n?.type === 'LogicalExpression' && n.operator === '&&') {
    flattenAnd(n.left, out);
    flattenAnd(n.right, out);
  } else if (n != null) {
    out.push(n);
  }
  return out;
};

const isRecordGuardExpr = (expr, param) => {
  const clauses = flattenAnd(expr);
  if (clauses.length < 2) return false;
  let hasTypeof = false;
  for (const clause of clauses) {
    if (isTypeofObject(clause, param)) hasTypeof = true;
    else if (!isNonNullish(clause, param) && !isNotArray(clause, param)) return false;
  }
  return hasTypeof;
};

const isDuplicateRecordGuardBody = node => {
  if (node.params.length !== 1 || node.params[0].type !== 'Identifier') return false;
  const param = node.params[0].name;

  const returned =
    node.body.type !== 'BlockStatement'
      ? node.body
      : node.body.body.length === 1 && node.body.body[0].type === 'ReturnStatement'
        ? node.body.body[0].argument
        : null;

  const expr = unwrap(returned);
  if (expr == null) return false;
  if (isRecordGuardExpr(expr, param)) return true;

  return (
    expr.type === 'ConditionalExpression' &&
    isIdent(expr.consequent, param) &&
    isNullish(expr.alternate) &&
    isRecordGuardExpr(expr.test, param)
  );
};

/**
 * `ai-sdk/no-duplicate-is-record`: disallow defining local `isRecord` helpers
 * or equivalent single-parameter object-record guards (`typeof x === 'object'`
 * with nullish/array checks). Only the canonical definitions in
 * `packages/provider-utils/src/is-record.ts` and
 * `packages/harness/src/bridge/is-record.ts` are allowlisted in `.oxlintrc.json`.
 */
const noDuplicateIsRecord = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow defining local `isRecord` helpers or equivalent single-parameter record guards.',
    },
  },
  create(context) {
    const isHarnessBridge =
      /(?:^|\/)packages\/harness-[^/]+\/src\/(?:[^/]+\/)?bridge\//.test(
        context.filename.replaceAll('\\', '/'),
      );
    const fallbackImport = isHarnessBridge
      ? '@ai-sdk/harness/bridge'
      : '@ai-sdk/provider-utils';

    const message =
      `Do not define a local record guard. Prefer parsing payloads with Zod or narrowing with proper types; ` +
      `if a generic object check is genuinely needed as a last resort, import \`isRecord\` from \`${fallbackImport}\`.`;

    const checkFunction = node => {
      const name =
        node.id?.type === 'Identifier'
          ? node.id.name
          : node.parent?.type === 'VariableDeclarator' &&
              node.parent.init === node &&
              node.parent.id.type === 'Identifier'
            ? node.parent.id.name
            : null;

      if (name === 'isRecord' || isDuplicateRecordGuardBody(node)) {
        context.report({ node, message });
      }
    };

    return {
      FunctionDeclaration: checkFunction,
      FunctionExpression: checkFunction,
      ArrowFunctionExpression: checkFunction,
    };
  },
};

export default {
  meta: {
    name: 'ai-sdk',
  },
  rules: {
    'require-validate-url': requireValidateUrl,
    'no-duplicate-is-record': noDuplicateIsRecord,
  },
};
