import { describe, expect, it } from 'vitest';
import { cohereModelCapabilities } from './cohere-model-capabilities';

describe('cohereModelCapabilities', () => {
  it('should report the chat provider options that a model accepts', () => {
    expect(
      cohereModelCapabilities('command-a-03-2025')?.endpoints.chat
        ?.providerOptions,
    ).toMatchInlineSnapshot(`
      {
        "citationOptions": {
          "description": "How citations are generated for documents.",
          "support": true,
        },
        "logprobs": {
          "description": "Return the log probabilities of the generated tokens.",
          "support": false,
        },
        "priority": {
          "description": "Request processing priority.",
          "support": true,
        },
        "safetyMode": {
          "description": "Safety instruction that is inserted into the prompt.",
          "support": {
            "condition": "'OFF' is not supported.",
          },
        },
        "strictTools": {
          "description": "Force tool calls to follow the tool definitions strictly.",
          "support": true,
        },
        "thinking": {
          "description": "Enable or disable reasoning and set its token budget.",
          "support": false,
        },
      }
    `);
  });

  it('should report log probabilities as a sampling capability', () => {
    expect(
      cohereModelCapabilities('command-r-08-2024')?.endpoints.chat?.capabilities
        .sampling.logprobs,
    ).toBe(true);
    expect(
      cohereModelCapabilities('command-a-03-2025')?.endpoints.chat?.capabilities
        .sampling.logprobs,
    ).toBe(false);
  });
});
