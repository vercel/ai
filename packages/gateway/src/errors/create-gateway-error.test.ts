import { describe, expect, it } from 'vitest';
import {
  createGatewayErrorFromResponse,
  GatewayAuthenticationError,
  GatewayInvalidRequestError,
  GatewayRateLimitError,
  GatewayModelNotFoundError,
  GatewayInternalServerError,
  GatewayNotFoundError,
  GatewayFailedDependencyError,
  GatewayForbiddenError,
  GatewayBillingError,
  GatewayResponseError,
  type GatewayErrorResponse,
} from './index';
describe('Valid error responses', () => {
  it('should create GatewayAuthenticationError for authentication_error type', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Invalid API key',
        type: 'authentication_error',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 401,
    });

    expect(error).toBeInstanceOf(GatewayAuthenticationError);
    expect(error.message).toContain('Authentication failed');
    expect(error.statusCode).toBe(401);
    expect(error.type).toBe('authentication_error');
  });

  it('should create GatewayInvalidRequestError for invalid_request_error type', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Missing required parameter',
        type: 'invalid_request_error',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 400,
    });

    expect(error).toBeInstanceOf(GatewayInvalidRequestError);
    expect(error.message).toBe('Missing required parameter');
    expect(error.statusCode).toBe(400);
  });

  it('should create GatewayForbiddenError for forbidden type', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Request denied by a routing rule.',
        type: 'forbidden',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 403,
    });

    expect(error).toBeInstanceOf(GatewayForbiddenError);
    expect(error.message).toBe('Request denied by a routing rule.');
    expect(error.statusCode).toBe(403);
    expect(error.type).toBe('forbidden');
    expect((error as GatewayForbiddenError).ruleId).toBeUndefined();
  });

  it('exposes the ruleId on GatewayForbiddenError when present in param', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Request denied by a routing rule.',
        type: 'forbidden',
        param: { ruleId: 'rule_abc123' },
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 403,
    });

    expect(error).toBeInstanceOf(GatewayForbiddenError);
    expect((error as GatewayForbiddenError).ruleId).toBe('rule_abc123');
  });

  it('leaves ruleId undefined when the forbidden param has an unexpected shape', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Request denied by a routing rule.',
        type: 'forbidden',
        param: 'model',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 403,
    });

    expect(error).toBeInstanceOf(GatewayForbiddenError);
    expect((error as GatewayForbiddenError).ruleId).toBeUndefined();
  });

  it('should create GatewayRateLimitError for rate_limit_exceeded type', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Rate limit exceeded. Try again later.',
        type: 'rate_limit_exceeded',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 429,
    });

    expect(error).toBeInstanceOf(GatewayRateLimitError);
    expect(error.message).toBe('Rate limit exceeded. Try again later.');
    expect(error.statusCode).toBe(429);
  });

  it('should create GatewayModelNotFoundError for model_not_found type', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Model not available',
        type: 'model_not_found',
        param: { modelId: 'gpt-ai-sdk-test' }, // Not a real model, just for testing.
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 404,
    });

    expect(error).toBeInstanceOf(GatewayModelNotFoundError);
    expect(error.message).toBe('Model not available');
    expect(error.statusCode).toBe(404);
    expect((error as GatewayModelNotFoundError).modelId).toBe(
      'gpt-ai-sdk-test',
    );
  });

  it('should create GatewayNotFoundError for not_found type', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Async job not found.',
        type: 'not_found',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 404,
    });

    expect(error).toBeInstanceOf(GatewayNotFoundError);
    expect(error.message).toBe('Async job not found.');
    expect(error.statusCode).toBe(404);
    expect(error.type).toBe('not_found');
    expect(error.isRetryable).toBe(false);
  });

  it('should create GatewayModelNotFoundError without modelId for invalid param', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Model not available',
        type: 'model_not_found',
        param: { invalidField: 'value' },
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 404,
    });

    expect(error).toBeInstanceOf(GatewayModelNotFoundError);
    expect((error as GatewayModelNotFoundError).modelId).toBeUndefined();
  });

  it('should create GatewayInternalServerError for internal_server_error type', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Internal server error occurred',
        type: 'internal_server_error',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 500,
    });

    expect(error).toBeInstanceOf(GatewayInternalServerError);
    expect(error.message).toBe('Internal server error occurred');
    expect(error.statusCode).toBe(500);
  });

  it('should create GatewayFailedDependencyError for failed_dependency type', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'A dependency required by the request was unavailable',
        type: 'failed_dependency',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 424,
    });

    expect(error).toBeInstanceOf(GatewayFailedDependencyError);
    expect(error.type).toBe('failed_dependency');
    expect(error.message).toBe(
      'A dependency required by the request was unavailable',
    );
    expect(error.statusCode).toBe(424);
    expect(error.isRetryable).toBe(false);
  });

  it('should create GatewayInternalServerError for unknown error type', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Unknown error occurred',
        type: 'unknown_error_type',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 500,
    });

    expect(error).toBeInstanceOf(GatewayInternalServerError);
    expect(error.message).toBe('Unknown error occurred');
    expect(error.statusCode).toBe(500);
  });
});

