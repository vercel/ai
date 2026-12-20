import { createTransformer } from '../lib/create-transformer';

function getName(node: any): string | undefined {
  if (node?.type === 'Identifier') return node.name;
  if (node?.type === 'Literal' || node?.type === 'StringLiteral') {
    return typeof node.value === 'string' ? node.value : undefined;
  }
}

function setName(node: any, name: string) {
  if (node.type === 'Identifier') {
    node.name = name;
  } else if (node.type === 'Literal' || node.type === 'StringLiteral') {
    node.value = name;
  }
}

function isObjectProperty(node: any): boolean {
  return node?.type === 'Property' || node?.type === 'ObjectProperty';
}

function isSpreadProperty(node: any): boolean {
  return node?.type === 'SpreadElement' || node?.type === 'SpreadProperty';
}

function unwrapExpression(node: any): any {
  let current = node;
  while (
    current &&
    (current.type === 'TSAsExpression' ||
      current.type === 'TSSatisfiesExpression' ||
      current.type === 'TSTypeAssertion' ||
      current.type === 'TSNonNullExpression' ||
      current.type === 'ParenthesizedExpression')
  ) {
    current = current.expression;
  }
  return current;
}

function isStaticSystemMember(node: any): boolean {
  if (node?.type !== 'MemberExpression') return false;
  if (node.computed) {
    return (
      (node.property?.type === 'Literal' ||
        node.property?.type === 'StringLiteral') &&
      node.property.value === 'system'
    );
  }
  return (
    node.property?.type === 'Identifier' && node.property.name === 'system'
  );
}

function collectPatternNames(pattern: any, names: Set<string>): void {
  if (!pattern) return;
  switch (pattern.type) {
    case 'Identifier':
      names.add(pattern.name);
      break;
    case 'AssignmentPattern':
      collectPatternNames(pattern.left, names);
      break;
    case 'RestElement':
      collectPatternNames(pattern.argument, names);
      break;
    case 'ArrayPattern':
      pattern.elements?.forEach((el: any) => collectPatternNames(el, names));
      break;
    case 'ObjectPattern':
      pattern.properties?.forEach((prop: any) => {
        if (isObjectProperty(prop)) {
          collectPatternNames(prop.value, names);
        } else if (prop?.type === 'RestElement') {
          collectPatternNames(prop.argument, names);
        }
      });
      break;
    default:
      break;
  }
}

function collectFunctionParamNames(fnNode: any, names: Set<string>): void {
  fnNode.params?.forEach((param: any) => collectPatternNames(param, names));
}

function collectBlockDeclarations(blockNode: any, names: Set<string>): void {
  if (!blockNode?.body || !Array.isArray(blockNode.body)) return;
  for (const stmt of blockNode.body) {
    if (
      stmt?.type === 'FunctionDeclaration' &&
      stmt.id?.type === 'Identifier'
    ) {
      names.add(stmt.id.name);
    } else if (
      stmt?.type === 'ClassDeclaration' &&
      stmt.id?.type === 'Identifier'
    ) {
      names.add(stmt.id.name);
    } else if (stmt?.type === 'VariableDeclaration') {
      for (const decl of stmt.declarations ?? []) {
        collectPatternNames(decl.id, names);
      }
    }
  }
}

function isAstNode(value: any): boolean {
  return (
    value != null && typeof value === 'object' && typeof value.type === 'string'
  );
}

function isFunctionNode(node: any): boolean {
  return (
    node?.type === 'ArrowFunctionExpression' ||
    node?.type === 'FunctionExpression' ||
    node?.type === 'FunctionDeclaration'
  );
}

const IGNORED_CHILD_KEYS = new Set([
  'loc',
  'comments',
  'leadingComments',
  'trailingComments',
  'innerComments',
  'tokens',
  'extra',
  'typeAnnotation',
  'returnType',
  'typeParameters',
  'superTypeParameters',
]);

function resolveBindingPath(scope: any, name: string): any | null {
  const bindingScope = scope?.lookup?.(name);
  if (!bindingScope) return null;
  const bindings = bindingScope.getBindings?.()?.[name];
  if (!bindings || bindings.length === 0) return null;
  return bindings[0];
}

