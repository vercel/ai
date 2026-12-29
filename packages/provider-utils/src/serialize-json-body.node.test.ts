import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { serializeLargeJsonBody } from './serialize-json-body';

describe('serializeLargeJsonBody', () => {
  it('matches JSON.stringify for values from another realm', () => {
    const value = runInNewContext(
      '({ n: new Number(1), s: new String("text"), b: new Boolean(false), d: new Date(0), a: [1, "two"] })',
    );
    const result = serializeLargeJsonBody(value, { largeStringLength: 1 });
    expect(new TextDecoder().decode(result as Uint8Array)).toBe(
      JSON.stringify(value),
    );
  });
});