describe('Billing error responses', () => {
  it('creates GatewayBillingError for customer_verification_required', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message:
          'AI Gateway requires a valid credit card on file to service requests. Please visit https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai%3Fmodal%3Dadd-credit-card to add a card and unlock your free credits.',
        type: 'customer_verification_required',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 403,
    });

    expect(error).toBeInstanceOf(GatewayBillingError);
    expect(GatewayBillingError.isInstance(error)).toBe(true);
    expect(error.type).toBe('customer_verification_required');
    expect(error.statusCode).toBe(403);
    expect(error.isRetryable).toBe(false);
    expect(error.message).toBe(response.error.message);
    expect((error as GatewayBillingError).actionUrl).toBe(
      'https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai%3Fmodal%3Dadd-credit-card',
    );
  });

  it('creates GatewayBillingError for insufficient_funds', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message:
          'A positive credit balance is required for all requests. Add credits at https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai%3Fmodal%3Dtop-up to continue.',
        type: 'insufficient_funds',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 402,
    });

    expect(error).toBeInstanceOf(GatewayBillingError);
    expect(error.type).toBe('insufficient_funds');
    expect(error.statusCode).toBe(402);
    expect(error.isRetryable).toBe(false);
    expect((error as GatewayBillingError).actionUrl).toBe(
      'https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai%3Fmodal%3Dtop-up',
    );
  });

  it('creates GatewayBillingError without actionUrl when the message has no link', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Budget for this API key has been reached.',
        type: 'quota_for_entity_exceeded',
      },
      generationId: 'gen_123',
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 402,
    });

    expect(error).toBeInstanceOf(GatewayBillingError);
    expect(error.type).toBe('quota_for_entity_exceeded');
    expect(error.generationId).toBe('gen_123');
    expect((error as GatewayBillingError).actionUrl).toBeUndefined();
  });
});

describe('Error response edge cases', () => {
  it('should preserve empty string messages from Gateway', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: '',
        type: 'authentication_error',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 401,
      defaultMessage: 'Custom default message',
    });

    expect(error.message).toContain('Authentication failed');
  });

  it('should use defaultMessage when response message is null', async () => {
    const response = {
      error: {
        message: null,
        type: 'authentication_error',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 401,
      defaultMessage: 'Custom default message',
    });

    // When the response doesn't pass schema validation, it creates a response error
    expect(error).toBeInstanceOf(GatewayResponseError);
    expect(error.message).toBe(
      'Invalid error response format: Custom default message',
    );

    // Verify debugging information is included
    const responseError = error as GatewayResponseError;
    expect(responseError.response).toBe(response);
    expect(responseError.validationError).toBeDefined();
  });

  it('should handle error type as null', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Some error',
        type: null,
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 500,
    });

    expect(error).toBeInstanceOf(GatewayInternalServerError);
  });

  it('should include cause in the created error', async () => {
    const originalCause = new Error('Original network error');
    const response: GatewayErrorResponse = {
      error: {
        message: 'Gateway timeout',
        type: 'internal_server_error',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 504,
      cause: originalCause,
    });

    expect(error.cause).toBe(originalCause);
  });
});

