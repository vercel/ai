'use client';

import { Badge } from '@/components/ui/badge';
import type { PartialRecipe } from '@/lib/recipe-structured-output';
import { ChefHatIcon, ListChecksIcon, UtensilsIcon } from 'lucide-react';

export function RecipeCard({
  recipe,
  isStreaming = false,
}: {
  recipe: Partial<PartialRecipe>;
  isStreaming?: boolean;
}) {
  const ingredients = (recipe.ingredients ?? []).filter(
    (item): item is NonNullable<typeof item> => item != null,
  );
  const steps = (recipe.steps ?? []).filter(
    (step): step is string => typeof step === 'string' && step.length > 0,
  );

  return (
    <article
      className="my-1 overflow-hidden rounded-xl border border-border/70 bg-card/70 shadow-xs"
      data-recipe-card="true"
    >
      <header className="flex items-center justify-between gap-2 border-b border-border/60 bg-secondary/40 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-background/80">
            <ChefHatIcon className="size-4 text-amber-400" />
          </div>
          <h3 className="truncate text-sm font-semibold text-foreground">
            {recipe.name?.trim() || 'Preparing recipe...'}
          </h3>
        </div>
        {isStreaming && (
          <Badge
            className="border-sky-500/30 bg-sky-500/15 text-[10px] text-sky-300"
            variant="outline"
          >
            Streaming
          </Badge>
        )}
      </header>

      <div className="space-y-4 p-4">
        {ingredients.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
              <UtensilsIcon className="size-3" />
              <span>Ingredients</span>
              <span className="text-muted-foreground/70">
                ({ingredients.length})
              </span>
            </div>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {ingredients.map((ingredient, index) => (
                <li
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/50 bg-background/50 px-2.5 py-1.5 text-xs"
                  key={`${ingredient.name ?? 'ingredient'}-${index}`}
                >
                  <span className="min-w-0 truncate text-foreground">
                    {ingredient.name ?? '...'}
                  </span>
                  {(ingredient.amount !== undefined ||
                    ingredient.unit !== undefined) && (
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                      {ingredient.amount !== undefined ? ingredient.amount : ''}
                      {ingredient.unit ? ` ${ingredient.unit}` : ''}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {steps.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
              <ListChecksIcon className="size-3" />
              <span>Steps</span>
            </div>
            <ol className="space-y-2">
              {steps.map((step, index) => (
                <li
                  className="flex items-start gap-2.5 text-xs leading-relaxed text-foreground/90"
                  key={index}
                >
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-border/70 bg-secondary/70 font-mono text-[10px] font-medium text-muted-foreground">
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1">{step}</span>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </article>
  );
}