const AI_SDK_CALL_NAMES = new Set([
  'generateText',
  'streamText',
  'generateObject',
  'streamObject',
  'Agent',
  'createAgent',
  'experimental_repairToolCall',
  'repairToolCall',
]);

const AI_PROMPT_SIBLINGS = new Set([
  'model',
  'prompt',
  'messages',
  'tools',
  'prepareStep',
  'stopWhen',
  'maxSteps',
  'maxTokens',
  'maxOutputTokens',
  'temperature',
  'topP',
  'topK',
  'presencePenalty',
  'frequencyPenalty',
  'seed',
  'abortSignal',
  'headers',
  'experimental_telemetry',
  'experimental_repairToolCall',
  'repairToolCall',
  'onStart',
  'experimental_onStart',
  'onStepStart',
  'experimental_onStepStart',
  'onStepFinish',
  'onStepEnd',
  'onFinish',
  'onEnd',
]);

const AI_CALLBACK_NAMES = new Set([
  'onStart',
  'experimental_onStart',
  'onStepStart',
  'experimental_onStepStart',
  'onStepFinish',
  'onStepEnd',
  'onFinish',
  'onEnd',
  'prepareStep',
  'experimental_repairToolCall',
  'repairToolCall',
]);

const AI_OPTIONS_RETURN_CALLBACKS = new Set(['prepareStep']);