describe('Malformed responses', () => {
  it('should create GatewayResponseError for completely invalid response', async () => {
    const response = {
      invalidField: 'value',
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 500,
    });

    expect(error).toBeInstanceOf(GatewayResponseError);
    expect(error.message).toBe(
      'Invalid error response format: Gateway request failed',
    );
    expect(error.statusCode).toBe(500);

    // Verify debugging information is included
    const responseError = error as GatewayResponseError;
    expect(responseError.response).toBe(response);
    expect(responseError.validationError).toBeDefined();
  });

  it('should create GatewayResponseError for missing error field', async () => {
    const response = {
      data: 'some data',
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 500,
      defaultMessage: 'Custom error message',
    });

    expect(error).toBeInstanceOf(GatewayResponseError);
    expect(error.message).toBe(
      'Invalid error response format: Custom error message',
    );

    // Verify debugging information is included
    const responseError = error as GatewayResponseError;
    expect(responseError.response).toBe(response);
    expect(responseError.validationError).toBeDefined();
  });

  it('should create GatewayResponseError for null response', async () => {
    const response = null;

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 500,
    });

    expect(error).toBeInstanceOf(GatewayResponseError);
    expect(error.message).toBe(
      'Invalid error response format: Gateway request failed',
    );

    // Verify debugging information is included
    const responseError = error as GatewayResponseError;
    expect(responseError.response).toBe(response);
    expect(responseError.validationError).toBeDefined();
  });

  it('should create GatewayResponseError for string response', async () => {
    const response = 'Error string';

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 500,
    });

    expect(error).toBeInstanceOf(GatewayResponseError);
    expect(error.message).toBe(
      'Invalid error response format: Gateway request failed',
    );

    // Verify debugging information is included
    const responseError = error as GatewayResponseError;
    expect(responseError.response).toBe(response);
    expect(responseError.validationError).toBeDefined();
  });

  it('should create GatewayResponseError for array response', async () => {
    const response = ['error', 'array'];

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 500,
    });

    expect(error).toBeInstanceOf(GatewayResponseError);
    expect(error.message).toBe(
      'Invalid error response format: Gateway request failed',
    );

    // Verify debugging information is included
    const responseError = error as GatewayResponseError;
    expect(responseError.response).toBe(response);
    expect(responseError.validationError).toBeDefined();
  });
});

describe('Object parameter validation', () => {
  it('should use default defaultMessage when not provided', async () => {
    const response = {
      invalidField: 'value',
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 500,
    });

    expect(error).toBeInstanceOf(GatewayResponseError);
    expect(error.message).toBe(
      'Invalid error response format: Gateway request failed',
    );

    // Verify debugging information is included
    const responseError = error as GatewayResponseError;
    expect(responseError.response).toBe(response);
    expect(responseError.validationError).toBeDefined();
  });

  it('should handle undefined cause', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Test error',
        type: 'authentication_error',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 401,
      cause: undefined,
    });

    expect(error.cause).toBeUndefined();
  });
});

describe('Complex scenarios', () => {
  it('should handle model_not_found with missing param field', async () => {
    const response: GatewayErrorResponse = {
      error: {
        message: 'Model not found',
        type: 'model_not_found',
        // param field missing
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 404,
    });

    expect(error).toBeInstanceOf(GatewayModelNotFoundError);
    expect((error as GatewayModelNotFoundError).modelId).toBeUndefined();
  });

  it('should handle response with extra fields', async () => {
    const response = {
      error: {
        message: 'Test error',
        type: 'authentication_error',
        code: 'AUTH_FAILED',
        param: null,
        extraField: 'should be ignored',
      },
      metadata: 'should be ignored',
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 401,
    });

    expect(error).toBeInstanceOf(GatewayAuthenticationError);
    expect(error.message).toContain('Authentication failed');
  });

  it('should preserve error properties correctly', async () => {
    const originalCause = new TypeError('Type error');
    const response: GatewayErrorResponse = {
      error: {
        message: 'Rate limit hit',
        type: 'rate_limit_exceeded',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 429,
      defaultMessage: 'Fallback message',
      cause: originalCause,
    });

    expect(error).toBeInstanceOf(GatewayRateLimitError);
    expect(error.message).toBe('Rate limit hit'); // Uses response message, not default
    expect(error.statusCode).toBe(429);
    expect(error.cause).toBe(originalCause);
    expect(error.name).toBe('GatewayRateLimitError');
    expect(error.type).toBe('rate_limit_exceeded');
  });
});

