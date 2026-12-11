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

function unwrapExpression(node) {
  let current = node;
  while (
    current != null &&
    (current.type === 'ParenthesizedExpression' ||
      current.type === 'TSAsExpression' ||
      current.type === 'TSSatisfiesExpression' ||
      current.type === 'TSNonNullExpression' ||
      current.type === 'TSTypeAssertion')
  ) {
    current = current.expression;
  }
  return current;
}

function isIdentifier(node, name) {
  const unwrapped = unwrapExpression(node);
  return unwrapped != null && unwrapped.type === 'Identifier' && unwrapped.name === name;
}

function isNullLiteral(node) {
  const unwrapped = unwrapExpression(node);
  return unwrapped != null && unwrapped.type === 'Literal' && unwrapped.value === null;
}

function isUndefinedExpr(node) {
  const unwrapped = unwrapExpression(node);
  if (unwrapped == null) return false;
  return (
    (unwrapped.type === 'Identifier' && unwrapped.name === 'undefined') ||
    (unwrapped.type === 'UnaryExpression' && unwrapped.operator === 'void')
  );
}

function isNullishLiteral(node) {
  return isNullLiteral(node) || isUndefinedExpr(node);
}

function isBooleanLiteral(node, expected) {
  const unwrapped = unwrapExpression(node);
  return (
    unwrapped != null &&
    unwrapped.type === 'Literal' &&
    unwrapped.value === expected
  );
}

function isTypeofParam(node, paramName) {
  const unwrapped = unwrapExpression(node);
  return (
    unwrapped != null &&
    unwrapped.type === 'UnaryExpression' &&
    unwrapped.operator === 'typeof' &&
    isIdentifier(unwrapped.argument, paramName)
  );
}

function isStringLiteral(node, value) {
  const unwrapped = unwrapExpression(node);
  return (
    unwrapped != null &&
    unwrapped.type === 'Literal' &&
    unwrapped.value === value
  );
}

function isBinaryComparison(node, operators, matchA, matchB) {
  const unwrapped = unwrapExpression(node);
  if (
    unwrapped == null ||
    unwrapped.type !== 'BinaryExpression' ||
    !operators.includes(unwrapped.operator)
  ) {
    return false;
  }
  return (
    (matchA(unwrapped.left) && matchB(unwrapped.right)) ||
    (matchA(unwrapped.right) && matchB(unwrapped.left))
  );
}

function isTypeofObjectCheck(node, paramName, negated) {
  const operators = negated ? ['!==', '!='] : ['===', '=='];
  return isBinaryComparison(
    node,
    operators,
    side => isTypeofParam(side, paramName),
    side => isStringLiteral(side, 'object'),
  );
}

function isArrayIsArrayCall(node, paramName) {
  const unwrapped = unwrapExpression(node);
  return (
    unwrapped != null &&
    unwrapped.type === 'CallExpression' &&
    unwrapped.callee.type === 'MemberExpression' &&
    !unwrapped.callee.computed &&
    isIdentifier(unwrapped.callee.object, 'Array') &&
    unwrapped.callee.property.type === 'Identifier' &&
    unwrapped.callee.property.name === 'isArray' &&
    unwrapped.arguments.length === 1 &&
    isIdentifier(unwrapped.arguments[0], paramName)
  );
}

function isNotArrayCheck(node, paramName) {
  const unwrapped = unwrapExpression(node);
  return (
    unwrapped != null &&
    unwrapped.type === 'UnaryExpression' &&
    unwrapped.operator === '!' &&
    isArrayIsArrayCall(unwrapped.argument, paramName)
  );
}

function isNonNullishCheck(node, paramName) {
  const unwrapped = unwrapExpression(node);
  if (unwrapped == null) return false;
  if (isIdentifier(unwrapped, paramName)) return true;
  if (
    unwrapped.type === 'UnaryExpression' &&
    unwrapped.operator === '!' &&
    unwrapped.argument.type === 'UnaryExpression' &&
    unwrapped.argument.operator === '!' &&
    isIdentifier(unwrapped.argument.argument, paramName)
  ) {
    return true;
  }
  if (
    unwrapped.type === 'CallExpression' &&
    isIdentifier(unwrapped.callee, 'Boolean') &&
    unwrapped.arguments.length === 1 &&
    isIdentifier(unwrapped.arguments[0], paramName)
  ) {
    return true;
  }
  return isBinaryComparison(
    unwrapped,
    ['!==', '!='],
    side => isIdentifier(side, paramName),
    side => isNullishLiteral(side),
  );
}

function isNullishCheck(node, paramName) {
  const unwrapped = unwrapExpression(node);
  if (unwrapped == null) return false;
  if (
    unwrapped.type === 'UnaryExpression' &&
    unwrapped.operator === '!' &&
    isIdentifier(unwrapped.argument, paramName)
  ) {
    return true;
  }
  return isBinaryComparison(
    unwrapped,
    ['===', '=='],
    side => isIdentifier(side, paramName),
    side => isNullishLiteral(side),
  );
}

function flattenLogical(node, operator, out = []) {
  const unwrapped = unwrapExpression(node);
  if (
    unwrapped != null &&
    unwrapped.type === 'LogicalExpression' &&
    unwrapped.operator === operator
  ) {
    flattenLogical(unwrapped.left, operator, out);
    flattenLogical(unwrapped.right, operator, out);
  } else if (unwrapped != null) {
    out.push(unwrapped);
  }
  return out;
}

