import { EXPERIMENTAL_ASYNC_TOOL_EXECUTION } from '@ai-sdk/provider-utils';
import { expect, expectTypeOf, it } from 'vitest';
import { wait_20261101 } from './wait_20261101';

it('keeps the async execution protocol off the public wait tool type', () => {
  const wait = wait_20261101({ maxWaitSeconds: 10 });

  expectTypeOf(wait).not.toHaveProperty('asyncToolExecution');
  expectTypeOf(wait).not.toHaveProperty(EXPERIMENTAL_ASYNC_TOOL_EXECUTION);
  expect(wait).not.toHaveProperty('asyncToolExecution');
  expect(Object.getOwnPropertySymbols({ ...wait })).toContain(
    EXPERIMENTAL_ASYNC_TOOL_EXECUTION,
  );
});
