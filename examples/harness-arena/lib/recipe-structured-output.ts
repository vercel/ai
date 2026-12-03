import { Output } from 'ai';
import { z } from 'zod';

export type RecipeUnit = 'oz' | 'fl oz' | 'cup' | 'gallon';

export type RecipeIngredient = {
  name: string;
  amount: number;
  unit: RecipeUnit;
};

export type RecipeData = {
  name: string;
  ingredients: RecipeIngredient[];
  steps: string[];
};

export type RecipeStructuredOutput = {
  recipe: RecipeData;
};

export type PartialRecipe = {
  name?: string;
  ingredients?: Array<Partial<RecipeIngredient> | undefined>;
  steps?: Array<string | undefined>;
};

export const recipeStructuredOutput = Output.object({
  name: 'recipe',
  description: 'A cooking recipe with ingredients and preparation steps.',
  schema: z.object({
    recipe: z.object({
      name: z.string(),
      ingredients: z.array(
        z.object({
          name: z.string(),
          amount: z.number(),
          unit: z.enum(['oz', 'fl oz', 'cup', 'gallon']),
        }),
      ),
      steps: z.array(z.string()),
    }),
  }),
});
