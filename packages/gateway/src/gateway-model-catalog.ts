import {
  buildGatewayModelEntry,
  type GatewayModelCatalogEntry,
  type GatewayModelSpec,
  type GatewayModelType,
} from './gateway-model-catalog-options';

export {
  gatewayProviderOptions,
  type GatewayModelCatalogEntry,
  type GatewayModelProviderOptions,
  type GatewayModelSpec,
  type GatewayModelType,
  type GatewayNamespaceProviderOptions,
} from './gateway-model-catalog-options';

// BEGIN GENERATED GATEWAY MODEL IDS
export const gatewayModelIds = {
  language: [
    'alibaba/qwen-3-14b',
    'alibaba/qwen-3-30b',
    'alibaba/qwen-3-32b',
    'alibaba/qwen3-coder-30b-a3b',
    'alibaba/qwen3-coder-next',
    'alibaba/qwen3-next-80b-a3b-instruct',
    'alibaba/qwen3-vl-instruct',
    'alibaba/qwen3.5-flash',
    'alibaba/qwen3.5-plus',
    'alibaba/qwen3.6-27b',
    'alibaba/qwen3.6-35b-a3b',
    'alibaba/qwen3.6-plus',
    'alibaba/qwen3.7-flash',
    'alibaba/qwen3.7-max',
    'alibaba/qwen3.7-plus',
    'alibaba/qwen3.8-2.4t-a95b',
    'alibaba/qwen3.8-27b',
    'alibaba/qwen3.8-flash',
    'alibaba/qwen3.8-max',
    'alibaba/qwen3.8-max-0902',
    'alibaba/qwen3.8-max-prime',
    'alibaba/qwen3.8-omni-flash',
    'alibaba/qwen4-35b-a3b',
    'alibaba/qwen4-max',
    'amazon/ergo-1.0',
    'amazon/nova-2-lite',
    'amazon/nova-lite',
    'amazon/nova-micro',
    'amazon/nova-pro',
    'anthropic/claude-fable-5',
    'anthropic/claude-fable-5-batch',
    'anthropic/claude-fable-5.1',
    'anthropic/claude-fable-5.1-batch',
    'anthropic/claude-fable-5.2',
    'anthropic/claude-fable-5.2-batch',
    'anthropic/claude-fable-5.2-fast',
    'anthropic/claude-haiku-4.5',
    'anthropic/claude-haiku-4.5-batch',
    'anthropic/claude-haiku-5.5',
    'anthropic/claude-haiku-5.5-batch',
    'anthropic/claude-opus-4.5',
    'anthropic/claude-opus-4.5-batch',
    'anthropic/claude-opus-4.6',
    'anthropic/claude-opus-4.6-batch',
    'anthropic/claude-opus-4.7',
    'anthropic/claude-opus-4.7-batch',
    'anthropic/claude-opus-4.8',
    'anthropic/claude-opus-4.8-batch',
    'anthropic/claude-opus-4.8-fast',
    'anthropic/claude-opus-5',
    'anthropic/claude-opus-5-batch',
    'anthropic/claude-opus-5-fast',
    'anthropic/claude-opus-5.5',
    'anthropic/claude-opus-5.5-batch',
    'anthropic/claude-opus-5.5-fast',
    'anthropic/claude-sonnet-4.5',
    'anthropic/claude-sonnet-4.6',
    'anthropic/claude-sonnet-4.6-batch',
    'anthropic/claude-sonnet-5',
    'anthropic/claude-sonnet-5-batch',
    'anthropic/claude-sonnet-5.5',
    'anthropic/claude-sonnet-5.5-batch',
    'bytedance/seed-2.1-turbo',
    'callstack/apex',
    'cohere/command-a',
    'deepseek/deepseek-r1',
    'deepseek/deepseek-v3.1',
    'deepseek/deepseek-v3.2',
    'deepseek/deepseek-v3.2-thinking',
    'deepseek/deepseek-v4-flash',
    'deepseek/deepseek-v4-flash-0731',
    'deepseek/deepseek-v4-flash-vision-exp',
    'deepseek/deepseek-v4-pro',
    'deepseek/deepseek-v4-pro-0813',
    'deepseek/deepseek-v4.1-flash',
    'deepseek/deepseek-v4.1-flash-1017',
    'deepseek/deepseek-v4.1-flash-1017-fast',
    'deepseek/deepseek-v4.1-flash-1017-ultrafast',
    'deepseek/deepseek-v4.1-flash-fast',
    'elorian/glimpse',
    'fireworks/ember-1',
    'google/gemini-2.5-flash',
    'google/gemini-2.5-flash-image',
    'google/gemini-2.5-flash-lite',
    'google/gemini-2.5-flash-lite-batch',
    'google/gemini-2.5-pro',
    'google/gemini-3-flash',
    'google/gemini-3-flash-batch',
    'google/gemini-3-pro-image',
    'google/gemini-3.1-flash-image',
    'google/gemini-3.1-flash-lite',
    'google/gemini-3.1-flash-lite-batch',
    'google/gemini-3.1-flash-lite-image',
    'google/gemini-3.1-pro-preview',
    'google/gemini-3.1-pro-preview-batch',
    'google/gemini-3.5-flash',
    'google/gemini-3.5-flash-lite',
    'google/gemini-3.5-flash-lite-batch',
    'google/gemini-3.6-flash',
    'google/gemini-3.6-flash-batch',
    'google/gemini-3.7-flash',
    'google/gemini-3.8-flash',
    'google/gemini-4-argon',
    'google/gemini-4-carbon',
    'google/gemini-4-hydrogen',
    'google/gemini-4-neon',
    'google/gemini-4-neon-fast',
    'google/gemini-nano-banana-2.1',
    'google/gemini-nano-banana-3',
    'google/gemini-omni-1.2-flash',
    'google/gemini-omni-flash-preview',
    'google/gemma-4-26b-a4b-it',
    'google/gemma-4-31b-it',
    'humansand/ampersand-v0.1',
    'inception/mercury-3',
    'inclusionai/ling-3.0-flash',
    'inclusionai/ling-3.0-flash-fin',
    'inclusionai/ling-3.0-flash-sante',
    'inclusionai/ling-3.0-flash-vl',
    'inclusionai/ling-3.1-flash',
    'inclusionai/ling-3.1-flash-1019',
    'inference-net/schematron-v2-small',
    'inference-net/schematron-v2-turbo',
    'interfaze/interfaze-beta',
    'liquid/lfm2.5-24b-a2b',
    'meituan/longcat-2.5',
    'meta/llama-3.1-70b',
    'meta/llama-3.1-8b',
    'meta/llama-3.3-70b',
    'meta/llama-4-maverick',
    'meta/llama-4-scout',
    'meta/muse-ember',
    'meta/muse-ember-1.1',
    'meta/muse-glimmer-30b',
    'meta/muse-spark-1.1',
    'meta/muse-spark-1.2',
    'meta/muse-spark-1.2-contributor',
    'meta/muse-spark-1.3',
    'meta/muse-spark-1.3-contributor',
    'meta/muse-spark-open',
    'meta/muse-wonder-1.0',
    'minimax/minimax-m2.1',
    'minimax/minimax-m2.5',
    'minimax/minimax-m2.7',
    'minimax/minimax-m3',
    'minimax/minimax-m3.1-flash',
    'minimax/minimax-m4',
    'mistral/codestral',
    'mistral/ministral-14b',
    'mistral/ministral-3b',
    'mistral/ministral-8b',
    'mistral/mistral-large-3',
    'mistral/mistral-large-4',
    'mistral/mistral-medium-3.5',
    'mistral/mistral-nemo',
    'mistral/mistral-small',
    'mixedbread/toast-1',
    'moonshotai/kimi-k2',
    'moonshotai/kimi-k2.5',
    'moonshotai/kimi-k2.6',
    'moonshotai/kimi-k2.7-code',
    'moonshotai/kimi-k2.7-code-highspeed',
    'moonshotai/kimi-k3',
    'moonshotai/kimi-k3-fast',
    'moonshotai/kimi-k3.1-pro',
    'moonshotai/kimi-k3.1-pro-highspeed',
    'morph/morph-v3-fast',
    'morph/morph-v3-large',
    'nvidia/nemotron-3-super-120b-a12b',
    'nvidia/nemotron-3-ultra-550b-a55b',
    'nvidia/nemotron-3.5-lightning',
    'nvidia/nemotron-3.5-lightning-free',
    'nvidia/nemotron-3.5-super-vl',
    'nvidia/nemotron-nano-12b-v2-vl',
    'nvidia/nemotron-nano-9b-v2',
    'openai/gpt-4.1',
    'openai/gpt-4.1-batch',
    'openai/gpt-4.1-fast',
    'openai/gpt-4.1-mini',
    'openai/gpt-4.1-mini-batch',
    'openai/gpt-4.1-mini-fast',
    'openai/gpt-4.1-nano',
    'openai/gpt-4o',
    'openai/gpt-4o-batch',
    'openai/gpt-4o-fast',
    'openai/gpt-4o-mini',
    'openai/gpt-4o-mini-batch',
    'openai/gpt-4o-mini-fast',
    'openai/gpt-5',
    'openai/gpt-5-batch',
    'openai/gpt-5-codex',
    'openai/gpt-5-fast',
    'openai/gpt-5-mini',
    'openai/gpt-5-mini-batch',
    'openai/gpt-5-mini-fast',
    'openai/gpt-5-nano',
    'openai/gpt-5-nano-batch',
    'openai/gpt-5-pro',
    'openai/gpt-5-pro-batch',
    'openai/gpt-5.1-codex',
    'openai/gpt-5.1-codex-max',
    'openai/gpt-5.1-codex-mini',
    'openai/gpt-5.1-thinking',
    'openai/gpt-5.1-thinking-fast',
    'openai/gpt-5.2',
    'openai/gpt-5.2-batch',
    'openai/gpt-5.2-codex',
    'openai/gpt-5.2-fast',
    'openai/gpt-5.2-pro',
    'openai/gpt-5.3-codex',
    'openai/gpt-5.3-codex-fast',
    'openai/gpt-5.4',
    'openai/gpt-5.4-batch',
    'openai/gpt-5.4-fast',
    'openai/gpt-5.4-mini',
    'openai/gpt-5.4-mini-batch',
    'openai/gpt-5.4-mini-fast',
    'openai/gpt-5.4-nano',
    'openai/gpt-5.4-nano-batch',
    'openai/gpt-5.4-pro',
    'openai/gpt-5.5',
    'openai/gpt-5.5-batch',
    'openai/gpt-5.5-fast',
    'openai/gpt-5.5-pro',
    'openai/gpt-5.5-pro-batch',
    'openai/gpt-5.6-luna',
    'openai/gpt-5.6-luna-batch',
    'openai/gpt-5.6-luna-fast',
    'openai/gpt-5.6-sol',
    'openai/gpt-5.6-sol-batch',
    'openai/gpt-5.6-sol-fast',
    'openai/gpt-5.6-terra',
    'openai/gpt-5.6-terra-batch',
    'openai/gpt-5.6-terra-fast',
    'openai/gpt-6-astra',
    'openai/gpt-6-astra-batch',
    'openai/gpt-6-astra-fast',
    'openai/gpt-6-luna',
    'openai/gpt-6-luna-batch',
    'openai/gpt-6-luna-fast',
    'openai/gpt-6-sol',
    'openai/gpt-6-sol-batch',
    'openai/gpt-6-sol-fast',
    'openai/gpt-6.1-sol',
    'openai/gpt-6.1-sol-batch',
    'openai/gpt-6.1-sol-fast',
    'openai/gpt-6.1-terra',
    'openai/gpt-6.1-terra-fast',
    'openai/gpt-6.2-astra',
    'openai/gpt-6.2-astra-fast',
    'openai/gpt-6.2-sol',
    'openai/gpt-6.2-sol-fast',
    'openai/gpt-oss-120b',
    'openai/gpt-oss-20b',
    'openai/gpt-oss-safeguard-120b',
    'openai/gpt-oss-safeguard-20b',
    'openai/o1',
    'openai/o3',
    'openai/o3-fast',
    'openai/o3-mini',
    'openai/o3-pro',
    'openai/o4-mini',
    'paperinstruments/ultramarine-1-flash',
    'particle/particle-1',
    'perplexity/sonar',
    'quiverai/arrow-2',
    'quiverai/arrow-2-telos',
    'recursive/flint-v1.1',
    'reflection/beam',
    'reflection/beam-contributor',
    'sakana/fugu-max',
    'sakana/fugu-ultra',
    'sakana/fugu-ultra-v2',
    'sakana/namazu',
    'scaledown/scaledown-extract-1',
    'scaledown/scaledown-summarize-1',
    'scaledown/toolcall',
    'spacexai/grok-4.20-multi-agent',
    'spacexai/grok-4.20-multi-agent-batch',
    'spacexai/grok-4.20-multi-agent-beta',
    'spacexai/grok-4.20-non-reasoning',
    'spacexai/grok-4.20-non-reasoning-batch',
    'spacexai/grok-4.20-non-reasoning-beta',
    'spacexai/grok-4.20-reasoning',
    'spacexai/grok-4.20-reasoning-batch',
    'spacexai/grok-4.20-reasoning-beta',
    'spacexai/grok-4.3',
    'spacexai/grok-4.3-batch',
    'spacexai/grok-4.5',
    'spacexai/grok-4.6',
    'spacexai/grok-4.7',
    'stealth/glyph-cluster',
    'stepfun/step-3.7-flash',
    'stepfun/step-5',
    'stepfun/step-5-preview',
    'subquadratic/subq-savant-1.4',
    'tencent/hy-mt2-lite',
    'tencent/hy-mt2-plus',
    'tencent/hy-mt2-pro',
    'tencent/hy3',
    'tencent/hy4',
    'tencent/hy4-flash',
    'tencent/hy4-preview',
    'thinkingmachines/inkling',
    'thinkingmachines/inkling-2-mini',
    'thinkingmachines/inkling-2-small',
    'thinkingmachines/inkling-small',
    'xiaomi/mimo-v2.6-flash',
    'xiaomi/mimo-v2.6-pro',
    'xiaomi/mimo-v2.6-pro-ultraspeed',
    'zai/glm-4.5',
    'zai/glm-4.5-air',
    'zai/glm-4.5v',
    'zai/glm-4.6',
    'zai/glm-4.7',
    'zai/glm-4.7-flash',
    'zai/glm-4.7-flashx',
    'zai/glm-5',
    'zai/glm-5-turbo',
    'zai/glm-5.1',
    'zai/glm-5.2',
    'zai/glm-5.2-fast',
    'zai/glm-5.3',
    'zai/glm-5.3-fast',
    'zai/glm-5.3-flash',
    'zai/glm-5.3-flashx',
    'zai/glm-5.3-flashx-legal',
    'zai/glm-5.4',
    'zai/glm-5v-turbo',
  ],
  embedding: [
    'alibaba/qwen3-embedding-0.6b',
    'alibaba/qwen3-embedding-4b',
    'alibaba/qwen3-embedding-8b',
    'amazon/titan-embed-text-v2',
    'cohere/embed-v4.0',
    'cohere/embed-v5.0-fast',
    'cohere/embed-v5.0-pro',
    'google/gemini-embedding-001',
    'google/gemini-embedding-2',
    'google/text-embedding-005',
    'google/text-multilingual-embedding-002',
    'mistral/codestral-embed',
    'mistral/mistral-embed',
    'openai/text-embedding-3-large',
    'openai/text-embedding-3-small',
    'openai/text-embedding-ada-002',
    'perplexity/pplx-embed-v1-0.6b',
    'perplexity/pplx-embed-v1-4b',
    'voyage/voyage-3-large',
    'voyage/voyage-3.5',
    'voyage/voyage-3.5-lite',
    'voyage/voyage-4',
    'voyage/voyage-4-large',
    'voyage/voyage-4-lite',
    'voyage/voyage-code-2',
    'voyage/voyage-code-3',
    'voyage/voyage-finance-2',
    'voyage/voyage-law-2',
  ],
  decision: [
    'baseten/bison-1',
    'baseten/elephant-1',
    'baseten/groundhog-1',
    'baseten/joey-1',
    'baseten/mammoth-1',
    'convaiinnovations/laya',
    'google/gemini-decision-1',
    'heygen/heygen-decision-1',
    'heygen/heygen-decision-1-turbo',
    'liquid/d1.2',
    'liquid/d1.2-ultra',
    'liquid/d1.3-ultra',
    'microsoft/decision-1.1',
    'microsoft/microsoft-decision-1',
    'modaic/mo',
    'nace-ai/drex-max-v1.2',
    'openai/gpt-6-luna-decisions',
    'parallel/parallel-decisions-fast',
    'perplexity/pplx-decider-flash-v1.2',
    'perplexity/pplx-decider-flash-v1.3',
    'perplexity/pplx-decider-v1.2',
    'perplexity/pplx-decider-v1.3',
    'scaledown/scaledown-classify-1',
    'subquadratic/subq-snap-1.2',
    'typesafe-ai/jev',
    'typesafe-ai/jev-1.13.0',
    'typesafe-ai/jev-1.14.0',
  ],
  extraction: ['scaledown/extract-1'],
  image: [
    'bfl/flux-2-flex',
    'bfl/flux-2-klein-4b',
    'bfl/flux-2-klein-9b',
    'bfl/flux-2-max',
    'bfl/flux-2-pro',
    'bfl/flux-3-image',
    'bfl/flux-3-image-klein',
    'bfl/flux-3.1-image',
    'bfl/flux-kontext-max',
    'bfl/flux-kontext-pro',
    'bfl/flux-pro-1.0-fill',
    'bfl/flux-pro-1.1',
    'bfl/flux-pro-1.1-ultra',
    'bytedance/seedream-4.0',
    'bytedance/seedream-4.5',
    'bytedance/seedream-5.0-lite',
    'bytedance/seedream-5.0-pro',
    'bytedance/seedream-5.5',
    'meta/muse-image-1.0',
    'microsoft/mai-image-2.6',
    'microsoft/mai-image-2.6-flash',
    'microsoft/mai-image-2.7',
    'microsoft/mai-image-2.7-flash',
    'minimax/minimax-h3-image',
    'minimax/minimax-h3-image-highspeed',
    'openai/gpt-image-2',
    'openai/gpt-image-2.5-flare',
    'openai/gpt-image-2.5-sunburst',
    'openai/gpt-image-2.6-flare',
    'openai/gpt-image-2.6-sunburst',
    'recraft/recraft-v2',
    'recraft/recraft-v3',
    'recraft/recraft-v4',
    'recraft/recraft-v4-pro',
    'recraft/recraft-v4.1',
    'recraft/recraft-v4.1-flash',
    'recraft/recraft-v4.1-flash-v2',
    'recraft/recraft-v4.1-pro',
    'recraft/recraft-v4.1-utility',
    'recraft/recraft-v4.1-utility-pro',
    'spacexai/grok-imagine-image',
    'spacexai/grok-imagine-image-2.0',
    'topaz/wonder-3.5',
  ],
  video: [
    'alibaba/wan-v2.5-t2v-preview',
    'alibaba/wan-v2.6-i2v',
    'alibaba/wan-v2.6-i2v-flash',
    'alibaba/wan-v2.6-r2v',
    'alibaba/wan-v2.6-r2v-flash',
    'alibaba/wan-v2.6-t2v',
    'alibaba/wan-v2.7-r2v',
    'alibaba/wan-v2.7-t2v',
    'alibaba/wan-v3.0-video',
    'alibaba/wan-v3.0-video-prime',
    'bfl/flux-3-video',
    'bytedance/seedance-2.0',
    'bytedance/seedance-2.0-fast',
    'bytedance/seedance-2.0-mini',
    'bytedance/seedance-2.5',
    'bytedance/seedance-2.5-flash',
    'bytedance/seedance-v1.0-pro',
    'bytedance/seedance-v1.0-pro-fast',
    'google/veo-3.1-fast-generate-001',
    'google/veo-3.1-generate-001',
    'google/veo-3.1-lite-generate-001',
    'heygen/heygen-video-1',
    'klingai/kling-v2.5-turbo-i2v',
    'klingai/kling-v2.5-turbo-t2v',
    'klingai/kling-v2.6-i2v',
    'klingai/kling-v2.6-motion-control',
    'klingai/kling-v2.6-t2v',
    'klingai/kling-v3.0-i2v',
    'klingai/kling-v3.0-motion-control',
    'klingai/kling-v3.0-t2v',
    'minimax/minimax-h3',
    'minimax/minimax-h3-max',
    'spacexai/grok-imagine-video',
    'spacexai/grok-imagine-video-1.5',
    'spacexai/grok-imagine-video-1.5-lite',
    'topaz/proteus',
    'topaz/starlight-precise-2.6',
  ],
  realtime: [
    'elevenlabs/eleven-realtime-v1-max',
    'elevenlabs/eleven-realtime-v1-mini',
    'google/gemini-3.8-live',
    'google/gemini-3.8-live-extended-thinking',
    'openai/gpt-live-1',
    'openai/gpt-live-1.1',
    'openai/gpt-realtime-1.5',
    'openai/gpt-realtime-2',
    'openai/gpt-realtime-2.1',
    'openai/gpt-realtime-mini',
    'spacexai/grok-voice-3.0',
  ],
  reranking: [
    'cohere/rerank-v3.5',
    'cohere/rerank-v4-fast',
    'cohere/rerank-v4-pro',
    'cohere/rerank-v5-fast',
    'cohere/rerank-v5-pro',
    'voyage/rerank-2.5',
    'voyage/rerank-2.5-lite',
    'voyage/rerank-3',
    'voyage/rerank-3-lite',
  ],
  speech: [
    'assemblyai/tts-1',
    'elevenlabs/eleven-flash-v2',
    'elevenlabs/eleven-flash-v2.5',
    'elevenlabs/eleven-multilingual-v2',
    'elevenlabs/eleven-v3',
    'elevenlabs/eleven-v3-conversational',
    'elevenlabs/eleven-v4',
    'elevenlabs/eleven-v4-turbo',
    'elevenlabs/music-v2',
    'elevenlabs/music-v2.5',
    'elevenlabs/sound-effects-v2',
    'fish-audio/drama-3',
    'fish-audio/s1',
    'fish-audio/s2-pro',
    'fish-audio/s2.1-pro',
    'fish-audio/s3-pro',
    'fish-audio/s3-pro-free',
    'google/gemini-3.8-flash-lite-tts',
    'google/gemini-3.8-flash-tts',
    'microsoft/mai-voice-2',
    'microsoft/mai-voice-2-flash',
    'microsoft/mai-voice-2.1',
    'microsoft/mai-voice-2.1-flash',
    'mistral/voxtral-mini-tts-3',
    'openai/tts-1',
    'openai/tts-1-hd',
    'spacexai/grok-tts',
  ],
  transcription: [
    'assemblyai/stt-3.7',
    'assemblyai/universal-2',
    'elevenlabs/scribe-v2',
    'elevenlabs/scribe-v2-realtime',
    'fish-audio/transcribe-1',
    'fish-audio/transcribe-2-pro',
    'google/gemini-3.5-transcribe',
    'google/gemini-3.5-transcribe-live',
    'microsoft/mai-transcribe-2',
    'microsoft/mai-transcribe-2-streaming',
    'microsoft/mai-transcribe-2.5',
    'mistral/voxtral-mini-transcribe-3',
    'mistral/voxtral-small-transcribe-3',
    'openai/gpt-4o-mini-transcribe',
    'openai/gpt-4o-transcribe',
    'openai/gpt-live-transcribe',
    'openai/gpt-realtime-whisper',
    'openai/gpt-transcribe',
    'openai/whisper-1',
    'spacexai/grok-stt',
  ],
} as const;
// END GENERATED GATEWAY MODEL IDS

