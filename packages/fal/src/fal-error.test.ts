import { safeParseJSON } from '@ai-sdk/provider-utils';
import { falErrorDataSchema, falQueueFailedResponseHandler } from './fal-error';
import { describe, it, expect } from 'vitest';

describe('falErrorDataSchema', () => {
  it('should parse Fal resource exhausted error', async () => {
    const error = `
{"error":{"message":"{\\n  \\"error\\": {\\n    \\"code\\": 429,\\n    \\"message\\": \\"Resource has been exhausted (e.g. check quota).\\",\\n    \\"status\\": \\"RESOURCE_EXHAUSTED\\"\\n  }\\n}\\n","code":429}}
`;

    const result = await safeParseJSON({
      text: error,
      schema: falErrorDataSchema,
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
});

describe('falQueueFailedResponseHandler', () => {
  const handle = (response: Response) =>
    falQueueFailedResponseHandler({
      response,
      url: 'https://queue.fal.run/request',
      requestBodyValues: {},
    });

  it('should report requests that are still in progress', async () => {
    const { value } = await handle(
      new Response(JSON.stringify({ detail: 'Request is still in progress' }), {
        status: 400,
      }),
    );

    expect(value.message).toBe('Request is still in progress');
  });

  it('should keep the status and body of non-JSON errors', async () => {
    const { value } = await handle(
      new Response('<html>Bad Gateway</html>', {
        status: 502,
        statusText: 'Bad Gateway',
      }),
    );

    expect(value).toMatchObject({
      message: 'Bad Gateway',
      statusCode: 502,
      responseBody: '<html>Bad Gateway</html>',
    });
  });
});
