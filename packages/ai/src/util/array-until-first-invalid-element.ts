import { z, type ZodOutput, type ZodType } from './zod';

/**
 * Creates an array schema that validates its elements in order and stops at
 * the first invalid element.
 *
 * UI messages are untrusted input. `z.array` validates every element and
 * reports the issues of all invalid elements, so the memory and time needed to
 * reject an input would grow with the number of invalid elements in it.
 */
export function arrayUntilFirstInvalidElement<SCHEMA extends ZodType>(
  selectElementSchema: (element: unknown) => SCHEMA,
) {
  return z.pipe(
    z.array(z.unknown()),
    z.transform((elements: unknown[], context) => {
      const validatedElements: Array<ZodOutput<SCHEMA>> = [];

      for (const [index, element] of elements.entries()) {
        const result = z.safeParse(selectElementSchema(element), element);

        if (!result.success) {
          for (const issue of result.error.issues) {
            // re-report the element's issues with their path in the array:
            context.issues.push({
              ...issue,
              path: [index, ...issue.path],
            } as (typeof context.issues)[number]);
          }

          return z.NEVER;
        }

        validatedElements.push(result.data);
      }

      return validatedElements;
    }),
  );
}
