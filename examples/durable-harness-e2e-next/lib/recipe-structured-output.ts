import { Output } from 'ai';
import { z } from 'zod';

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
