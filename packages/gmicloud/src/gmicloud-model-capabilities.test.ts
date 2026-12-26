import { describe, expect, it } from 'vitest';
import { gmicloudModelCapabilities } from './gmicloud-model-capabilities';

function chatCapabilities(modelId: string) {
  return gmicloudModelCapabilities(modelId)?.endpoints.chat?.capabilities;
}

describe('gmicloudModelCapabilities', () => {
  it.each([
    { modelId: 'deepseek-ai/DeepSeek-V4-Flash-0731', image: false },
    { modelId: 'moonshotai/kimi-k3', image: true },
    { modelId: 'MiniMaxAI/MiniMax-M3', image: true },
  ])(
    'should report the documented image input and tool calls of $modelId',
    ({ modelId, image }) => {
      const capabilities = chatCapabilities(modelId);

      expect(capabilities?.inputs.image).toBe(image);
      expect(capabilities?.tools).toEqual({ usage: true, streaming: true });
      expect(capabilities?.objectGeneration).toBe('unknown');
    },
  );

  it.each(['Qwen/Qwen3.8-Max', 'zai-org/GLM-5.2-FP8'])(
    'should keep the undocumented capabilities of %s unknown',
    modelId => {
      const capabilities = chatCapabilities(modelId);

      expect(capabilities?.inputs.image).toBe('unknown');
      expect(capabilities?.tools).toEqual({
        usage: 'unknown',
        streaming: 'unknown',
      });
      expect(capabilities?.objectGeneration).toBe('unknown');
    },
  );
});