/** Known model IDs, derived from the catalog declarations. */
export type GatewayModelIds = {
  [Type in keyof typeof gatewayModelIds]: (typeof gatewayModelIds)[Type][number];
};

/** Union of every known AI Gateway model ID across all modalities. */
export type GatewayCatalogModelId = GatewayModelIds[GatewayModelType];

/**
 * Per-model Gateway routing and option specifications for every model ID in
 * `gatewayModelIds`. Each row declares the public upstream providers serving
 * that model in AI Gateway, its Gateway-specific capabilities, and any
 * per-model overrides relative to its serving providers' default option maps.
 */
export const gatewayModelDefinitions = {
  // language models
  'alibaba/qwen-3-14b': {
    type: 'language',
    providers: ['deepinfra'],
    reasoning: true,
  },
  'alibaba/qwen-3-30b': {
    type: 'language',
    providers: ['deepinfra'],
    reasoning: true,
  },
  'alibaba/qwen-3-32b': {
    type: 'language',
    providers: ['bedrock', 'deepinfra'],
    reasoning: true,
  },
  'alibaba/qwen3-coder-30b-a3b': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: false,
  },
  'alibaba/qwen3-coder-next': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: false,
  },
  'alibaba/qwen3-next-80b-a3b-instruct': {
    type: 'language',
    providers: ['deepinfra'],
    reasoning: false,
  },
  'alibaba/qwen3-vl-instruct': {
    type: 'language',
    providers: ['deepinfra'],
    reasoning: false,
  },
  'alibaba/qwen3.5-flash': {
    type: 'language',
    providers: ['alibaba'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'alibaba/qwen3.5-plus': {
    type: 'language',
    providers: ['alibaba'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'alibaba/qwen3.6-27b': {
    type: 'language',
    providers: ['alibaba'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'alibaba/qwen3.6-35b-a3b': {
    type: 'language',
    providers: ['alibaba', 'parasail'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'alibaba/qwen3.6-plus': {
    type: 'language',
    providers: ['alibaba', 'togetherai'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'alibaba/qwen3.7-flash': {
    type: 'language',
    providers: ['alibaba'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'alibaba/qwen3.7-max': {
    type: 'language',
    providers: ['alibaba'],
    reasoning: true,
    autoCache: 'alibaba',
    overrides: { alibaba: { preserveThinking: true } },
  },
  'alibaba/qwen3.7-plus': {
    type: 'language',
    providers: ['alibaba'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'alibaba/qwen3.8-2.4t-a95b': {
    type: 'language',
    providers: ['fireworks', 'novita'],
    reasoning: true,
  },
  'alibaba/qwen3.8-27b': {
    type: 'language',
    providers: [
      'alibaba',
      'cerebras',
      'deepinfra',
      'novita',
      'parasail',
      'runinfra',
      'wafer',
    ],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'alibaba/qwen3.8-flash': {
    type: 'language',
    providers: ['alibaba'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'alibaba/qwen3.8-max': {
    type: 'language',
    providers: ['alibaba', 'fireworks'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'alibaba/qwen3.8-max-0902': {
    type: 'language',
    providers: ['alibaba'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'alibaba/qwen3.8-max-prime': {
    type: 'language',
    providers: ['alibaba'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'alibaba/qwen3.8-omni-flash': {
    type: 'language',
    providers: ['alibaba'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'alibaba/qwen4-35b-a3b': {
    type: 'language',
    providers: ['alibaba'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'alibaba/qwen4-max': {
    type: 'language',
    providers: ['alibaba'],
    reasoning: true,
    autoCache: 'alibaba',
    overrides: { alibaba: { preserveThinking: true } },
  },
  'amazon/ergo-1.0': {
    type: 'language',
    providers: [
      'bedrock',
      'boundless',
      'inference-net',
      'morph',
      'pareto',
      'relace',
      'wafer',
    ],
    reasoning: true,
  },
  'amazon/nova-2-lite': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: true,
  },
  'amazon/nova-lite': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: false,
  },
  'amazon/nova-micro': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: false,
  },
  'amazon/nova-pro': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: false,
  },
  'anthropic/claude-fable-5': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'vertex'],
    reasoning: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: { anthropic: { taskBudget: 'unknown', speed: false } },
  },
  'anthropic/claude-fable-5-batch': {
    type: 'language',
    providers: ['anthropic'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'anthropic',
    overrides: { anthropic: { taskBudget: 'unknown', speed: false } },
  },
  'anthropic/claude-fable-5.1': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'vertex'],
    reasoning: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: {
      anthropic: {
        structuredOutputMode: {
          condition:
            'Use auto or outputFormat; jsonTool is converted to outputFormat.',
        },
        taskBudget: 'unknown',
        speed: false,
      },
    },
  },
  'anthropic/claude-fable-5.1-batch': {
    type: 'language',
    providers: ['anthropic'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'anthropic',
    overrides: {
      anthropic: {
        structuredOutputMode: {
          condition:
            'Use auto or outputFormat; jsonTool is converted to outputFormat.',
        },
        taskBudget: 'unknown',
        speed: false,
      },
    },
  },
  'anthropic/claude-fable-5.2': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'vertex'],
    reasoning: true,
    fast: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: {
      anthropic: {
        structuredOutputMode: {
          condition:
            'Use auto or outputFormat; jsonTool is converted to outputFormat.',
        },
        taskBudget: 'unknown',
      },
    },
  },
  'anthropic/claude-fable-5.2-batch': {
    type: 'language',
    providers: ['anthropic'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'anthropic',
    overrides: {
      anthropic: {
        structuredOutputMode: {
          condition:
            'Use auto or outputFormat; jsonTool is converted to outputFormat.',
        },
        taskBudget: 'unknown',
      },
    },
  },
  'anthropic/claude-fable-5.2-fast': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'vertex'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: {
      anthropic: {
        structuredOutputMode: {
          condition:
            'Use auto or outputFormat; jsonTool is converted to outputFormat.',
        },
        taskBudget: 'unknown',
      },
    },
  },
  'anthropic/claude-haiku-4.5': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
    reasoning: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: {
      anthropic: {
        midConversationSystemMessages: false,
        effort: false,
        taskBudget: false,
        speed: false,
        inferenceGeo: false,
        compaction: false,
        contextManagement: {
          condition:
            'Use clear_tool_uses_20250919; compaction edits are unsupported.',
        },
        anthropicBeta: {
          condition:
            'Unsupported betas (including thinking-token-count-2026-05-13 on Haiku 4.5) are stripped when routed to Vertex or Bedrock.',
        },
      },
    },
  },
  'anthropic/claude-haiku-4.5-batch': {
    type: 'language',
    providers: ['anthropic'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'anthropic',
    overrides: {
      anthropic: {
        midConversationSystemMessages: false,
        effort: false,
        taskBudget: false,
        speed: false,
        inferenceGeo: false,
        compaction: false,
        contextManagement: {
          condition:
            'Use clear_tool_uses_20250919; compaction edits are unsupported.',
        },
      },
    },
  },
  'anthropic/claude-haiku-5.5': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
    reasoning: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: { anthropic: { taskBudget: 'unknown', speed: false } },
  },
  'anthropic/claude-haiku-5.5-batch': {
    type: 'language',
    providers: ['anthropic'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'anthropic',
    overrides: { anthropic: { taskBudget: 'unknown', speed: false } },
  },
  'anthropic/claude-opus-4.5': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'vertex'],
    reasoning: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: {
      anthropic: {
        midConversationSystemMessages: false,
        taskBudget: false,
        speed: false,
        inferenceGeo: false,
        compaction: false,
        contextManagement: {
          condition:
            'Use clear_tool_uses_20250919; compaction edits are unsupported.',
        },
      },
    },
  },
  'anthropic/claude-opus-4.5-batch': {
    type: 'language',
    providers: ['anthropic'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'anthropic',
    overrides: {
      anthropic: {
        midConversationSystemMessages: false,
        taskBudget: false,
        speed: false,
        inferenceGeo: false,
        compaction: false,
        contextManagement: {
          condition:
            'Use clear_tool_uses_20250919; compaction edits are unsupported.',
        },
      },
    },
  },
  'anthropic/claude-opus-4.6': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'vertex'],
    reasoning: true,
    fast: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: {
      anthropic: { midConversationSystemMessages: false, taskBudget: false },
    },
  },
  'anthropic/claude-opus-4.6-batch': {
    type: 'language',
    providers: ['anthropic'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'anthropic',
    overrides: {
      anthropic: { midConversationSystemMessages: false, taskBudget: false },
    },
  },
  'anthropic/claude-opus-4.7': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'vertex'],
    reasoning: true,
    fast: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: {
      anthropic: { midConversationSystemMessages: false, speed: false },
    },
  },
  'anthropic/claude-opus-4.7-batch': {
    type: 'language',
    providers: ['anthropic'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'anthropic',
    overrides: {
      anthropic: { midConversationSystemMessages: false, speed: false },
    },
  },
  'anthropic/claude-opus-4.8': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
    reasoning: true,
    fast: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: { anthropic: { taskBudget: 'unknown' } },
  },
  'anthropic/claude-opus-4.8-batch': {
    type: 'language',
    providers: ['anthropic'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'anthropic',
    overrides: { anthropic: { taskBudget: 'unknown' } },
  },
  'anthropic/claude-opus-4.8-fast': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: { anthropic: { taskBudget: 'unknown' } },
  },
  'anthropic/claude-opus-5': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
    reasoning: true,
    fast: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: { anthropic: { taskBudget: 'unknown' } },
  },
  'anthropic/claude-opus-5-batch': {
    type: 'language',
    providers: ['anthropic'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'anthropic',
    overrides: { anthropic: { taskBudget: 'unknown' } },
  },
  'anthropic/claude-opus-5-fast': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: { anthropic: { taskBudget: 'unknown' } },
  },
  'anthropic/claude-opus-5.5': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
    reasoning: true,
    fast: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: {
      anthropic: {
        structuredOutputMode: {
          condition:
            'Use auto or outputFormat; jsonTool is converted to outputFormat.',
        },
        taskBudget: 'unknown',
      },
    },
  },
  'anthropic/claude-opus-5.5-batch': {
    type: 'language',
    providers: ['anthropic'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'anthropic',
    overrides: {
      anthropic: {
        structuredOutputMode: {
          condition:
            'Use auto or outputFormat; jsonTool is converted to outputFormat.',
        },
        taskBudget: 'unknown',
      },
    },
  },
  'anthropic/claude-opus-5.5-fast': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: {
      anthropic: {
        structuredOutputMode: {
          condition:
            'Use auto or outputFormat; jsonTool is converted to outputFormat.',
        },
        taskBudget: 'unknown',
      },
    },
  },
  'anthropic/claude-sonnet-4.5': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    overrides: {
      anthropic: {
        midConversationSystemMessages: false,
        effort: false,
        taskBudget: false,
        speed: false,
        inferenceGeo: false,
        compaction: false,
        contextManagement: {
          condition:
            'Use clear_tool_uses_20250919; compaction edits are unsupported.',
        },
      },
    },
  },
  'anthropic/claude-sonnet-4.6': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
    reasoning: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: {
      anthropic: {
        midConversationSystemMessages: false,
        taskBudget: false,
        speed: false,
      },
    },
  },
  'anthropic/claude-sonnet-4.6-batch': {
    type: 'language',
    providers: ['anthropic'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'anthropic',
    overrides: {
      anthropic: {
        midConversationSystemMessages: false,
        taskBudget: false,
        speed: false,
      },
    },
  },
  'anthropic/claude-sonnet-5': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
    reasoning: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: { anthropic: { taskBudget: 'unknown', speed: false } },
  },
  'anthropic/claude-sonnet-5-batch': {
    type: 'language',
    providers: ['anthropic'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'anthropic',
    overrides: { anthropic: { taskBudget: 'unknown', speed: false } },
  },
  'anthropic/claude-sonnet-5.5': {
    type: 'language',
    providers: ['anthropic', 'bedrock', 'claudeaws', 'vertex'],
    reasoning: true,
    autoCache: 'anthropic',
    bedrockAnthropic: true,
    vertexAnthropic: true,
    overrides: {
      anthropic: {
        structuredOutputMode: {
          condition:
            'Use auto or outputFormat; jsonTool is converted to outputFormat.',
        },
        taskBudget: 'unknown',
        speed: false,
      },
    },
  },
  'anthropic/claude-sonnet-5.5-batch': {
    type: 'language',
    providers: ['anthropic'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'anthropic',
    overrides: {
      anthropic: {
        structuredOutputMode: {
          condition:
            'Use auto or outputFormat; jsonTool is converted to outputFormat.',
        },
        taskBudget: 'unknown',
        speed: false,
      },
    },
  },
  'bytedance/seed-2.1-turbo': {
    type: 'language',
    providers: ['bytedance'],
    reasoning: true,
  },
  'callstack/apex': {
    type: 'language',
    providers: ['callstack'],
    reasoning: true,
  },
  'cohere/command-a': {
    type: 'language',
    providers: ['cohere'],
    reasoning: false,
  },
  'deepseek/deepseek-r1': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: true,
  },
  'deepseek/deepseek-v3.1': {
    type: 'language',
    providers: ['deepinfra'],
    reasoning: true,
  },
  'deepseek/deepseek-v3.2': {
    type: 'language',
    providers: ['bedrock', 'deepinfra'],
    reasoning: false,
  },
  'deepseek/deepseek-v3.2-thinking': {
    type: 'language',
    providers: ['bedrock', 'deepinfra'],
    reasoning: true,
  },
  'deepseek/deepseek-v4-flash': {
    type: 'language',
    providers: ['alibaba', 'azure', 'baseten', 'deepinfra', 'novita', 'wafer'],
    reasoning: true,
    autoCache: 'alibaba',
    azureDeepSeek: true,
  },
  'deepseek/deepseek-v4-flash-0731': {
    type: 'language',
    providers: [
      'alibaba',
      'baseten',
      'deepinfra',
      'digitalocean',
      'morph',
      'novita',
      'parasail',
      'relace',
      'runware',
      'streamlake',
      'wafer',
    ],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'deepseek/deepseek-v4-flash-vision-exp': {
    type: 'language',
    providers: ['deepinfra'],
    reasoning: true,
  },
  'deepseek/deepseek-v4-pro': {
    type: 'language',
    providers: [
      'alibaba',
      'azure',
      'baseten',
      'deepinfra',
      'deepseek',
      'novita',
    ],
    reasoning: true,
    autoCache: 'alibaba',
    azureDeepSeek: true,
  },
  'deepseek/deepseek-v4-pro-0813': {
    type: 'language',
    providers: [
      'alibaba',
      'baseten',
      'deepinfra',
      'deepseek',
      'digitalocean',
      'novita',
      'parasail',
      'streamlake',
      'tencent',
    ],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'deepseek/deepseek-v4.1-flash': {
    type: 'language',
    providers: [
      'alibaba',
      'baseten',
      'deepinfra',
      'deepseek',
      'digitalocean',
      'fireworks',
      'inference-net',
      'modal',
      'morph',
      'novita',
      'parasail',
      'pareto',
      'particle',
      'relace',
      'runinfra',
      'runware',
      'tencent',
      'togetherai',
      'vertex',
      'wafer',
    ],
    reasoning: true,
    autoCache: 'alibaba',
    vertexMaas: true,
  },
  'deepseek/deepseek-v4.1-flash-1017': {
    type: 'language',
    providers: [
      'alibaba',
      'baseten',
      'boundless',
      'deepinfra',
      'deepseek',
      'digitalocean',
      'fireworks',
      'inference-net',
      'mistral',
      'morph',
      'nebius',
      'novita',
      'parasail',
      'pareto',
      'particle',
      'relace',
      'runinfra',
      'runware',
      'sail-research',
      'streamlake',
      'subconscious',
      'telnyx',
      'togetherai',
      'wafer',
    ],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'deepseek/deepseek-v4.1-flash-1017-fast': {
    type: 'language',
    providers: ['baseten'],
    reasoning: true,
  },
  'deepseek/deepseek-v4.1-flash-1017-ultrafast': {
    type: 'language',
    providers: ['fireworks'],
    reasoning: true,
  },
  'deepseek/deepseek-v4.1-flash-fast': {
    type: 'language',
    providers: ['baseten'],
    reasoning: true,
  },
  'elorian/glimpse': {
    type: 'language',
    providers: ['elorian'],
    reasoning: true,
  },
  'fireworks/ember-1': {
    type: 'language',
    providers: ['fireworks'],
    reasoning: true,
  },
  'google/gemini-2.5-flash': {
    type: 'language',
    providers: ['vertex'],
    reasoning: true,
    tiers: { vertex: 'flex+priority' },
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-2.5-flash-image': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: false,
    tiers: { google: 'flex+priority', vertex: 'flex' },
  },
  'google/gemini-2.5-flash-lite': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
    tiers: { google: 'flex+priority', vertex: 'flex+priority' },
    overrides: {
      google: {
        responseModalities: { condition: 'Only TEXT output is supported.' },
        thinkingConfig: {
          condition:
            'Supports thinkingBudget and includeThoughts, but not thinkingLevel.',
        },
        imageConfig: false,
      },
    },
  },
  'google/gemini-2.5-flash-lite-batch': {
    type: 'language',
    providers: ['google'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      google: {
        responseModalities: { condition: 'Only TEXT output is supported.' },
        thinkingConfig: {
          condition:
            'Supports thinkingBudget and includeThoughts, but not thinkingLevel.',
        },
        imageConfig: false,
      },
    },
  },
  'google/gemini-2.5-pro': {
    type: 'language',
    providers: ['vertex'],
    reasoning: true,
    tiers: { vertex: 'flex+priority' },
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-3-flash': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
    tiers: { google: 'flex+priority', vertex: 'flex+priority' },
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-3-flash-batch': {
    type: 'language',
    providers: ['google'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-3-pro-image': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: false,
    tiers: { google: 'flex+priority', vertex: 'flex' },
    overrides: {
      google: {
        responseModalities: {
          condition:
            'Supports TEXT, IMAGE, or TEXT and IMAGE together. AUDIO output is not supported.',
        },
        mediaResolution: false,
      },
    },
  },
  'google/gemini-3.1-flash-image': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
    overrides: {
      google: {
        responseModalities: {
          condition:
            'Supports TEXT, IMAGE, or TEXT and IMAGE together. AUDIO output is not supported.',
        },
      },
    },
  },
  'google/gemini-3.1-flash-lite': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
    tiers: { google: 'flex+priority', vertex: 'flex+priority' },
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-3.1-flash-lite-batch': {
    type: 'language',
    providers: ['google'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-3.1-flash-lite-image': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
  },
  'google/gemini-3.1-pro-preview': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
    tiers: { google: 'flex+priority', vertex: 'flex+priority' },
    overrides: {
      google: {
        thinkingConfig: {
          condition:
            'Supports thinking levels and positive budgets. A thinkingBudget of 0 is not supported.',
        },
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-3.1-pro-preview-batch': {
    type: 'language',
    providers: ['google'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      google: {
        thinkingConfig: {
          condition:
            'Supports thinking levels and positive budgets. A thinkingBudget of 0 is not supported.',
        },
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-3.5-flash': {
    type: 'language',
    providers: ['vertex'],
    reasoning: true,
    tiers: { vertex: 'flex+priority' },
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-3.5-flash-lite': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
    tiers: { google: 'flex+priority', vertex: 'flex+priority' },
    overrides: {
      google: {
        thinkingConfig: {
          condition:
            'Supports thinking levels and positive budgets. A thinkingBudget of 0 is not supported.',
        },
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-3.5-flash-lite-batch': {
    type: 'language',
    providers: ['google'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      google: {
        thinkingConfig: {
          condition:
            'Supports thinking levels and positive budgets. A thinkingBudget of 0 is not supported.',
        },
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-3.6-flash': {
    type: 'language',
    providers: ['google'],
    reasoning: true,
    tiers: { google: 'flex+priority' },
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-3.6-flash-batch': {
    type: 'language',
    providers: ['google'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-3.7-flash': {
    type: 'language',
    providers: ['vertex'],
    reasoning: true,
    tiers: { vertex: 'flex+priority' },
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-3.8-flash': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
    tiers: { google: 'flex+priority', vertex: 'flex+priority' },
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-4-argon': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
    tiers: { google: 'flex+priority', vertex: 'priority' },
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-4-carbon': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
    tiers: { google: 'flex+priority', vertex: 'priority' },
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-4-hydrogen': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
    tiers: { google: 'flex+priority', vertex: 'priority' },
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-4-neon': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
    fast: true,
    tiers: { google: 'flex+priority', vertex: 'priority' },
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-4-neon-fast': {
    type: 'language',
    providers: ['google', 'vertex'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { google: 'flex+priority', vertex: 'priority' },
    overrides: {
      google: {
        imageConfig: {
          condition:
            'The Gemini API accepts imageSize, but does not support aspectRatio for this model. Image generation was not verified. 8K imageSize is rejected by Gateway.',
        },
      },
    },
  },
  'google/gemini-nano-banana-2.1': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
    overrides: {
      google: {
        responseModalities: {
          condition:
            'Supports IMAGE or TEXT and IMAGE together. TEXT-only output was not confirmed; AUDIO output is not supported.',
        },
      },
    },
  },
  'google/gemini-nano-banana-3': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
    geminiInteractions: true,
  },
  'google/gemini-omni-1.2-flash': {
    type: 'language',
    providers: ['google', 'vertex'],
    reasoning: true,
    geminiInteractions: true,
  },
  'google/gemini-omni-flash-preview': {
    type: 'language',
    providers: ['vertex'],
    reasoning: true,
    geminiInteractions: true,
  },
  'google/gemma-4-26b-a4b-it': {
    type: 'language',
    providers: ['novita', 'parasail', 'vertex'],
    reasoning: true,
    vertexMaas: true,
  },
  'google/gemma-4-31b-it': {
    type: 'language',
    providers: ['friendli', 'novita', 'parasail'],
    reasoning: true,
  },
  'humansand/ampersand-v0.1': {
    type: 'language',
    providers: ['humansand'],
    reasoning: true,
  },
  'inception/mercury-3': {
    type: 'language',
    providers: ['inception'],
    reasoning: true,
  },
  'inclusionai/ling-3.0-flash': {
    type: 'language',
    providers: ['novita'],
    reasoning: true,
  },
  'inclusionai/ling-3.0-flash-fin': {
    type: 'language',
    providers: ['novita'],
    reasoning: true,
  },
  'inclusionai/ling-3.0-flash-sante': {
    type: 'language',
    providers: ['novita'],
    reasoning: true,
  },
  'inclusionai/ling-3.0-flash-vl': {
    type: 'language',
    providers: ['novita'],
    reasoning: true,
  },
  'inclusionai/ling-3.1-flash': {
    type: 'language',
    providers: ['novita'],
    reasoning: true,
  },
  'inclusionai/ling-3.1-flash-1019': {
    type: 'language',
    providers: ['novita'],
    reasoning: true,
  },
  'inference-net/schematron-v2-small': {
    type: 'language',
    providers: ['inference-net'],
    reasoning: false,
  },
  'inference-net/schematron-v2-turbo': {
    type: 'language',
    providers: ['inference-net'],
    reasoning: false,
  },
  'interfaze/interfaze-beta': {
    type: 'language',
    providers: ['interfaze'],
    reasoning: true,
  },
  'liquid/lfm2.5-24b-a2b': {
    type: 'language',
    providers: ['liquid'],
    reasoning: true,
  },
  'meituan/longcat-2.5': {
    type: 'language',
    providers: ['meituan'],
    reasoning: true,
  },
  'meta/llama-3.1-70b': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: false,
  },
  'meta/llama-3.1-8b': {
    type: 'language',
    providers: ['bedrock', 'novita'],
    reasoning: false,
  },
  'meta/llama-3.3-70b': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: false,
  },
  'meta/llama-4-maverick': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: false,
  },
  'meta/llama-4-scout': {
    type: 'language',
    providers: ['bedrock', 'deepinfra'],
    reasoning: false,
  },
  'meta/muse-ember': { type: 'language', providers: ['meta'], reasoning: true },
  'meta/muse-ember-1.1': {
    type: 'language',
    providers: ['meta'],
    reasoning: true,
  },
  'meta/muse-glimmer-30b': {
    type: 'language',
    providers: ['togetherai'],
    reasoning: true,
  },
  'meta/muse-spark-1.1': {
    type: 'language',
    providers: ['meta'],
    reasoning: true,
  },
  'meta/muse-spark-1.2': {
    type: 'language',
    providers: ['meta'],
    reasoning: true,
  },
  'meta/muse-spark-1.2-contributor': {
    type: 'language',
    providers: ['meta'],
    reasoning: true,
  },
  'meta/muse-spark-1.3': {
    type: 'language',
    providers: ['meta'],
    reasoning: true,
  },
  'meta/muse-spark-1.3-contributor': {
    type: 'language',
    providers: ['meta'],
    reasoning: true,
  },
  'meta/muse-spark-open': {
    type: 'language',
    providers: ['baseten', 'fireworks', 'modal', 'nebius', 'togetherai'],
    reasoning: true,
  },
  'meta/muse-wonder-1.0': {
    type: 'language',
    providers: ['meta'],
    reasoning: true,
  },
  'minimax/minimax-m2.1': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: true,
  },
  'minimax/minimax-m2.5': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: true,
  },
  'minimax/minimax-m2.7': {
    type: 'language',
    providers: ['novita'],
    reasoning: true,
  },
  'minimax/minimax-m3': {
    type: 'language',
    providers: ['fireworks', 'minimax', 'nebius'],
    reasoning: true,
    autoCache: 'anthropic',
  },
  'minimax/minimax-m3.1-flash': {
    type: 'language',
    providers: [
      'digitalocean',
      'fireworks',
      'inference-net',
      'minimax',
      'nebius',
      'novita',
      'parasail',
      'togetherai',
    ],
    reasoning: true,
    autoCache: 'anthropic',
  },
  'minimax/minimax-m4': {
    type: 'language',
    providers: ['minimax'],
    reasoning: true,
    autoCache: 'anthropic',
  },
  'mistral/codestral': {
    type: 'language',
    providers: ['mistral'],
    reasoning: false,
  },
  'mistral/ministral-14b': {
    type: 'language',
    providers: ['mistral'],
    reasoning: false,
  },
  'mistral/ministral-3b': {
    type: 'language',
    providers: ['mistral'],
    reasoning: false,
  },
  'mistral/ministral-8b': {
    type: 'language',
    providers: ['mistral'],
    reasoning: false,
  },
  'mistral/mistral-large-3': {
    type: 'language',
    providers: ['mistral'],
    reasoning: false,
  },
  'mistral/mistral-large-4': {
    type: 'language',
    providers: ['mistral'],
    reasoning: true,
  },
  'mistral/mistral-medium-3.5': {
    type: 'language',
    providers: ['mistral'],
    reasoning: true,
  },
  'mistral/mistral-nemo': {
    type: 'language',
    providers: ['deepinfra'],
    reasoning: false,
  },
  'mistral/mistral-small': {
    type: 'language',
    providers: ['mistral'],
    reasoning: false,
  },
  'mixedbread/toast-1': {
    type: 'language',
    providers: ['mixedbread'],
    reasoning: false,
  },
  'moonshotai/kimi-k2': {
    type: 'language',
    providers: ['novita'],
    reasoning: false,
  },
  'moonshotai/kimi-k2.5': {
    type: 'language',
    providers: ['bedrock', 'novita'],
    reasoning: true,
  },
  'moonshotai/kimi-k2.6': {
    type: 'language',
    providers: ['digitalocean', 'moonshotai', 'novita', 'parasail'],
    reasoning: true,
    overrides: { moonshotai: { reasoningEffort: false } },
  },
  'moonshotai/kimi-k2.7-code': {
    type: 'language',
    providers: ['moonshotai'],
    reasoning: true,
    overrides: { moonshotai: { reasoningEffort: false } },
  },
  'moonshotai/kimi-k2.7-code-highspeed': {
    type: 'language',
    providers: ['moonshotai'],
    reasoning: true,
    overrides: { moonshotai: { reasoningEffort: false } },
  },
  'moonshotai/kimi-k3': {
    type: 'language',
    providers: [
      'alibaba',
      'baseten',
      'bedrock',
      'deepinfra',
      'digitalocean',
      'fireworks',
      'inference-net',
      'modal',
      'moonshotai',
      'morph',
      'nebius',
      'parasail',
      'relace',
      'runware',
      'togetherai',
      'wafer',
    ],
    reasoning: true,
    autoCache: 'alibaba',
    overrides: { moonshotai: { thinking: false } },
  },
  'moonshotai/kimi-k3-fast': {
    type: 'language',
    providers: ['fireworks', 'morph'],
    reasoning: true,
  },
  'moonshotai/kimi-k3.1-pro': {
    type: 'language',
    providers: [
      'alibaba',
      'baseten',
      'boundless',
      'deepinfra',
      'digitalocean',
      'fireworks',
      'inference-net',
      'modal',
      'moonshotai',
      'morph',
      'nebius',
      'parasail',
      'pareto',
      'particle',
      'relace',
      'runware',
      'togetherai',
      'wafer',
    ],
    reasoning: true,
    autoCache: 'alibaba',
    overrides: { moonshotai: { thinking: false } },
  },
  'moonshotai/kimi-k3.1-pro-highspeed': {
    type: 'language',
    providers: ['alibaba', 'bedrock', 'fireworks', 'moonshotai'],
    reasoning: true,
    autoCache: 'alibaba',
    overrides: { moonshotai: { thinking: false } },
  },
  'morph/morph-v3-fast': {
    type: 'language',
    providers: ['morph'],
    reasoning: false,
  },
  'morph/morph-v3-large': {
    type: 'language',
    providers: ['morph'],
    reasoning: false,
  },
  'nvidia/nemotron-3-super-120b-a12b': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: true,
  },
  'nvidia/nemotron-3-ultra-550b-a55b': {
    type: 'language',
    providers: ['baseten', 'deepinfra'],
    reasoning: true,
  },
  'nvidia/nemotron-3.5-lightning': {
    type: 'language',
    providers: ['deepinfra', 'runinfra'],
    reasoning: true,
  },
  'nvidia/nemotron-3.5-lightning-free': {
    type: 'language',
    providers: ['nvidia'],
    reasoning: true,
  },
  'nvidia/nemotron-3.5-super-vl': {
    type: 'language',
    providers: ['baseten', 'deepinfra', 'togetherai'],
    reasoning: true,
  },
  'nvidia/nemotron-nano-12b-v2-vl': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: true,
  },
  'nvidia/nemotron-nano-9b-v2': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: true,
  },
  'openai/gpt-4.1': {
    type: 'language',
    providers: ['azure', 'openai'],
    reasoning: false,
    fast: true,
    tiers: { openai: 'priority' },
    overrides: {
      openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
    },
  },
  'openai/gpt-4.1-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: false,
    overrides: {
      openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
    },
  },
  'openai/gpt-4.1-fast': {
    type: 'language',
    providers: ['azure', 'openai'],
    variant: 'fast',
    reasoning: false,
    fast: true,
    tiers: { openai: 'priority' },
    overrides: {
      openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
    },
  },
  'openai/gpt-4.1-mini': {
    type: 'language',
    providers: ['azure', 'openai'],
    reasoning: false,
    fast: true,
    tiers: { openai: 'priority' },
    overrides: {
      openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
    },
  },
  'openai/gpt-4.1-mini-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: false,
    overrides: {
      openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
    },
  },
  'openai/gpt-4.1-mini-fast': {
    type: 'language',
    providers: ['azure', 'openai'],
    variant: 'fast',
    reasoning: false,
    fast: true,
    tiers: { openai: 'priority' },
    overrides: {
      openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
    },
  },
  'openai/gpt-4.1-nano': {
    type: 'language',
    providers: ['azure'],
    reasoning: false,
  },
  'openai/gpt-4o': {
    type: 'language',
    providers: ['azure', 'openai'],
    reasoning: false,
    fast: true,
    tiers: { openai: 'priority' },
    overrides: {
      openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
    },
  },
  'openai/gpt-4o-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: false,
    overrides: {
      openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
    },
  },
  'openai/gpt-4o-fast': {
    type: 'language',
    providers: ['azure', 'openai'],
    variant: 'fast',
    reasoning: false,
    fast: true,
    tiers: { openai: 'priority' },
    overrides: {
      openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
    },
  },
  'openai/gpt-4o-mini': {
    type: 'language',
    providers: ['azure', 'openai'],
    reasoning: false,
    fast: true,
    tiers: { openai: 'priority' },
    overrides: {
      openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
    },
  },
  'openai/gpt-4o-mini-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: false,
    overrides: {
      openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
    },
  },
  'openai/gpt-4o-mini-fast': {
    type: 'language',
    providers: ['azure', 'openai'],
    variant: 'fast',
    reasoning: false,
    fast: true,
    tiers: { openai: 'priority' },
    overrides: {
      openai: { textVerbosity: { condition: 'Only medium verbosity.' } },
    },
  },
  'openai/gpt-5': {
    type: 'language',
    providers: ['azure', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    overrides: {
      openai: {
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
        logprobs: false,
        reasoningMode: { condition: 'Only standard mode.' },
        reasoningContext: { condition: 'Only auto and current_turn.' },
      },
    },
  },
  'openai/gpt-5-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      openai: {
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
        logprobs: false,
        reasoningMode: { condition: 'Only standard mode.' },
        reasoningContext: { condition: 'Only auto and current_turn.' },
      },
    },
  },
  'openai/gpt-5-codex': {
    type: 'language',
    providers: ['azure'],
    reasoning: true,
  },
  'openai/gpt-5-fast': {
    type: 'language',
    providers: ['azure', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    overrides: {
      openai: {
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
        logprobs: false,
        reasoningMode: { condition: 'Only standard mode.' },
        reasoningContext: { condition: 'Only auto and current_turn.' },
      },
    },
  },
  'openai/gpt-5-mini': {
    type: 'language',
    providers: ['azure', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    overrides: {
      openai: {
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
        logprobs: false,
        reasoningMode: { condition: 'Only standard mode.' },
        reasoningContext: { condition: 'Only auto and current_turn.' },
      },
    },
  },
  'openai/gpt-5-mini-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      openai: {
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
        logprobs: false,
        reasoningMode: { condition: 'Only standard mode.' },
        reasoningContext: { condition: 'Only auto and current_turn.' },
      },
    },
  },
  'openai/gpt-5-mini-fast': {
    type: 'language',
    providers: ['azure', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    overrides: {
      openai: {
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
        logprobs: false,
        reasoningMode: { condition: 'Only standard mode.' },
        reasoningContext: { condition: 'Only auto and current_turn.' },
      },
    },
  },
  'openai/gpt-5-nano': {
    type: 'language',
    providers: ['azure', 'openai'],
    reasoning: true,
    tiers: { openai: 'flex' },
    overrides: {
      openai: {
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
        logprobs: false,
        reasoningMode: { condition: 'Only standard mode.' },
        reasoningContext: { condition: 'Only auto and current_turn.' },
      },
    },
  },
  'openai/gpt-5-nano-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      openai: {
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
        logprobs: false,
        reasoningMode: { condition: 'Only standard mode.' },
        reasoningContext: { condition: 'Only auto and current_turn.' },
      },
    },
  },
  'openai/gpt-5-pro': {
    type: 'language',
    providers: ['openai'],
    reasoning: true,
    overrides: {
      openai: {
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
        logprobs: false,
      },
    },
  },
  'openai/gpt-5-pro-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      openai: {
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
        logprobs: false,
      },
    },
  },
  'openai/gpt-5.1-codex': {
    type: 'language',
    providers: ['azure'],
    reasoning: true,
  },
  'openai/gpt-5.1-codex-max': {
    type: 'language',
    providers: ['azure'],
    reasoning: true,
  },
  'openai/gpt-5.1-codex-mini': {
    type: 'language',
    providers: ['azure'],
    reasoning: true,
  },
  'openai/gpt-5.1-thinking': {
    type: 'language',
    providers: ['azure', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        reasoningMode: { condition: 'Only standard mode.' },
        reasoningContext: { condition: 'Only auto and current_turn.' },
      },
    },
  },
  'openai/gpt-5.1-thinking-fast': {
    type: 'language',
    providers: ['azure', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        reasoningMode: { condition: 'Only standard mode.' },
        reasoningContext: { condition: 'Only auto and current_turn.' },
      },
    },
  },
  'openai/gpt-5.2': {
    type: 'language',
    providers: ['azure', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        reasoningMode: { condition: 'Only standard mode.' },
        reasoningContext: { condition: 'Only auto and current_turn.' },
      },
    },
  },
  'openai/gpt-5.2-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        reasoningMode: { condition: 'Only standard mode.' },
        reasoningContext: { condition: 'Only auto and current_turn.' },
      },
    },
  },
  'openai/gpt-5.2-codex': {
    type: 'language',
    providers: ['azure'],
    reasoning: true,
  },
  'openai/gpt-5.2-fast': {
    type: 'language',
    providers: ['azure', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        reasoningMode: { condition: 'Only standard mode.' },
        reasoningContext: { condition: 'Only auto and current_turn.' },
      },
    },
  },
  'openai/gpt-5.2-pro': {
    type: 'language',
    providers: ['openai'],
    reasoning: true,
    overrides: {
      openai: {
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
        logprobs: false,
        reasoningMode: { condition: 'Only pro mode.' },
        reasoningContext: { condition: 'Only auto and current_turn.' },
      },
    },
  },
  'openai/gpt-5.3-codex': {
    type: 'language',
    providers: ['azure', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'priority' },
  },
  'openai/gpt-5.3-codex-fast': {
    type: 'language',
    providers: ['azure', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'priority' },
  },
  'openai/gpt-5.4': {
    type: 'language',
    providers: ['azure', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        reasoningMode: { condition: 'Only standard mode.' },
      },
    },
  },
  'openai/gpt-5.4-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        reasoningMode: { condition: 'Only standard mode.' },
      },
    },
  },
  'openai/gpt-5.4-fast': {
    type: 'language',
    providers: ['azure', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        reasoningMode: { condition: 'Only standard mode.' },
      },
    },
  },
  'openai/gpt-5.4-mini': {
    type: 'language',
    providers: ['azure', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        reasoningMode: { condition: 'Only standard mode.' },
      },
    },
  },
  'openai/gpt-5.4-mini-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        reasoningMode: { condition: 'Only standard mode.' },
      },
    },
  },
  'openai/gpt-5.4-mini-fast': {
    type: 'language',
    providers: ['azure', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        reasoningMode: { condition: 'Only standard mode.' },
      },
    },
  },
  'openai/gpt-5.4-nano': {
    type: 'language',
    providers: ['azure', 'openai'],
    reasoning: true,
    tiers: { openai: 'flex' },
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        reasoningMode: { condition: 'Only standard mode.' },
      },
    },
  },
  'openai/gpt-5.4-nano-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        reasoningMode: { condition: 'Only standard mode.' },
      },
    },
  },
  'openai/gpt-5.4-pro': {
    type: 'language',
    providers: ['azure', 'openai'],
    reasoning: true,
    tiers: { openai: 'flex' },
    overrides: {
      openai: {
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
        logprobs: false,
        reasoningMode: { condition: 'Only pro mode.' },
      },
    },
  },
  'openai/gpt-5.5': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    bedrockMantle: true,
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheRetention: { condition: 'Only 24h retention.' },
        reasoningMode: { condition: 'Only standard mode.' },
      },
    },
  },
  'openai/gpt-5.5-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheRetention: { condition: 'Only 24h retention.' },
        reasoningMode: { condition: 'Only standard mode.' },
      },
    },
  },
  'openai/gpt-5.5-fast': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    bedrockMantle: true,
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheRetention: { condition: 'Only 24h retention.' },
        reasoningMode: { condition: 'Only standard mode.' },
      },
    },
  },
  'openai/gpt-5.5-pro': {
    type: 'language',
    providers: ['openai'],
    reasoning: true,
    tiers: { openai: 'flex' },
  },
  'openai/gpt-5.5-pro-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
  },
  'openai/gpt-5.6-luna': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    autoCache: 'openai',
    bedrockMantle: true,
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: { condition: 'Only 24h retention.' },
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-5.6-luna-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'openai',
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: { condition: 'Only 24h retention.' },
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-5.6-luna-fast': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    autoCache: 'openai',
    bedrockMantle: true,
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: { condition: 'Only 24h retention.' },
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-5.6-sol': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    autoCache: 'openai',
    bedrockMantle: true,
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: { condition: 'Only 24h retention.' },
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-5.6-sol-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'openai',
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: { condition: 'Only 24h retention.' },
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-5.6-sol-fast': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    autoCache: 'openai',
    bedrockMantle: true,
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: { condition: 'Only 24h retention.' },
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-5.6-terra': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    autoCache: 'openai',
    bedrockMantle: true,
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: { condition: 'Only 24h retention.' },
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-5.6-terra-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'openai',
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: { condition: 'Only 24h retention.' },
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-5.6-terra-fast': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    autoCache: 'openai',
    bedrockMantle: true,
    overrides: {
      openai: {
        include: {
          condition:
            'message.output_text.logprobs requires reasoning effort none.',
        },
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: { condition: 'Only 24h retention.' },
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6-astra': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    bedrockMantle: true,
    overrides: {
      openai: {
        logprobs: false,
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6-astra-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    overrides: {
      openai: {
        logprobs: false,
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6-astra-fast': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    bedrockMantle: true,
    overrides: {
      openai: {
        logprobs: false,
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6-luna': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    autoCache: 'openai',
    bedrockMantle: true,
    overrides: {
      openai: {
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6-luna-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'openai',
    overrides: {
      openai: {
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6-luna-fast': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    autoCache: 'openai',
    bedrockMantle: true,
    overrides: {
      openai: {
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6-sol': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    autoCache: 'openai',
    bedrockMantle: true,
    overrides: {
      openai: {
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6-sol-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'openai',
    overrides: {
      openai: {
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6-sol-fast': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    autoCache: 'openai',
    bedrockMantle: true,
    overrides: {
      openai: {
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6.1-sol': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    autoCache: 'openai',
    bedrockMantle: true,
    overrides: {
      openai: {
        logprobs: false,
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6.1-sol-batch': {
    type: 'language',
    providers: ['openai'],
    variant: 'batch',
    reasoning: true,
    autoCache: 'openai',
    overrides: {
      openai: {
        logprobs: false,
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6.1-sol-fast': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    autoCache: 'openai',
    bedrockMantle: true,
    overrides: {
      openai: {
        logprobs: false,
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6.1-terra': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    bedrockMantle: true,
    overrides: {
      openai: {
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6.1-terra-fast': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    bedrockMantle: true,
    overrides: {
      openai: {
        logprobs: { condition: 'Only when reasoning effort is none.' },
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6.2-astra': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'priority' },
    bedrockMantle: true,
    overrides: {
      openai: {
        logprobs: false,
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6.2-astra-fast': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'priority' },
    bedrockMantle: true,
    overrides: {
      openai: {
        logprobs: false,
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6.2-sol': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'priority' },
    bedrockMantle: true,
    overrides: {
      openai: {
        logprobs: false,
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-6.2-sol-fast': {
    type: 'language',
    providers: ['azure', 'bedrock', 'openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'priority' },
    bedrockMantle: true,
    overrides: {
      openai: {
        logprobs: false,
        promptCacheOptions: true,
        promptCacheRetention: false,
        reasoningEffortUpdate: true,
      },
    },
  },
  'openai/gpt-oss-120b': {
    type: 'language',
    providers: [
      'baseten',
      'bedrock',
      'cerebras',
      'groq',
      'nebius',
      'parasail',
      'togetherai',
    ],
    reasoning: true,
  },
  'openai/gpt-oss-20b': {
    type: 'language',
    providers: ['bedrock', 'deepinfra', 'groq', 'parasail'],
    reasoning: true,
  },
  'openai/gpt-oss-safeguard-120b': {
    type: 'language',
    providers: ['bedrock'],
    reasoning: true,
  },
  'openai/gpt-oss-safeguard-20b': {
    type: 'language',
    providers: ['bedrock', 'groq'],
    reasoning: true,
  },
  'openai/o1': { type: 'language', providers: ['azure'], reasoning: true },
  'openai/o3': {
    type: 'language',
    providers: ['openai'],
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    overrides: {
      openai: {
        logprobs: false,
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
      },
    },
  },
  'openai/o3-fast': {
    type: 'language',
    providers: ['openai'],
    variant: 'fast',
    reasoning: true,
    fast: true,
    tiers: { openai: 'flex+priority' },
    overrides: {
      openai: {
        logprobs: false,
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
      },
    },
  },
  'openai/o3-mini': { type: 'language', providers: ['azure'], reasoning: true },
  'openai/o3-pro': {
    type: 'language',
    providers: ['openai'],
    reasoning: true,
    overrides: {
      openai: {
        logprobs: false,
        include: {
          condition: 'message.output_text.logprobs is not supported.',
        },
      },
    },
  },
  'openai/o4-mini': { type: 'language', providers: ['azure'], reasoning: true },
  'paperinstruments/ultramarine-1-flash': {
    type: 'language',
    providers: ['fireworks'],
    reasoning: true,
  },
  'particle/particle-1': {
    type: 'language',
    providers: ['particle'],
    reasoning: true,
  },
  'perplexity/sonar': {
    type: 'language',
    providers: ['perplexity'],
    reasoning: true,
  },
  'quiverai/arrow-2': {
    type: 'language',
    providers: ['quiverai'],
    reasoning: true,
  },
  'quiverai/arrow-2-telos': {
    type: 'language',
    providers: ['quiverai'],
    reasoning: true,
  },
  'recursive/flint-v1.1': {
    type: 'language',
    providers: ['recursive'],
    reasoning: true,
  },
  'reflection/beam': {
    type: 'language',
    providers: ['baseten', 'nebius', 'reflection', 'togetherai'],
    reasoning: true,
  },
  'reflection/beam-contributor': {
    type: 'language',
    providers: ['reflection'],
    reasoning: true,
  },
  'sakana/fugu-max': {
    type: 'language',
    providers: ['sakana'],
    reasoning: true,
  },
  'sakana/fugu-ultra': {
    type: 'language',
    providers: ['sakana'],
    reasoning: true,
  },
  'sakana/fugu-ultra-v2': {
    type: 'language',
    providers: ['sakana'],
    reasoning: true,
  },
  'sakana/namazu': { type: 'language', providers: ['sakana'], reasoning: true },
  'scaledown/scaledown-extract-1': {
    type: 'language',
    providers: ['scaledown'],
    reasoning: false,
  },
  'scaledown/scaledown-summarize-1': {
    type: 'language',
    providers: ['scaledown'],
    reasoning: false,
  },
  'scaledown/toolcall': {
    type: 'language',
    providers: ['scaledown'],
    reasoning: false,
  },
  'spacexai/grok-4.20-multi-agent': {
    type: 'language',
    providers: ['xai'],
    reasoning: true,
    tiers: { xai: 'priority' },
  },
  'spacexai/grok-4.20-multi-agent-batch': {
    type: 'language',
    providers: ['xai'],
    variant: 'batch',
    reasoning: true,
  },
  'spacexai/grok-4.20-multi-agent-beta': {
    type: 'language',
    providers: ['xai'],
    reasoning: true,
  },
  'spacexai/grok-4.20-non-reasoning': {
    type: 'language',
    providers: ['vertex', 'xai'],
    reasoning: false,
    tiers: { xai: 'priority' },
    vertexXai: true,
    overrides: { xai: { reasoningEffort: false } },
  },
  'spacexai/grok-4.20-non-reasoning-batch': {
    type: 'language',
    providers: ['xai'],
    variant: 'batch',
    reasoning: false,
    overrides: { xai: { reasoningEffort: false } },
  },
  'spacexai/grok-4.20-non-reasoning-beta': {
    type: 'language',
    providers: ['xai'],
    reasoning: false,
    overrides: { xai: { reasoningEffort: false } },
  },
  'spacexai/grok-4.20-reasoning': {
    type: 'language',
    providers: ['vertex', 'xai'],
    reasoning: true,
    tiers: { xai: 'priority' },
    vertexXai: true,
    overrides: { xai: { reasoningEffort: false } },
  },
  'spacexai/grok-4.20-reasoning-batch': {
    type: 'language',
    providers: ['xai'],
    variant: 'batch',
    reasoning: true,
    overrides: { xai: { reasoningEffort: false } },
  },
  'spacexai/grok-4.20-reasoning-beta': {
    type: 'language',
    providers: ['xai'],
    reasoning: true,
    overrides: { xai: { reasoningEffort: false } },
  },
  'spacexai/grok-4.3': {
    type: 'language',
    providers: ['vertex', 'xai'],
    reasoning: true,
    tiers: { xai: 'priority' },
    vertexXai: true,
  },
  'spacexai/grok-4.3-batch': {
    type: 'language',
    providers: ['xai'],
    variant: 'batch',
    reasoning: true,
  },
  'spacexai/grok-4.5': {
    type: 'language',
    providers: ['xai'],
    reasoning: true,
    tiers: { xai: 'priority' },
  },
  'spacexai/grok-4.6': {
    type: 'language',
    providers: ['bedrock', 'xai'],
    reasoning: true,
    tiers: { xai: 'priority' },
  },
  'spacexai/grok-4.7': {
    type: 'language',
    providers: ['bedrock', 'vertex', 'xai'],
    reasoning: true,
    tiers: { xai: 'priority' },
    vertexXai: true,
  },
  'stealth/glyph-cluster': {
    type: 'language',
    providers: ['stealth'],
    reasoning: true,
  },
  'stepfun/step-3.7-flash': {
    type: 'language',
    providers: ['stepfun'],
    reasoning: true,
  },
  'stepfun/step-5': {
    type: 'language',
    providers: ['stepfun'],
    reasoning: true,
  },
  'stepfun/step-5-preview': {
    type: 'language',
    providers: ['stepfun', 'tencent'],
    reasoning: true,
  },
  'subquadratic/subq-savant-1.4': {
    type: 'language',
    providers: ['subquadratic'],
    reasoning: true,
  },
  'tencent/hy-mt2-lite': {
    type: 'language',
    providers: ['tencent'],
    reasoning: false,
  },
  'tencent/hy-mt2-plus': {
    type: 'language',
    providers: ['tencent'],
    reasoning: false,
  },
  'tencent/hy-mt2-pro': {
    type: 'language',
    providers: ['tencent'],
    reasoning: false,
  },
  'tencent/hy3': {
    type: 'language',
    providers: ['novita', 'tencent'],
    reasoning: true,
  },
  'tencent/hy4': { type: 'language', providers: ['tencent'], reasoning: true },
  'tencent/hy4-flash': {
    type: 'language',
    providers: ['fireworks', 'tencent'],
    reasoning: true,
  },
  'tencent/hy4-preview': {
    type: 'language',
    providers: ['tencent'],
    reasoning: true,
  },
  'thinkingmachines/inkling': {
    type: 'language',
    providers: ['thinkingmachines', 'togetherai'],
    reasoning: true,
  },
  'thinkingmachines/inkling-2-mini': {
    type: 'language',
    providers: ['boundless', 'deepinfra', 'fireworks'],
    reasoning: true,
  },
  'thinkingmachines/inkling-2-small': {
    type: 'language',
    providers: ['deepinfra', 'fireworks', 'modal', 'nebius', 'togetherai'],
    reasoning: true,
  },
  'thinkingmachines/inkling-small': {
    type: 'language',
    providers: ['deepinfra', 'thinkingmachines'],
    reasoning: true,
  },
  'xiaomi/mimo-v2.6-flash': {
    type: 'language',
    providers: ['boundless', 'deepinfra', 'novita', 'tencent', 'xiaomi'],
    reasoning: true,
  },
  'xiaomi/mimo-v2.6-pro': {
    type: 'language',
    providers: ['deepinfra', 'novita', 'tencent', 'xiaomi'],
    reasoning: true,
  },
  'xiaomi/mimo-v2.6-pro-ultraspeed': {
    type: 'language',
    providers: ['xiaomi'],
    reasoning: true,
  },
  'zai/glm-4.5': { type: 'language', providers: ['zai'], reasoning: true },
  'zai/glm-4.5-air': { type: 'language', providers: ['zai'], reasoning: true },
  'zai/glm-4.5v': {
    type: 'language',
    providers: ['novita', 'zai'],
    reasoning: true,
  },
  'zai/glm-4.6': {
    type: 'language',
    providers: ['deepinfra', 'novita', 'zai'],
    reasoning: true,
  },
  'zai/glm-4.7': {
    type: 'language',
    providers: ['bedrock', 'deepinfra', 'novita', 'zai'],
    reasoning: true,
  },
  'zai/glm-4.7-flash': {
    type: 'language',
    providers: ['bedrock', 'zai'],
    reasoning: true,
  },
  'zai/glm-4.7-flashx': {
    type: 'language',
    providers: ['zai'],
    reasoning: true,
  },
  'zai/glm-5': {
    type: 'language',
    providers: ['bedrock', 'novita', 'zai'],
    reasoning: true,
  },
  'zai/glm-5-turbo': { type: 'language', providers: ['zai'], reasoning: true },
  'zai/glm-5.1': {
    type: 'language',
    providers: ['novita', 'zai'],
    reasoning: true,
  },
  'zai/glm-5.2': {
    type: 'language',
    providers: [
      'alibaba',
      'baseten',
      'deepinfra',
      'digitalocean',
      'friendli',
      'nebius',
      'novita',
      'parasail',
      'runware',
      'streamlake',
      'tencent',
      'togetherai',
      'wafer',
      'zai',
    ],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'zai/glm-5.2-fast': {
    type: 'language',
    providers: ['alibaba', 'baseten'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'zai/glm-5.3': {
    type: 'language',
    providers: [
      'alibaba',
      'baseten',
      'bedrock',
      'crusoe',
      'deepinfra',
      'digitalocean',
      'fireworks',
      'friendli',
      'inference-net',
      'mistral',
      'modal',
      'morph',
      'novita',
      'parasail',
      'piris',
      'relace',
      'runinfra',
      'runware',
      'sail-research',
      'scx-ai',
      'streamlake',
      'subconscious',
      'telnyx',
      'tencent',
      'togetherai',
      'wafer',
      'zai',
    ],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'zai/glm-5.3-fast': {
    type: 'language',
    providers: ['alibaba', 'baseten'],
    reasoning: true,
    autoCache: 'alibaba',
  },
  'zai/glm-5.3-flash': {
    type: 'language',
    providers: [
      'baseten',
      'boundless',
      'deepinfra',
      'digitalocean',
      'fireworks',
      'friendli',
      'inference-net',
      'mistral',
      'modal',
      'morph',
      'nebius',
      'novita',
      'parasail',
      'pareto',
      'particle',
      'piris',
      'relace',
      'runinfra',
      'runware',
      'sail-research',
      'streamlake',
      'telnyx',
      'tencent',
      'togetherai',
      'wafer',
      'zai',
    ],
    reasoning: true,
  },
  'zai/glm-5.3-flashx': {
    type: 'language',
    providers: ['zai'],
    reasoning: true,
  },
  'zai/glm-5.3-flashx-legal': {
    type: 'language',
    providers: ['zai'],
    reasoning: true,
  },
  'zai/glm-5.4': {
    type: 'language',
    providers: [
      'baseten',
      'bedrock',
      'friendli',
      'mistral',
      'modal',
      'scx-ai',
      'zai',
    ],
    reasoning: true,
  },
  'zai/glm-5v-turbo': { type: 'language', providers: ['zai'], reasoning: true },
  // embedding models
  'alibaba/qwen3-embedding-0.6b': {
    type: 'embedding',
    providers: ['deepinfra'],
  },
  'alibaba/qwen3-embedding-4b': { type: 'embedding', providers: ['deepinfra'] },
  'alibaba/qwen3-embedding-8b': {
    type: 'embedding',
    providers: ['deepinfra', 'nebius'],
  },
  'amazon/titan-embed-text-v2': { type: 'embedding', providers: ['bedrock'] },
  'cohere/embed-v4.0': { type: 'embedding', providers: ['bedrock', 'cohere'] },
  'cohere/embed-v5.0-fast': { type: 'embedding', providers: ['cohere'] },
  'cohere/embed-v5.0-pro': { type: 'embedding', providers: ['cohere'] },
  'google/gemini-embedding-001': {
    type: 'embedding',
    providers: ['google', 'vertex'],
    overrides: {
      google: { content: false },
      vertex: { content: false },
      googleVertex: { content: false },
    },
  },
  'google/gemini-embedding-2': {
    type: 'embedding',
    providers: ['google', 'vertex'],
  },
  'google/text-embedding-005': { type: 'embedding', providers: ['vertex'] },
  'google/text-multilingual-embedding-002': {
    type: 'embedding',
    providers: ['vertex'],
  },
  'mistral/codestral-embed': { type: 'embedding', providers: ['mistral'] },
  'mistral/mistral-embed': {
    type: 'embedding',
    providers: ['mistral'],
    overrides: { mistral: { outputDimension: false, outputDtype: false } },
  },
  'openai/text-embedding-3-large': {
    type: 'embedding',
    providers: ['azure', 'openai'],
  },
  'openai/text-embedding-3-small': {
    type: 'embedding',
    providers: ['azure', 'openai'],
  },
  'openai/text-embedding-ada-002': {
    type: 'embedding',
    providers: ['azure', 'openai'],
  },
  'perplexity/pplx-embed-v1-0.6b': {
    type: 'embedding',
    providers: ['perplexity'],
  },
  'perplexity/pplx-embed-v1-4b': {
    type: 'embedding',
    providers: ['perplexity'],
  },
  'voyage/voyage-3-large': { type: 'embedding', providers: ['voyage'] },
  'voyage/voyage-3.5': { type: 'embedding', providers: ['voyage'] },
  'voyage/voyage-3.5-lite': { type: 'embedding', providers: ['voyage'] },
  'voyage/voyage-4': { type: 'embedding', providers: ['voyage'] },
  'voyage/voyage-4-large': { type: 'embedding', providers: ['voyage'] },
  'voyage/voyage-4-lite': { type: 'embedding', providers: ['voyage'] },
  'voyage/voyage-code-2': { type: 'embedding', providers: ['voyage'] },
  'voyage/voyage-code-3': { type: 'embedding', providers: ['voyage'] },
  'voyage/voyage-finance-2': { type: 'embedding', providers: ['voyage'] },
  'voyage/voyage-law-2': { type: 'embedding', providers: ['voyage'] },
  // decision models
  'baseten/bison-1': { type: 'decision', providers: ['baseten'] },
  'baseten/elephant-1': { type: 'decision', providers: ['baseten'] },
  'baseten/groundhog-1': { type: 'decision', providers: ['baseten'] },
  'baseten/joey-1': { type: 'decision', providers: ['baseten'] },
  'baseten/mammoth-1': { type: 'decision', providers: ['baseten'] },
  'convaiinnovations/laya': { type: 'decision', providers: ['boundless'] },
  'google/gemini-decision-1': { type: 'decision', providers: ['google'] },
  'heygen/heygen-decision-1': { type: 'decision', providers: ['heygen'] },
  'heygen/heygen-decision-1-turbo': { type: 'decision', providers: ['heygen'] },
  'liquid/d1.2': { type: 'decision', providers: ['liquid'] },
  'liquid/d1.2-ultra': { type: 'decision', providers: ['liquid'] },
  'liquid/d1.3-ultra': { type: 'decision', providers: ['liquid'] },
  'microsoft/decision-1.1': {
    type: 'decision',
    providers: ['azure'],
    azureTypesafe: true,
  },
  'microsoft/microsoft-decision-1': {
    type: 'decision',
    providers: ['azure'],
    azureTypesafe: true,
  },
  'modaic/mo': { type: 'decision', providers: ['modaic'] },
  'nace-ai/drex-max-v1.2': { type: 'decision', providers: ['nace-ai'] },
  'openai/gpt-6-luna-decisions': { type: 'decision', providers: ['openai'] },
  'parallel/parallel-decisions-fast': {
    type: 'decision',
    providers: ['parallel'],
  },
  'perplexity/pplx-decider-flash-v1.2': {
    type: 'decision',
    providers: ['perplexity'],
  },
  'perplexity/pplx-decider-flash-v1.3': {
    type: 'decision',
    providers: ['perplexity'],
  },
  'perplexity/pplx-decider-v1.2': {
    type: 'decision',
    providers: ['perplexity'],
  },
  'perplexity/pplx-decider-v1.3': {
    type: 'decision',
    providers: ['perplexity'],
  },
  'scaledown/scaledown-classify-1': {
    type: 'decision',
    providers: ['scaledown'],
  },
  'subquadratic/subq-snap-1.2': {
    type: 'decision',
    providers: ['subquadratic'],
  },
  'typesafe-ai/jev': { type: 'decision', providers: ['typesafe-ai'] },
  'typesafe-ai/jev-1.13.0': {
    type: 'decision',
    providers: ['digitalocean', 'typesafe-ai'],
  },
  'typesafe-ai/jev-1.14.0': { type: 'decision', providers: ['typesafe-ai'] },
  // extraction models
  'scaledown/extract-1': { type: 'extraction', providers: ['scaledown'] },
  // image models
  'bfl/flux-2-flex': { type: 'image', providers: ['bfl'] },
  'bfl/flux-2-klein-4b': { type: 'image', providers: ['bfl'] },
  'bfl/flux-2-klein-9b': { type: 'image', providers: ['bfl'] },
  'bfl/flux-2-max': { type: 'image', providers: ['bfl'] },
  'bfl/flux-2-pro': { type: 'image', providers: ['bfl'] },
  'bfl/flux-3-image': { type: 'image', providers: ['bfl'] },
  'bfl/flux-3-image-klein': { type: 'image', providers: ['bfl'] },
  'bfl/flux-3.1-image': { type: 'image', providers: ['bfl'] },
  'bfl/flux-kontext-max': { type: 'image', providers: ['bfl'] },
  'bfl/flux-kontext-pro': { type: 'image', providers: ['bfl', 'prodia'] },
  'bfl/flux-pro-1.0-fill': { type: 'image', providers: ['bfl'] },
  'bfl/flux-pro-1.1': { type: 'image', providers: ['bfl'] },
  'bfl/flux-pro-1.1-ultra': { type: 'image', providers: ['bfl'] },
  'bytedance/seedream-4.0': { type: 'image', providers: ['bytedance'] },
  'bytedance/seedream-4.5': { type: 'image', providers: ['bytedance'] },
  'bytedance/seedream-5.0-lite': { type: 'image', providers: ['bytedance'] },
  'bytedance/seedream-5.0-pro': { type: 'image', providers: ['bytedance'] },
  'bytedance/seedream-5.5': { type: 'image', providers: ['bytedance'] },
  'meta/muse-image-1.0': { type: 'image', providers: ['meta'] },
  'microsoft/mai-image-2.6': {
    type: 'image',
    providers: ['azure'],
    azureMai: true,
    overrides: { azure: { background: false } },
  },
  'microsoft/mai-image-2.6-flash': {
    type: 'image',
    providers: ['azure'],
    azureMai: true,
    overrides: { azure: { background: false } },
  },
  'microsoft/mai-image-2.7': {
    type: 'image',
    providers: ['azure'],
    azureMai: true,
    overrides: {
      azure: {
        background: {
          condition:
            'Also copied from providerOptions.openai.background when azure.background is unset.',
        },
      },
      openai: {
        background: {
          condition:
            'Copied to azure.background on MAI Image 2.7 when azure.background is unset.',
        },
      },
    },
  },
  'microsoft/mai-image-2.7-flash': {
    type: 'image',
    providers: ['azure'],
    azureMai: true,
    overrides: {
      azure: {
        background: {
          condition:
            'Also copied from providerOptions.openai.background when azure.background is unset.',
        },
      },
      openai: {
        background: {
          condition:
            'Copied to azure.background on MAI Image 2.7 when azure.background is unset.',
        },
      },
    },
  },
  'minimax/minimax-h3-image': { type: 'image', providers: ['minimax'] },
  'minimax/minimax-h3-image-highspeed': {
    type: 'image',
    providers: ['minimax'],
  },
  'openai/gpt-image-2': { type: 'image', providers: ['openai'] },
  'openai/gpt-image-2.5-flare': { type: 'image', providers: ['openai'] },
  'openai/gpt-image-2.5-sunburst': { type: 'image', providers: ['openai'] },
  'openai/gpt-image-2.6-flare': { type: 'image', providers: ['openai'] },
  'openai/gpt-image-2.6-sunburst': { type: 'image', providers: ['openai'] },
  'recraft/recraft-v2': { type: 'image', providers: ['recraft'] },
  'recraft/recraft-v3': { type: 'image', providers: ['recraft'] },
  'recraft/recraft-v4': { type: 'image', providers: ['recraft'] },
  'recraft/recraft-v4-pro': { type: 'image', providers: ['recraft'] },
  'recraft/recraft-v4.1': { type: 'image', providers: ['recraft'] },
  'recraft/recraft-v4.1-flash': { type: 'image', providers: ['recraft'] },
  'recraft/recraft-v4.1-flash-v2': { type: 'image', providers: ['recraft'] },
  'recraft/recraft-v4.1-pro': { type: 'image', providers: ['recraft'] },
  'recraft/recraft-v4.1-utility': { type: 'image', providers: ['recraft'] },
  'recraft/recraft-v4.1-utility-pro': { type: 'image', providers: ['recraft'] },
  'spacexai/grok-imagine-image': {
    type: 'image',
    providers: ['xai'],
    overrides: {
      xai: {
        quality: {
          condition: 'Accepts low, medium, and high; auto is rejected.',
        },
      },
    },
  },
  'spacexai/grok-imagine-image-2.0': {
    type: 'image',
    providers: ['xai'],
    overrides: {
      xai: {
        quality: {
          condition: 'Accepts low, medium, and auto; high is rejected.',
        },
      },
    },
  },
  'topaz/wonder-3.5': { type: 'image', providers: ['topaz'] },
  // video models
  'alibaba/wan-v2.5-t2v-preview': {
    type: 'video',
    providers: ['alibaba'],
    overrides: {
      alibaba: {
        media: false,
        ratio: false,
        referenceTaskType: false,
        returnLastFrame: false,
        outputFormat: false,
      },
    },
  },
  'alibaba/wan-v2.6-i2v': {
    type: 'video',
    providers: ['alibaba'],
    overrides: {
      alibaba: {
        media: false,
        ratio: false,
        referenceTaskType: false,
        returnLastFrame: false,
        outputFormat: false,
      },
    },
  },
  'alibaba/wan-v2.6-i2v-flash': {
    type: 'video',
    providers: ['alibaba'],
    overrides: {
      alibaba: {
        media: false,
        ratio: false,
        referenceTaskType: false,
        returnLastFrame: false,
        outputFormat: false,
      },
    },
  },
  'alibaba/wan-v2.6-r2v': {
    type: 'video',
    providers: ['alibaba'],
    overrides: {
      alibaba: {
        media: false,
        ratio: false,
        referenceTaskType: false,
        returnLastFrame: false,
        outputFormat: false,
      },
    },
  },
  'alibaba/wan-v2.6-r2v-flash': {
    type: 'video',
    providers: ['alibaba'],
    overrides: {
      alibaba: {
        media: false,
        ratio: false,
        referenceTaskType: false,
        returnLastFrame: false,
        outputFormat: false,
      },
    },
  },
  'alibaba/wan-v2.6-t2v': {
    type: 'video',
    providers: ['alibaba'],
    overrides: {
      alibaba: {
        media: false,
        ratio: false,
        referenceTaskType: false,
        returnLastFrame: false,
        outputFormat: false,
      },
    },
  },
  'alibaba/wan-v2.7-r2v': {
    type: 'video',
    providers: ['alibaba'],
    overrides: {
      alibaba: {
        shotType: false,
        audio: false,
        referenceTaskType: false,
        returnLastFrame: false,
        outputFormat: false,
      },
    },
  },
  'alibaba/wan-v2.7-t2v': {
    type: 'video',
    providers: ['alibaba'],
    overrides: {
      alibaba: {
        shotType: false,
        audio: false,
        referenceTaskType: false,
        returnLastFrame: false,
        outputFormat: false,
      },
    },
  },
  'alibaba/wan-v3.0-video': {
    type: 'video',
    providers: ['alibaba'],
    overrides: { alibaba: { shotType: false } },
  },
  'alibaba/wan-v3.0-video-prime': {
    type: 'video',
    providers: ['alibaba'],
    overrides: { alibaba: { shotType: false } },
  },
  'bfl/flux-3-video': { type: 'video', providers: ['bfl'] },
  'bytedance/seedance-2.0': {
    type: 'video',
    providers: ['bytedance', 'tencent'],
  },
  'bytedance/seedance-2.0-fast': { type: 'video', providers: ['bytedance'] },
  'bytedance/seedance-2.0-mini': { type: 'video', providers: ['bytedance'] },
  'bytedance/seedance-2.5': {
    type: 'video',
    providers: ['bytedance', 'tencent'],
  },
  'bytedance/seedance-2.5-flash': { type: 'video', providers: ['bytedance'] },
  'bytedance/seedance-v1.0-pro': { type: 'video', providers: ['bytedance'] },
  'bytedance/seedance-v1.0-pro-fast': {
    type: 'video',
    providers: ['bytedance'],
  },
  'google/veo-3.1-fast-generate-001': { type: 'video', providers: ['vertex'] },
  'google/veo-3.1-generate-001': { type: 'video', providers: ['vertex'] },
  'google/veo-3.1-lite-generate-001': { type: 'video', providers: ['vertex'] },
  'heygen/heygen-video-1': { type: 'video', providers: ['heygen'] },
  'klingai/kling-v2.5-turbo-i2v': { type: 'video', providers: ['klingai'] },
  'klingai/kling-v2.5-turbo-t2v': { type: 'video', providers: ['klingai'] },
  'klingai/kling-v2.6-i2v': { type: 'video', providers: ['klingai'] },
  'klingai/kling-v2.6-motion-control': {
    type: 'video',
    providers: ['klingai'],
  },
  'klingai/kling-v2.6-t2v': { type: 'video', providers: ['klingai'] },
  'klingai/kling-v3.0-i2v': { type: 'video', providers: ['klingai'] },
  'klingai/kling-v3.0-motion-control': {
    type: 'video',
    providers: ['klingai'],
  },
  'klingai/kling-v3.0-t2v': { type: 'video', providers: ['klingai'] },
  'minimax/minimax-h3': { type: 'video', providers: ['minimax'] },
  'minimax/minimax-h3-max': {
    type: 'video',
    providers: ['minimax'],
    overrides: { minimax: { referenceAudioUrls: false } },
  },
  'spacexai/grok-imagine-video': { type: 'video', providers: ['xai'] },
  'spacexai/grok-imagine-video-1.5': { type: 'video', providers: ['xai'] },
  'spacexai/grok-imagine-video-1.5-lite': { type: 'video', providers: ['xai'] },
  'topaz/proteus': {
    type: 'video',
    providers: ['topaz'],
    overrides: {
      topaz: {
        sharpness: false,
        videoBitDepth: false,
        videoCodec: false,
        videoProfile: false,
        watermark: false,
      },
    },
  },
  'topaz/starlight-precise-2.6': {
    type: 'video',
    providers: ['topaz'],
    overrides: {
      topaz: {
        videoType: false,
        auto: false,
        fieldOrder: false,
        focusFixLevel: false,
        compression: false,
        details: false,
        prenoise: false,
        noise: false,
        halo: false,
        preblur: false,
        blur: false,
        grain: false,
        grainSigma: false,
        grainSize: false,
        grainType: false,
        recoverOriginalDetailValue: false,
      },
    },
  },
  // realtime models
  'elevenlabs/eleven-realtime-v1-max': {
    type: 'realtime',
    providers: ['elevenlabs'],
  },
  'elevenlabs/eleven-realtime-v1-mini': {
    type: 'realtime',
    providers: ['elevenlabs'],
  },
  'google/gemini-3.8-live': { type: 'realtime', providers: ['google'] },
  'google/gemini-3.8-live-extended-thinking': {
    type: 'realtime',
    providers: ['google'],
    reasoning: true,
  },
  'openai/gpt-live-1': {
    type: 'realtime',
    providers: ['openai'],
    openaiLive: true,
  },
  'openai/gpt-live-1.1': {
    type: 'realtime',
    providers: ['openai'],
    openaiLive: true,
  },
  'openai/gpt-realtime-1.5': { type: 'realtime', providers: ['openai'] },
  'openai/gpt-realtime-2': { type: 'realtime', providers: ['openai'] },
  'openai/gpt-realtime-2.1': { type: 'realtime', providers: ['openai'] },
  'openai/gpt-realtime-mini': { type: 'realtime', providers: ['openai'] },
  'spacexai/grok-voice-3.0': { type: 'realtime', providers: ['xai'] },
  // reranking models
  'cohere/rerank-v3.5': {
    type: 'reranking',
    providers: ['bedrock'],
    overrides: { cohere: { relevantSpans: false } },
  },
  'cohere/rerank-v4-fast': {
    type: 'reranking',
    providers: ['cohere'],
    overrides: { cohere: { relevantSpans: false } },
  },
  'cohere/rerank-v4-pro': {
    type: 'reranking',
    providers: ['cohere'],
    overrides: { cohere: { relevantSpans: false } },
  },
  'cohere/rerank-v5-fast': { type: 'reranking', providers: ['cohere'] },
  'cohere/rerank-v5-pro': { type: 'reranking', providers: ['cohere'] },
  'voyage/rerank-2.5': { type: 'reranking', providers: ['voyage'] },
  'voyage/rerank-2.5-lite': { type: 'reranking', providers: ['voyage'] },
  'voyage/rerank-3': { type: 'reranking', providers: ['voyage'] },
  'voyage/rerank-3-lite': { type: 'reranking', providers: ['voyage'] },
  // speech models
  'assemblyai/tts-1': { type: 'speech', providers: ['assemblyai'] },
  'elevenlabs/eleven-flash-v2': { type: 'speech', providers: ['elevenlabs'] },
  'elevenlabs/eleven-flash-v2.5': { type: 'speech', providers: ['elevenlabs'] },
  'elevenlabs/eleven-multilingual-v2': {
    type: 'speech',
    providers: ['elevenlabs'],
  },
  'elevenlabs/eleven-v3': {
    type: 'speech',
    providers: ['elevenlabs'],
    overrides: {
      elevenlabs: {
        dialogue: {
          condition:
            'Streaming dialogue only; eleven_v3_conversational accepts one voice.',
        },
      },
    },
  },
  'elevenlabs/eleven-v3-conversational': {
    type: 'speech',
    providers: ['elevenlabs'],
    overrides: {
      elevenlabs: {
        dialogue: {
          condition:
            'Streaming dialogue only; eleven_v3_conversational accepts one voice.',
        },
      },
    },
  },
  'elevenlabs/eleven-v4': {
    type: 'speech',
    providers: ['elevenlabs'],
    overrides: {
      elevenlabs: {
        dialogue: {
          condition:
            'Streaming dialogue only; eleven_v3_conversational accepts one voice.',
        },
      },
    },
  },
  'elevenlabs/eleven-v4-turbo': {
    type: 'speech',
    providers: ['elevenlabs'],
    overrides: {
      elevenlabs: {
        dialogue: {
          condition:
            'Streaming dialogue only; eleven_v3_conversational accepts one voice.',
        },
      },
    },
  },
  'elevenlabs/music-v2': {
    type: 'speech',
    providers: ['elevenlabs'],
    overrides: {
      elevenlabs: {
        languageCode: false,
        voiceSettings: false,
        pronunciationDictionaryLocators: false,
        previousText: false,
        nextText: false,
        previousRequestIds: false,
        nextRequestIds: false,
        applyTextNormalization: false,
        applyLanguageTextNormalization: false,
        streaming: false,
        inputs: false,
        musicLengthMs: true,
        forceInstrumental: true,
        compositionPlan: {
          condition:
            'Music only; cannot be combined with musicLengthMs or forceInstrumental.',
        },
      },
    },
  },
  'elevenlabs/music-v2.5': {
    type: 'speech',
    providers: ['elevenlabs'],
    overrides: {
      elevenlabs: {
        languageCode: false,
        voiceSettings: false,
        pronunciationDictionaryLocators: false,
        previousText: false,
        nextText: false,
        previousRequestIds: false,
        nextRequestIds: false,
        applyTextNormalization: false,
        applyLanguageTextNormalization: false,
        streaming: false,
        inputs: false,
        musicLengthMs: true,
        forceInstrumental: true,
        compositionPlan: {
          condition:
            'Music only; cannot be combined with musicLengthMs or forceInstrumental.',
        },
      },
    },
  },
  'elevenlabs/sound-effects-v2': {
    type: 'speech',
    providers: ['elevenlabs'],
    overrides: {
      elevenlabs: {
        withTimestamps: false,
        languageCode: false,
        voiceSettings: false,
        pronunciationDictionaryLocators: false,
        seed: false,
        previousText: false,
        nextText: false,
        previousRequestIds: false,
        nextRequestIds: false,
        applyTextNormalization: false,
        applyLanguageTextNormalization: false,
        streaming: false,
        inputs: false,
        durationSeconds: true,
        promptInfluence: true,
        loop: true,
      },
    },
  },
  'fish-audio/drama-3': { type: 'speech', providers: ['fish-audio'] },
  'fish-audio/s1': {
    type: 'speech',
    providers: ['fish-audio'],
    overrides: { fishAudio: { normalizeLoudness: false } },
  },
  'fish-audio/s2-pro': { type: 'speech', providers: ['fish-audio'] },
  'fish-audio/s2.1-pro': { type: 'speech', providers: ['fish-audio'] },
  'fish-audio/s3-pro': { type: 'speech', providers: ['fish-audio'] },
  'fish-audio/s3-pro-free': {
    type: 'speech',
    providers: ['fish-audio'],
    overrides: { fishAudio: { normalizeLoudness: 'unknown' } },
  },
  'google/gemini-3.8-flash-lite-tts': {
    type: 'speech',
    providers: ['google', 'vertex'],
  },
  'google/gemini-3.8-flash-tts': {
    type: 'speech',
    providers: ['google', 'vertex'],
  },
  'microsoft/mai-voice-2': {
    type: 'speech',
    providers: ['azure'],
    azureMai: true,
  },
  'microsoft/mai-voice-2-flash': {
    type: 'speech',
    providers: ['azure'],
    azureMai: true,
  },
  'microsoft/mai-voice-2.1': {
    type: 'speech',
    providers: ['azure'],
    azureMai: true,
  },
  'microsoft/mai-voice-2.1-flash': {
    type: 'speech',
    providers: ['azure'],
    azureMai: true,
  },
  'mistral/voxtral-mini-tts-3': { type: 'speech', providers: ['mistral'] },
  'openai/tts-1': { type: 'speech', providers: ['openai'] },
  'openai/tts-1-hd': { type: 'speech', providers: ['openai'] },
  'spacexai/grok-tts': { type: 'speech', providers: ['xai'] },
  // transcription models
  'assemblyai/stt-3.7': { type: 'transcription', providers: ['assemblyai'] },
  'assemblyai/universal-2': {
    type: 'transcription',
    providers: ['assemblyai'],
    overrides: {
      assemblyai: { boostParam: true, wordBoost: true, prompt: false },
    },
  },
  'elevenlabs/scribe-v2': { type: 'transcription', providers: ['elevenlabs'] },
  'elevenlabs/scribe-v2-realtime': {
    type: 'transcription',
    providers: ['elevenlabs'],
    overrides: {
      elevenlabs: {
        tagAudioEvents: false,
        numSpeakers: false,
        timestampsGranularity: false,
        diarize: false,
        fileFormat: false,
        sourceUrl: false,
        streaming: {
          condition:
            'streaming.keyterms is rejected on Gateway system credentials; streaming.enableLogging is forced to false under zeroDataRetention.',
        },
      },
    },
  },
  'fish-audio/transcribe-1': {
    type: 'transcription',
    providers: ['fish-audio'],
  },
  'fish-audio/transcribe-2-pro': {
    type: 'transcription',
    providers: ['fish-audio'],
  },
  'google/gemini-3.5-transcribe': {
    type: 'transcription',
    providers: ['google'],
  },
  'google/gemini-3.5-transcribe-live': {
    type: 'transcription',
    providers: ['google'],
  },
  'microsoft/mai-transcribe-2': {
    type: 'transcription',
    providers: ['azure'],
    azureMai: true,
  },
  'microsoft/mai-transcribe-2-streaming': {
    type: 'transcription',
    providers: ['azure'],
    azureMai: true,
    overrides: {
      azure: {
        language: true,
        timestamps: false,
        transcribeStyle: false,
        locales: false,
        diarization: false,
        phraseList: false,
      },
    },
  },
  'microsoft/mai-transcribe-2.5': {
    type: 'transcription',
    providers: ['azure'],
    azureMai: true,
  },
  'mistral/voxtral-mini-transcribe-3': {
    type: 'transcription',
    providers: ['mistral'],
  },
  'mistral/voxtral-small-transcribe-3': {
    type: 'transcription',
    providers: ['mistral'],
  },
  'openai/gpt-4o-mini-transcribe': {
    type: 'transcription',
    providers: ['openai'],
  },
  'openai/gpt-4o-transcribe': { type: 'transcription', providers: ['openai'] },
  'openai/gpt-live-transcribe': {
    type: 'transcription',
    providers: ['openai'],
    overrides: { openai: { timestampGranularities: false } },
  },
  'openai/gpt-realtime-whisper': {
    type: 'transcription',
    providers: ['openai'],
    overrides: { openai: { timestampGranularities: false } },
  },
  'openai/gpt-transcribe': { type: 'transcription', providers: ['openai'] },
  'openai/whisper-1': {
    type: 'transcription',
    providers: ['openai'],
    overrides: {
      openai: {
        streaming: false,
        chunkingStrategy: false,
        languages: false,
        keywords: false,
      },
    },
  },
  'spacexai/grok-stt': { type: 'transcription', providers: ['xai'] },
} as const satisfies Record<GatewayCatalogModelId, GatewayModelSpec>;

/**
 * Complete AI Gateway model catalog mapping every known model ID to its
 * modality, serving providers, and valid `providerOptions` across `gateway`
 * and every serving or reconciled upstream provider namespace.
 */
export const gatewayModelCatalog: Readonly<
  Record<GatewayCatalogModelId, GatewayModelCatalogEntry>
> = Object.fromEntries(
  Object.entries(gatewayModelDefinitions).map(([modelId, spec]) => [
    modelId,
    buildGatewayModelEntry(modelId, spec),
  ]),
) as Readonly<Record<GatewayCatalogModelId, GatewayModelCatalogEntry>>;

/**
 * Returns the Gateway catalog entry for a known model ID, or `undefined` for
 * unlisted model IDs.
 */
export function getGatewayModelEntry(
  modelId: string,
): GatewayModelCatalogEntry | undefined {
  return Object.prototype.hasOwnProperty.call(gatewayModelCatalog, modelId)
    ? gatewayModelCatalog[modelId as GatewayCatalogModelId]
    : undefined;
}