describe('generationId support', () => {
  it('should include generationId in error when present in response', async () => {
    const response = {
      error: {
        message: 'Internal server error',
        type: 'internal_server_error',
      },
      generationId: 'gen_01ABC123XYZ',
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 500,
    });

    expect(error).toBeInstanceOf(GatewayInternalServerError);
    expect(error.generationId).toBe('gen_01ABC123XYZ');
  });

  it('should include generationId in authentication error', async () => {
    const response = {
      error: {
        message: 'Invalid API key',
        type: 'authentication_error',
      },
      generationId: 'gen_01AUTH456',
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 401,
      authMethod: 'api-key',
    });

    expect(error).toBeInstanceOf(GatewayAuthenticationError);
    expect(error.generationId).toBe('gen_01AUTH456');
  });

  it('should include generationId in rate limit error', async () => {
    const response = {
      error: {
        message: 'Rate limit exceeded',
        type: 'rate_limit_exceeded',
      },
      generationId: 'gen_01RATE789',
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 429,
    });

    expect(error).toBeInstanceOf(GatewayRateLimitError);
    expect(error.generationId).toBe('gen_01RATE789');
  });

  it('should include generationId in model not found error', async () => {
    const response = {
      error: {
        message: 'Model not found',
        type: 'model_not_found',
        param: { modelId: 'gpt-5' },
      },
      generationId: 'gen_01MODEL000',
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 404,
    });

    expect(error).toBeInstanceOf(GatewayModelNotFoundError);
    expect(error.generationId).toBe('gen_01MODEL000');
  });

  it('should have undefined generationId when not present in response', async () => {
    const response = {
      error: {
        message: 'Some error',
        type: 'internal_server_error',
      },
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 500,
    });

    expect(error.generationId).toBeUndefined();
  });

  it('should extract generationId from malformed response when possible', async () => {
    const response = {
      invalidField: 'value',
      generationId: 'gen_01MALFORMED',
    };

    const error = await createGatewayErrorFromResponse({
      response,
      statusCode: 500,
    });

    expect(error).toBeInstanceOf(GatewayResponseError);
    expect(error.generationId).toBe('gen_01MALFORMED');
  });
});

describe('authentication_error with authMethod context', () => {
  it('should create contextual error for API key authentication failure', async () => {
    const error = await createGatewayErrorFromResponse({
      response: {
        error: {
          type: 'authentication_error',
          message: 'Invalid API key',
        },
      },
      statusCode: 401,
      authMethod: 'api-key',
    });

    expect(error).toBeInstanceOf(GatewayAuthenticationError);
    expect(error.message).toContain('Invalid API key');
    expect(error.message).toContain('vercel.com/d?to=');
    expect(error.statusCode).toBe(401);
  });

  it('should create contextual error for OIDC authentication failure', async () => {
    const error = await createGatewayErrorFromResponse({
      response: {
        error: {
          type: 'authentication_error',
          message: 'Invalid OIDC token',
        },
      },
      statusCode: 401,
      authMethod: 'oidc',
    });

    expect(error).toBeInstanceOf(GatewayAuthenticationError);
    expect(error.message).toContain('Invalid OIDC token');
    expect(error.message).toContain('npx vercel link');
    expect(error.statusCode).toBe(401);
  });

  it('leaves credential status unknown without authMethod context', async () => {
    const error = await createGatewayErrorFromResponse({
      response: {
        error: {
          type: 'authentication_error',
          message: 'Authentication failed',
        },
      },
      statusCode: 401,
    });

    expect(error).toBeInstanceOf(GatewayAuthenticationError);
    expect(error.message).toContain('Authentication failed');
    expect(
      (error as GatewayAuthenticationError).credentialStatus,
    ).toBeUndefined();
    expect(error.statusCode).toBe(401);
  });
});
