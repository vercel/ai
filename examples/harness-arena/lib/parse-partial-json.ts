import type {
  PartialRecipe,
  RecipeIngredient,
  RecipeUnit,
} from '@/lib/recipe-structured-output';

const VALID_UNITS = new Set<string>(['oz', 'fl oz', 'cup', 'gallon']);

/*
 * Repairs an incomplete JSON string streamed token-by-token by closing open
 * strings, trimming trailing incomplete tokens/commas/dangling keys, and
 * closing all open arrays and objects in reverse order.
 */
export function fixPartialJson({ input }: { input: string }): string {
  let text = input.trim();
  if (text.startsWith('```')) {
    const firstNewline = text.indexOf('\n');
    if (firstNewline === -1) return '';
    text = text.slice(firstNewline + 1);
    if (text.endsWith('```')) {
      text = text.slice(0, -3);
    }
    text = text.trim();
  }

  const startIndex = text.indexOf('{');
  if (startIndex === -1) return '';
  text = text.slice(startIndex);

  const stack: Array<'{' | '['> = [];
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch);
    } else if (ch === '}' && stack.at(-1) === '{') {
      stack.pop();
    } else if (ch === ']' && stack.at(-1) === '[') {
      stack.pop();
    }
  }

  let repaired = text;
  if (inString) {
    if (escaped) {
      repaired = repaired.slice(0, -1);
    }
    repaired += '"';
  }

  /*
   * Strip trailing incomplete tokens that are invalid before a closing brace
   * or bracket: dangling commas, colons, lone property keys inside objects, or
   * partial numeric/boolean literals (e.g. `1.`, `-`, `tru`).
   */
  for (let pass = 0; pass < 4; pass++) {
    const trimmed = repaired.trimEnd();
    if (trimmed.endsWith(',')) {
      repaired = trimmed.slice(0, -1);
      continue;
    }
    if (trimmed.endsWith(':')) {
      const strippedKey = trimmed.replace(/,?\s*"(?:[^"\\]|\\.)*"\s*:$/, '');
      if (strippedKey !== trimmed) {
        repaired = strippedKey;
        continue;
      }
    }
    if (stack.at(-1) === '{' && /([{,]\s*"(?:[^"\\]|\\.)*")$/.test(trimmed)) {
      repaired = trimmed.replace(/,?\s*"(?:[^"\\]|\\.)*"$/, '');
      continue;
    }
    if (/[:[,]\s*(-|\d+\.|\d+[eE][+-]?)$/.test(trimmed)) {
      repaired = trimmed.replace(/(-|\d+\.|\d+[eE][+-]?)$/, '0');
      continue;
    }
    if (/[:[,]\s*(t|tr|tru|f|fa|fal|fals|n|nu|nul)$/.test(trimmed)) {
      repaired = trimmed.replace(/(t|tr|tru|f|fa|fal|fals|n|nu|nul)$/, 'null');
      continue;
    }
    repaired = trimmed;
    break;
  }

  for (let i = stack.length - 1; i >= 0; i--) {
    repaired += stack[i] === '{' ? '}' : ']';
  }

  return repaired;
}

function toPartialIngredient(
  value: unknown,
): Partial<RecipeIngredient> | undefined {
  if (typeof value !== 'object' || value == null || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const ingredient: Partial<RecipeIngredient> = {};
  if (typeof record.name === 'string') {
    ingredient.name = record.name;
  }
  if (typeof record.amount === 'number' && Number.isFinite(record.amount)) {
    ingredient.amount = record.amount;
  }
  if (typeof record.unit === 'string' && VALID_UNITS.has(record.unit)) {
    ingredient.unit = record.unit as RecipeUnit;
  }
  return Object.keys(ingredient).length > 0 ? ingredient : undefined;
}

export function parsePartialRecipe({
  text,
}: {
  text: string;
}): PartialRecipe | undefined {
  if (!text.trim()) return undefined;

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    const repaired = fixPartialJson({ input: text });
    if (!repaired) return undefined;
    try {
      parsed = JSON.parse(repaired);
    } catch {
      return undefined;
    }
  }

  if (typeof parsed !== 'object' || parsed == null || Array.isArray(parsed)) {
    return undefined;
  }

  const root = parsed as Record<string, unknown>;
  const rawRecipe =
    typeof root.recipe === 'object' &&
    root.recipe != null &&
    !Array.isArray(root.recipe)
      ? (root.recipe as Record<string, unknown>)
      : root;

  const recipe: PartialRecipe = {};
  if (typeof rawRecipe.name === 'string') {
    recipe.name = rawRecipe.name;
  }
  if (Array.isArray(rawRecipe.ingredients)) {
    recipe.ingredients = rawRecipe.ingredients
      .map(toPartialIngredient)
      .filter((item): item is Partial<RecipeIngredient> => item != null);
  }
  if (Array.isArray(rawRecipe.steps)) {
    recipe.steps = rawRecipe.steps.filter(
      (step): step is string => typeof step === 'string',
    );
  }

  if (
    recipe.name === undefined &&
    recipe.ingredients === undefined &&
    recipe.steps === undefined
  ) {
    return undefined;
  }

  return recipe;
}
