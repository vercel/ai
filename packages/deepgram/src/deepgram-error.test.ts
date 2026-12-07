import { safeParseJSON } from '@ai-sdk/provider-utils';
import {
  deepgramErrorDataSchema,
  deepgramFailedResponseHandler,
} from './deepgram-error';
import { describe, expect, it } from 'vitest';

describe('deepgramErrorDataSchema', () => {
  it('should parse Deepgram resource exhausted error', async () => {
    const error = `
{"error":{"message":"{\\n  \\"error\\": {\\n    \\"code\\": 429,\\n    \\"message\\": \\"Resource has been exhausted (e.g. check quota).\\",\\n    \\"status\\": \\"RESOURCE_EXHAUSTED\\"\\n  }\\n}\\n","code":429}}
`;

    const result = await safeParseJSON({
      text: error,
      schema: deepgramErrorDataSchema,
    });

    expect(result).toStrictEqual({
      success: true,
      value: {
        error: {
          message:
            '{\n  "error": {\n    "code": 429,\n    "message": "Resource has been exhausted (e.g. check quota).",\n    "status": "RESOURCE_EXHAUSTED"\n  }\n}\n',
          code: 429,
        },
      },
      rawValue: {
        error: {
          message:
            '{\n  "error": {\n    "code": 429,\n    "message": "Resource has been exhausted (e.g. check quota).",\n    "status": "RESOURCE_EXHAUSTED"\n  }\n}\n',
          code: 429,
        },
      },
    });
  });

  it('should parse the err_code/err_msg error shape', async () => {
    const error = `{"err_code":"INVALID_QUERY_PARAMETER","err_msg":"Invalid 'model' value of 'aura-2-not-a-real-voice-en'.","request_id":"00000000-0000-0000-0000-000000000000"}`;

    const result = await safeParseJSON({
      text: error,
      schema: deepgramErrorDataSchema,
    });

    expect(result).toStrictEqual({
      success: true,
      value: {
        err_code: 'INVALID_QUERY_PARAMETER',
        err_msg: "Invalid 'model' value of 'aura-2-not-a-real-voice-en'.",
        request_id: '00000000-0000-0000-0000-000000000000',
      },
      rawValue: {
        err_code: 'INVALID_QUERY_PARAMETER',
        err_msg: "Invalid 'model' value of 'aura-2-not-a-real-voice-en'.",
        request_id: '00000000-0000-0000-0000-000000000000',
      },
    });
  });

  it('should parse an auth error without relying on optional fields', async () => {
    const error = `{"err_code":"INVALID_AUTH","err_msg":"Invalid credentials."}`;

    const result = await safeParseJSON({
      text: error,
      schema: deepgramErrorDataSchema,
    });

    expect(result).toStrictEqual({
      success: true,
      value: {
        err_code: 'INVALID_AUTH',
        err_msg: 'Invalid credentials.',
      },
      rawValue: {
        err_code: 'INVALID_AUTH',
        err_msg: 'Invalid credentials.',
      },
    });
  });
});

describe('deepgramFailedResponseHandler', () => {
  async function handle(body: string) {
    const { value } = await deepgramFailedResponseHandler({
      url: 'https://api.deepgram.com/v1/speak',
      requestBodyValues: {},
      response: new Response(body, {
        status: 400,
        statusText: 'Bad Request',
        headers: { 'content-type': 'application/json' },
      }),
    });
    return value;
  }

  it('should use err_msg as the error message', async () => {
    const error = await handle(
      `{"err_code":"INVALID_QUERY_PARAMETER","err_msg":"Invalid 'model' value of 'aura-2'."}`,
    );

    expect(error.message).toBe("Invalid 'model' value of 'aura-2'.");
    expect(error.statusCode).toBe(400);
    expect(error.data).toStrictEqual({
      err_code: 'INVALID_QUERY_PARAMETER',
      err_msg: "Invalid 'model' value of 'aura-2'.",
    });
  });

  it('should keep using error.message for the nested error shape', async () => {
    const error = await handle(
      `{"error":{"message":"Resource has been exhausted.","code":429}}`,
    );

    expect(error.message).toBe('Resource has been exhausted.');
  });

  it('should fall back to the status text for an unrecognized body', async () => {
    const error = await handle(`{"unexpected":true}`);

    expect(error.message).toBe('Bad Request');
  });

  // err_code is required, as in the error schema on main.
  it('should fall back to the status text for an err_msg without err_code', async () => {
    const error = await handle(`{"err_msg":"Invalid credentials."}`);

    expect(error.message).toBe('Bad Request');
    expect(error.data).toBeUndefined();
  });
});
