import { safeParseJSON } from '@ai-sdk/provider-utils';
import { describe, expect, it } from 'vitest';
import { inworldErrorDataSchema } from './inworld-error';

describe('inworldErrorDataSchema', () => {
  it('should parse an Inworld gRPC-style error', async () => {
    const error = JSON.stringify({
      code: 5,
      message: 'Unknown voice: John not found!',
      details: [],
    });

    const result = await safeParseJSON({
      text: error,
      schema: inworldErrorDataSchema,
    });

    expect(result).toStrictEqual({
      success: true,
      value: {
        code: 5,
        message: 'Unknown voice: John not found!',
        details: [],
      },
      rawValue: {
        code: 5,
        message: 'Unknown voice: John not found!',
        details: [],
      },
    });
  });

  it('should parse an error with structured details', async () => {
    const error = JSON.stringify({
      code: 3,
      message: 'Unsupported audio encoding.',
      details: [{ '@type': 'type.googleapis.com/google.rpc.BadRequest' }],
    });

    const result = await safeParseJSON({
      text: error,
      schema: inworldErrorDataSchema,
    });

    expect(result.success).toBe(true);
  });

  it('should tolerate a payload without message or details', async () => {
    const result = await safeParseJSON({
      text: JSON.stringify({ code: 16 }),
      schema: inworldErrorDataSchema,
    });

    expect(result.success).toBe(true);
  });
});