export default createTransformer((fileInfo, api, options, context) => {
  const { j, root } = context;

  // 1. Verify that the file imports from 'ai' or '@ai-sdk/*'
  let importsAi = false;
  const aiImportedNames = new Set<string>();

  root.find(j.ImportDeclaration).forEach(path => {
    const source = path.node.source.value;
    if (
      typeof source === 'string' &&
      (source === 'ai' || source.startsWith('@ai-sdk/'))
    ) {
      importsAi = true;
      path.node.specifiers?.forEach(specifier => {
        if (specifier.type === 'ImportSpecifier') {
          const localName = specifier.local?.name || specifier.imported.name;
          aiImportedNames.add(localName);
        } else if (
          specifier.type === 'ImportNamespaceSpecifier' ||
          specifier.type === 'ImportDefaultSpecifier'
        ) {
          if (specifier.local?.name) {
            aiImportedNames.add(specifier.local.name);
          }
        }
      });
    }
  });

  // Also check require('ai') or require('@ai-sdk/*')
  root
    .find(j.CallExpression, {
      callee: { name: 'require' },
    })
    .forEach(path => {
      const arg = path.node.arguments[0];
      if (
        arg &&
        (arg.type === 'Literal' || arg.type === 'StringLiteral') &&
        typeof arg.value === 'string' &&
        (arg.value === 'ai' || arg.value.startsWith('@ai-sdk/'))
      ) {
        importsAi = true;
      }
    });

  if (!importsAi) {
    return;
  }

  // Helper to rename `system` property in an ObjectPattern, preserving shorthand bindings
  function renameSystemInPattern(patternNode: any) {
    if (patternNode?.type !== 'ObjectPattern') return;
    patternNode.properties?.forEach((prop: any) => {
      if (isObjectProperty(prop) && getName(prop.key) === 'system') {
        if (prop.shorthand) {
          prop.shorthand = false;
          prop.value = j.identifier('system');
        }
        setName(prop.key, 'instructions');
        context.hasChanges = true;
      }
    });
  }

  // Helper to rename `system` property in an ObjectExpression
  function renameSystemInObject(objNode: any): boolean {
    let renamed = false;
    objNode?.properties?.forEach((prop: any) => {
      if (isObjectProperty(prop) && getName(prop.key) === 'system') {
        if (prop.shorthand) {
          prop.shorthand = false;
          prop.value = j.identifier('system');
        }
        setName(prop.key, 'instructions');
        context.hasChanges = true;
        renamed = true;
      }
    });
    return renamed;
  }

  function renameSystemInReturnedExpr(exprNode: any) {
    const unwrapped = unwrapExpression(exprNode);
    if (!unwrapped) return;
    if (unwrapped.type === 'ObjectExpression') {
      renameSystemInObject(unwrapped);
    } else if (unwrapped.type === 'ConditionalExpression') {
      renameSystemInReturnedExpr(unwrapped.consequent);
      renameSystemInReturnedExpr(unwrapped.alternate);
    }
  }

  // 2. Map ObjectExpression AST nodes to their NodePath for scope lookups
  const objectPaths = new Map<any, any>();
  root.find(j.ObjectExpression).forEach(path => {
    objectPaths.set(path.node, path);
  });

  function checkCallee(callee: any): boolean {
    if (!callee) return false;
    if (callee.type === 'Identifier') {
      return (
        AI_SDK_CALL_NAMES.has(callee.name) || aiImportedNames.has(callee.name)
      );
    }
    if (
      callee.type === 'MemberExpression' &&
      callee.property?.type === 'Identifier'
    ) {
      return AI_SDK_CALL_NAMES.has(callee.property.name);
    }
    return false;
  }

  // 3. Classify AI SDK options objects and propagate through identifiers and spreads
  const aiOptionsObjects = new Set<any>();
  const objectToBindings = new Map<any, Set<any>>();
  const queue: any[] = [];

  function enqueueObject(objNode: any) {
    const unwrapped = unwrapExpression(objNode);
    if (unwrapped?.type !== 'ObjectExpression') return;
    if (!aiOptionsObjects.has(unwrapped)) {
      aiOptionsObjects.add(unwrapped);
      queue.push(unwrapped);
    }
  }

  function registerIdentifierAsOptions(name: string, scope: any) {
    const bindingPath = resolveBindingPath(scope, name);
    if (!bindingPath) return;
    const declarator = bindingPath.parent?.node;
    if (
      declarator?.type === 'VariableDeclarator' &&
      declarator.id === bindingPath.node &&
      declarator.init
    ) {
      const init = unwrapExpression(declarator.init);
      if (init?.type === 'ObjectExpression') {
        enqueueObject(init);
        let bindings = objectToBindings.get(init);
        if (!bindings) {
          bindings = new Set();
          objectToBindings.set(init, bindings);
        }
        bindings.add(bindingPath.node);
      }
    }
  }

  function collectCallFirstArg(callPath: any) {
    if (!checkCallee(callPath.node.callee)) return;
    const firstArg = unwrapExpression(callPath.node.arguments[0]);
    if (!firstArg) return;
    if (firstArg.type === 'ObjectExpression') {
      enqueueObject(firstArg);
    } else if (firstArg.type === 'Identifier') {
      registerIdentifierAsOptions(firstArg.name, callPath.scope);
    }
  }

  root.find(j.CallExpression).forEach(collectCallFirstArg);
  root.find(j.NewExpression).forEach(collectCallFirstArg);

  // Fallback: objects that carry `system` alongside a characteristic AI prompt sibling
  root.find(j.ObjectExpression).forEach(path => {
    const propertyNames = new Set<string>();
    path.node.properties.forEach((prop: any) => {
      if (isObjectProperty(prop)) {
        const name = getName(prop.key);
        if (name) propertyNames.add(name);
      }
    });
    if (propertyNames.has('system')) {
      for (const sibling of AI_PROMPT_SIBLINGS) {
        if (propertyNames.has(sibling)) {
          enqueueObject(path.node);
          // Also track binding if this fallback object is assigned to a variable
          const parentNode = path.parent?.node;
          if (
            parentNode?.type === 'VariableDeclarator' &&
            parentNode.id?.type === 'Identifier'
          ) {
            let bindings = objectToBindings.get(path.node);
            if (!bindings) {
              bindings = new Set();
              objectToBindings.set(path.node, bindings);
            }
            bindings.add(parentNode.id);
          }
          break;
        }
      }
    }
  });

  // Fixed-point propagation through spreads inside known AI SDK options objects
  while (queue.length > 0) {
    const objNode = queue.shift()!;
    const objPath = objectPaths.get(objNode);
    objNode.properties?.forEach((prop: any) => {
      if (!isSpreadProperty(prop)) return;
      const arg = unwrapExpression(prop.argument);
      if (!arg) return;
      if (arg.type === 'ObjectExpression') {
        enqueueObject(arg);
      } else if (arg.type === 'Identifier' && objPath?.scope) {
        registerIdentifierAsOptions(arg.name, objPath.scope);
      }
    });
  }

  // 4. Transform callback parameters, bodies, and named handlers (shadowing-aware)
  const transformedCallbacks = new Set<any>();

  function rewriteCallbackEventReferences(node: any, paramName: string) {
    function walk(current: any, isFunctionRoot: boolean) {
      if (!isAstNode(current)) return;

      if (!isFunctionRoot && isFunctionNode(current)) {
        const innerBindings = new Set<string>();
        collectFunctionParamNames(current, innerBindings);
        if (
          (current.type === 'FunctionDeclaration' ||
            current.type === 'FunctionExpression') &&
          current.id?.type === 'Identifier'
        ) {
          innerBindings.add(current.id.name);
        }
        if (innerBindings.has(paramName)) {
          return;
        }
        walk(current.body, false);
        return;
      }

      if (current.type === 'BlockStatement') {
        const blockBindings = new Set<string>();
        collectBlockDeclarations(current, blockBindings);
        const shadowsHere = blockBindings.has(paramName);
        for (const stmt of current.body ?? []) {
          if (shadowsHere) {
            if (stmt?.type === 'VariableDeclaration') {
              for (const decl of stmt.declarations ?? []) {
                const declNames = new Set<string>();
                collectPatternNames(decl.id, declNames);
                if (decl.init) walk(decl.init, false);
                if (declNames.has(paramName)) {
                  return;
                }
              }
              continue;
            }
            if (
              (stmt?.type === 'FunctionDeclaration' ||
                stmt?.type === 'ClassDeclaration') &&
              stmt.id?.type === 'Identifier' &&
              stmt.id.name === paramName
            ) {
              return;
            }
          }
          walk(stmt, false);
        }
        return;
      }

      if (
        isStaticSystemMember(current) &&
        current.object?.type === 'Identifier' &&
        current.object.name === paramName
      ) {
        setName(current.property, 'instructions');
        context.hasChanges = true;
      } else if (
        current.type === 'VariableDeclarator' &&
        current.id?.type === 'ObjectPattern'
      ) {
        const init = unwrapExpression(current.init);
        if (init?.type === 'Identifier' && init.name === paramName) {
          renameSystemInPattern(current.id);
        }
      } else if (
        current.type === 'AssignmentExpression' &&
        current.left?.type === 'ObjectPattern'
      ) {
        const right = unwrapExpression(current.right);
        if (right?.type === 'Identifier' && right.name === paramName) {
          renameSystemInPattern(current.left);
        }
      }

      for (const key of Object.keys(current)) {
        if (IGNORED_CHILD_KEYS.has(key)) continue;
        const value = current[key];
        if (Array.isArray(value)) {
          for (const item of value) {
            if (isAstNode(item)) walk(item, false);
          }
        } else if (isAstNode(value)) {
          walk(value, false);
        }
      }
    }

    walk(node, true);
  }

  function rewritePrepareStepReturns(fnNode: any) {
    const body = unwrapExpression(fnNode.body);
    if (!body) return;
    if (
      body.type === 'ObjectExpression' ||
      body.type === 'ConditionalExpression'
    ) {
      renameSystemInReturnedExpr(body);
      return;
    }

    function walkForReturns(current: any) {
      if (!isAstNode(current)) return;
      if (isFunctionNode(current)) return;
      if (current.type === 'ReturnStatement') {
        renameSystemInReturnedExpr(current.argument);
        return;
      }
      for (const key of Object.keys(current)) {
        if (IGNORED_CHILD_KEYS.has(key)) continue;
        const value = current[key];
        if (Array.isArray(value)) {
          for (const item of value) {
            if (isAstNode(item)) walkForReturns(item);
          }
        } else if (isAstNode(value)) {
          walkForReturns(value);
        }
      }
    }

    walkForReturns(body);
  }

  function transformCallbackFunction(fnNode: any, callbackName: string) {
    if (!isFunctionNode(fnNode) || transformedCallbacks.has(fnNode)) {
      return;
    }
    transformedCallbacks.add(fnNode);

    fnNode.params?.forEach((rawParam: any) => {
      const param =
        rawParam?.type === 'AssignmentPattern' ? rawParam.left : rawParam;
      if (param?.type === 'ObjectPattern') {
        renameSystemInPattern(param);
      } else if (param?.type === 'Identifier') {
        rewriteCallbackEventReferences(fnNode.body, param.name);
      }
    });

    if (AI_OPTIONS_RETURN_CALLBACKS.has(callbackName)) {
      rewritePrepareStepReturns(fnNode);
    }
  }

  function transformCallbackValue(
    rawNode: any,
    callbackName: string,
    scope: any,
  ) {
    const valueNode = unwrapExpression(rawNode);
    if (!valueNode) return;

    if (isFunctionNode(valueNode)) {
      transformCallbackFunction(valueNode, callbackName);
      return;
    }

    if (valueNode.type === 'Identifier' && scope) {
      const bindingPath = resolveBindingPath(scope, valueNode.name);
      if (!bindingPath) return;
      const parentNode = bindingPath.parent?.node;
      if (
        parentNode?.type === 'FunctionDeclaration' &&
        parentNode.id === bindingPath.node
      ) {
        transformCallbackFunction(parentNode, callbackName);
      } else if (
        parentNode?.type === 'VariableDeclarator' &&
        parentNode.id === bindingPath.node &&
        parentNode.init
      ) {
        const init = unwrapExpression(parentNode.init);
        if (isFunctionNode(init)) {
          transformCallbackFunction(init, callbackName);
        }
      }
    }
  }

  // 5. Transform classified AI SDK options objects
  const renamedOptionsBindings = new Set<any>();

  for (const objNode of aiOptionsObjects) {
    const objPath = objectPaths.get(objNode);
    let renamedSystem = false;

    objNode.properties?.forEach((property: any) => {
      if (!isObjectProperty(property)) return;

      const propName = getName(property.key);
      if (propName === 'system') {
        if (property.shorthand) {
          property.shorthand = false;
          property.value = j.identifier('system');
        }
        setName(property.key, 'instructions');
        context.hasChanges = true;
        renamedSystem = true;
      } else if (propName && AI_CALLBACK_NAMES.has(propName)) {
        transformCallbackValue(property.value, propName, objPath?.scope);
      }
    });

    if (renamedSystem) {
      const bindings = objectToBindings.get(objNode);
      if (bindings) {
        for (const bindingNode of bindings) {
          renamedOptionsBindings.add(bindingNode);
        }
      }
    }
  }

  // 6. Rewrite local reads of renamed AI SDK options objects
  if (renamedOptionsBindings.size > 0) {
    root.find(j.MemberExpression).forEach(memPath => {
      if (
        isStaticSystemMember(memPath.node) &&
        memPath.node.object?.type === 'Identifier'
      ) {
        const bindingPath = resolveBindingPath(
          memPath.scope,
          memPath.node.object.name,
        );
        if (bindingPath && renamedOptionsBindings.has(bindingPath.node)) {
          setName(memPath.node.property, 'instructions');
          context.hasChanges = true;
        }
      }
    });

    root.find(j.VariableDeclarator).forEach(declPath => {
      if (declPath.node.id?.type !== 'ObjectPattern') return;
      const init = unwrapExpression(declPath.node.init);
      if (init?.type !== 'Identifier') return;
      const bindingPath = resolveBindingPath(declPath.scope, init.name);
      if (bindingPath && renamedOptionsBindings.has(bindingPath.node)) {
        renameSystemInPattern(declPath.node.id);
      }
    });

    root.find(j.AssignmentExpression).forEach(assignPath => {
      if (assignPath.node.left?.type !== 'ObjectPattern') return;
      const right = unwrapExpression(assignPath.node.right);
      if (right?.type !== 'Identifier') return;
      const bindingPath = resolveBindingPath(assignPath.scope, right.name);
      if (bindingPath && renamedOptionsBindings.has(bindingPath.node)) {
        renameSystemInPattern(assignPath.node.left);
      }
    });
  }
});