function isPositiveRecordGuardExpr(node, paramName) {
  const unwrapped = unwrapExpression(node);
  if (unwrapped == null) return false;

  if (unwrapped.type === 'UnaryExpression' && unwrapped.operator === '!') {
    return isNegatedRecordGuardExpr(unwrapped.argument, paramName);
  }

  const clauses = flattenLogical(unwrapped, '&&');
  if (clauses.length < 2) return false;

  let hasTypeofObject = false;
  for (const clause of clauses) {
    if (isTypeofObjectCheck(clause, paramName, false)) {
      hasTypeofObject = true;
    } else if (
      isNonNullishCheck(clause, paramName) ||
      isNotArrayCheck(clause, paramName)
    ) {
      // allowed guard clause
    } else {
      return false;
    }
  }
  return hasTypeofObject;
}

function isNegatedRecordGuardExpr(node, paramName) {
  const unwrapped = unwrapExpression(node);
  if (unwrapped == null) return false;

  const clauses = flattenLogical(unwrapped, '||');
  if (clauses.length < 2) return false;

  let hasTypeofNotObject = false;
  for (const clause of clauses) {
    if (isTypeofObjectCheck(clause, paramName, true)) {
      hasTypeofNotObject = true;
    } else if (
      isNullishCheck(clause, paramName) ||
      isArrayIsArrayCall(clause, paramName)
    ) {
      // allowed guard clause
    } else {
      return false;
    }
  }
  return hasTypeofNotObject;
}

function isRecordGuardReturnExpr(expr, paramName) {
  const unwrapped = unwrapExpression(expr);
  if (unwrapped == null) return false;

  if (isPositiveRecordGuardExpr(unwrapped, paramName)) {
    return true;
  }

  if (unwrapped.type === 'ConditionalExpression') {
    const returnsParamOnTrue =
      isIdentifier(unwrapped.consequent, paramName) &&
      isNullishLiteral(unwrapped.alternate);
    if (returnsParamOnTrue) {
      return isPositiveRecordGuardExpr(unwrapped.test, paramName);
    }
    const returnsParamOnFalse =
      isNullishLiteral(unwrapped.consequent) &&
      isIdentifier(unwrapped.alternate, paramName);
    if (returnsParamOnFalse) {
      return isNegatedRecordGuardExpr(unwrapped.test, paramName);
    }
  }

  return false;
}

function getSingleReturnExpr(stmt) {
  if (stmt == null) return null;
  if (stmt.type === 'ReturnStatement') return stmt.argument;
  if (
    stmt.type === 'BlockStatement' &&
    stmt.body.length === 1 &&
    stmt.body[0].type === 'ReturnStatement'
  ) {
    return stmt.body[0].argument;
  }
  return null;
}

function isRecordGuardFunctionBody(node) {
  if (node.params.length !== 1) return false;
  const param = node.params[0];
  if (param.type !== 'Identifier') return false;
  const paramName = param.name;

  if (node.body.type !== 'BlockStatement') {
    return isRecordGuardReturnExpr(node.body, paramName);
  }

  const { body } = node.body;
  if (body.length === 1 && body[0].type === 'ReturnStatement') {
    return isRecordGuardReturnExpr(body[0].argument, paramName);
  }

  if (
    body.length === 2 &&
    body[0].type === 'IfStatement' &&
    body[0].alternate == null &&
    body[1].type === 'ReturnStatement'
  ) {
    const branchReturn = getSingleReturnExpr(body[0].consequent);
    const fallthroughReturn = body[1].argument;
    if (
      (isBooleanLiteral(branchReturn, false) &&
        isBooleanLiteral(fallthroughReturn, true)) ||
      (isNullishLiteral(branchReturn) &&
        isIdentifier(fallthroughReturn, paramName))
    ) {
      return isNegatedRecordGuardExpr(body[0].test, paramName);
    }
    if (
      (isBooleanLiteral(branchReturn, true) &&
        isBooleanLiteral(fallthroughReturn, false)) ||
      (isIdentifier(branchReturn, paramName) &&
        isNullishLiteral(fallthroughReturn))
    ) {
      return isPositiveRecordGuardExpr(body[0].test, paramName);
    }
  }

  return false;
}

function getFunctionName(node) {
  if (node.id != null && node.id.type === 'Identifier') {
    return node.id.name;
  }
  const { parent } = node;
  if (
    parent != null &&
    parent.type === 'VariableDeclarator' &&
    parent.init === node &&
    parent.id.type === 'Identifier'
  ) {
    return parent.id.name;
  }
  return null;
}

function isHarnessBridgeFile(filename) {
  const normalized = filename.replaceAll('\\', '/');
  return /(?:^|\/)packages\/harness-[^/]+\/src\/(?:[^/]+\/)?bridge\//.test(
    normalized,
  );
}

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
    const fallbackImport = isHarnessBridgeFile(context.filename)
      ? '@ai-sdk/harness/bridge'
      : '@ai-sdk/provider-utils';

    const message =
      `Do not define a local record guard. Prefer parsing payloads with Zod or narrowing with proper types; ` +
      `if a generic object check is genuinely needed as a last resort, import \`isRecord\` from \`${fallbackImport}\`.`;

    function checkFunction(node) {
      const name = getFunctionName(node);
      if (name === 'isRecord' || isRecordGuardFunctionBody(node)) {
        context.report({ node, message });
      }
    }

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
