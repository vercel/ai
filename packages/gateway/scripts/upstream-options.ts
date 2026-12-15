// Type inputs for generate-upstream-options.ts. These references are only
// resolved in the monorepo, never by consumers of @ai-sdk/gateway.
import type { AlibabaLanguageModelChatOptions } from '../../alibaba/src/alibaba-chat-language-model-options';
import type { AlibabaVideoModelOptions } from '../../alibaba/src/alibaba-video-model-options';
import type { AmazonBedrockLanguageModelChatOptions } from '../../amazon-bedrock/src/amazon-bedrock-chat-language-model-options';
import type { AmazonBedrockEmbeddingModelOptions } from '../../amazon-bedrock/src/amazon-bedrock-embedding-model-options';
import type { AmazonBedrockRerankingModelOptions } from '../../amazon-bedrock/src/reranking/amazon-bedrock-reranking-model-options';
import type { AnthropicLanguageModelOptions } from '../../anthropic/src/anthropic-language-model-options';
import type { AssemblyAISpeechModelOptions } from '../../assemblyai/src/assemblyai-speech-model-options';
import type { AssemblyAITranscriptionModelOptions } from '../../assemblyai/src/assemblyai-transcription-model-options';
import type { AzureImageModelOptions } from '../../azure/src/azure-image-model-options';
import type { AzureSpeechModelOptions } from '../../azure/src/azure-speech-model-options';
import type { AzureTranscriptionModelOptions } from '../../azure/src/azure-transcription-model-options';
import type { BlackForestLabsImageModelOptions } from '../../black-forest-labs/src/black-forest-labs-image-model-options';
import type { BlackForestLabsVideoModelOptions } from '../../black-forest-labs/src/black-forest-labs-video-model-options';
import type { ByteDanceImageModelOptions } from '../../bytedance/src/bytedance-image-model-options';
import type { ByteDanceVideoModelOptions } from '../../bytedance/src/bytedance-video-model-options';
import type { CerebrasLanguageModelChatOptions } from '../../cerebras/src/cerebras-chat-language-model-options';
import type { CohereLanguageModelChatOptions } from '../../cohere/src/cohere-chat-language-model-options';
import type { CohereEmbeddingModelOptions } from '../../cohere/src/cohere-embedding-model-options';
import type { CohereRerankingModelOptions } from '../../cohere/src/reranking/cohere-reranking-model-options';
import type { DeepSeekLanguageModelChatOptions } from '../../deepseek/src/chat/deepseek-chat-language-model-options';
import type { ElevenLabsSpeechModelOptions } from '../../elevenlabs/src/elevenlabs-speech-model-options';
import type { ElevenLabsTranscriptionModelOptions } from '../../elevenlabs/src/elevenlabs-transcription-model-options';
import type { FireworksLanguageModelOptions } from '../../fireworks/src/fireworks-chat-options';
import type { FishAudioSpeechModelOptions } from '../../fish-audio/src/fish-audio-speech-model-options';
import type { FishAudioTranscriptionModelOptions } from '../../fish-audio/src/fish-audio-transcription-model-options';
import type { GoogleVertexEmbeddingModelOptions } from '../../google-vertex/src/google-vertex-embedding-model-options';
import type { GoogleVertexSpeechModelOptions } from '../../google-vertex/src/google-vertex-speech-model-options';
import type { GoogleVertexVideoModelOptions } from '../../google-vertex/src/google-vertex-video-model-options';
import type { GoogleEmbeddingModelOptions } from '../../google/src/google-embedding-model-options';
import type { GoogleLanguageModelOptions } from '../../google/src/google-language-model-options';
import type { GoogleSpeechModelOptions } from '../../google/src/google-speech-model-options';
import type { GoogleLanguageModelInteractionsOptions } from '../../google/src/interactions/google-interactions-language-model-options';
import type { GoogleRealtimeModelOptions } from '../../google/src/realtime/google-realtime-model-options';
import type { GoogleTranscriptionModelOptions } from '../../google/src/transcription/google-transcription-model-options';
import type { GroqLanguageModelChatOptions } from '../../groq/src/groq-chat-language-model-options';
import type { HeyGenVideoModelOptions } from '../../heygen/src/heygen-video-model-options';
import type { InworldSpeechModelOptions } from '../../inworld/src/inworld-speech-model-options';
import type { InworldTranscriptionModelOptions } from '../../inworld/src/inworld-transcription-model-options';
import type { KlingAIVideoModelOptions } from '../../klingai/src/klingai-video-model-options';
import type { MetaImageModelOptions } from '../../meta/src/meta-image-model-options';
import type { MiniMaxLanguageModelOptions } from '../../minimax/src/minimax-chat-language-model-options';
import type { MiniMaxImageModelOptions } from '../../minimax/src/minimax-image-model-options';
import type { MiniMaxVideoModelOptions } from '../../minimax/src/minimax-video-model-options';
import type { MistralLanguageModelChatOptions } from '../../mistral/src/mistral-chat-language-model-options';
import type { MistralEmbeddingModelOptions } from '../../mistral/src/mistral-embedding-model-options';
import type { MistralSpeechModelOptions } from '../../mistral/src/mistral-speech-model-options';
import type { MistralTranscriptionModelOptions } from '../../mistral/src/mistral-transcription-model-options';
import type { MoonshotAILanguageModelOptions } from '../../moonshotai/src/moonshotai-chat-options';
import type { OpenResponsesLanguageModelOptions } from '../../open-responses/src/responses/open-responses-language-model-options';
import type { OpenAICompatibleLanguageModelChatOptions } from '../../openai-compatible/src/chat/openai-compatible-chat-language-model-options';
import type { OpenAICompatibleEmbeddingModelOptions } from '../../openai-compatible/src/embedding/openai-compatible-embedding-model-options';
import type { OpenAIEmbeddingModelOptions } from '../../openai/src/embedding/openai-embedding-model-options';
import type {
  OpenAIImageModelEditOptions,
  OpenAIImageModelGenerationOptions,
} from '../../openai/src/image/openai-image-model-options';
import type { OpenAIRealtimeModelLiveOptions } from '../../openai/src/live/openai-realtime-model-live-options';
import type { OpenAIDecisionModelOptions } from '../../openai/src/openai-decision-model-options';
import type { OpenAILanguageModelResponsesOptions } from '../../openai/src/responses/openai-responses-language-model-options';
import type { OpenAISpeechModelOptions } from '../../openai/src/speech/openai-speech-model-options';
import type { OpenAITranscriptionModelOptions } from '../../openai/src/transcription/openai-transcription-model-options';
import type { ParallelDecisionModelOptions } from '../../parallel/src/parallel-decision-model-options';
import type { PerplexityDecisionModelOptions } from '../../perplexity/src/perplexity-decision-model-options';
import type { PerplexityEmbeddingModelOptions } from '../../perplexity/src/perplexity-embedding-model-options';
import type { PerplexityLanguageModelOptions } from '../../perplexity/src/perplexity-language-model-options';
import type { ProdiaImageModelOptions } from '../../prodia/src/prodia-image-model-options';
import type { ScaleDownExtractionModelOptions } from '../../scaledown/src/scaledown-extraction-model-options';
import type { SubquadraticLanguageModelChatOptions } from '../../subquadratic/src/subquadratic-chat-language-model-options';
import type { TencentVideoModelOptions } from '../../tencent/src/tencent-video-model-options';
import type { TopazImageModelOptions } from '../../topaz/src/topaz-image-model-options';
import type { TopazVideoModelOptions } from '../../topaz/src/topaz-video-model-options';
import type { TypeSafeAiDecisionModelOptions } from '../../typesafe-ai/src/typesafe-ai-decision-model-options';
import type { TypeSafeAiFilePartProviderOptions } from '../../typesafe-ai/src/typesafe-ai-file-part-options';
import type { VoyageRerankingModelOptions } from '../../voyage/src/reranking/voyage-reranking-model-options';
import type { VoyageEmbeddingModelOptions } from '../../voyage/src/voyage-embedding-model-options';
import type { XaiLanguageModelResponsesOptions } from '../../xai/src/responses/xai-responses-language-model-options';
import type { XaiImageModelOptions } from '../../xai/src/xai-image-model-options';
import type { XaiSpeechModelOptions } from '../../xai/src/xai-speech-model-options';
import type { XaiTranscriptionModelOptions } from '../../xai/src/xai-transcription-model-options';
import type { XaiVideoModelOptions } from '../../xai/src/xai-video-model-options';
import type { ZaiLanguageModelChatOptions } from '../../zai/src/zai-chat-language-model-options';

export type GatewayUpstreamOptions = {
  language: {
    alibaba: AlibabaLanguageModelChatOptions;
    amazonBedrock: AmazonBedrockLanguageModelChatOptions;
    anthropic: AnthropicLanguageModelOptions;
    'anthropic-aws': GatewayUpstreamOptions['language']['anthropic'];
    azure:
      | GatewayUpstreamOptions['language']['openai']
      | GatewayUpstreamOptions['language']['deepseek'];
    bedrock:
      | GatewayUpstreamOptions['language']['amazonBedrock']
      | Omit<GatewayUpstreamOptions['language']['anthropic'], 'serviceTier'>;
    cerebras: CerebrasLanguageModelChatOptions;
    claudeaws: GatewayUpstreamOptions['language']['anthropic'];
    cohere: CohereLanguageModelChatOptions;
    deepseek: DeepSeekLanguageModelChatOptions;
    fireworks: FireworksLanguageModelOptions;
    google: GoogleLanguageModelInteractionsOptions | GoogleLanguageModelOptions;
    googleVertex:
      | GoogleLanguageModelOptions
      | GatewayUpstreamOptions['language']['anthropic']
      | GatewayUpstreamOptions['language']['openaiCompatible'];
    groq: GroqLanguageModelChatOptions;
    minimax: MiniMaxLanguageModelOptions;
    mistral: MistralLanguageModelChatOptions;
    moonshotai: MoonshotAILanguageModelOptions;
    openai: Omit<OpenAILanguageModelResponsesOptions, 'reasoningEffort'> & {
      // The Responses schema accepts arbitrary strings. These values are hints.
      reasoningEffort?:
        | 'none'
        | 'minimal'
        | 'low'
        | 'medium'
        | 'high'
        | 'xhigh'
        | 'max'
        | (string & {})
        | null;
    };
    openaiCompatible: OpenAICompatibleLanguageModelChatOptions;
    perplexity: PerplexityLanguageModelOptions;
    quiverai: OpenResponsesLanguageModelOptions;
    spacexai: GatewayUpstreamOptions['language']['xai'];
    subquadratic: SubquadraticLanguageModelChatOptions;
    vertex: GatewayUpstreamOptions['language']['googleVertex'];
    xai: XaiLanguageModelResponsesOptions;
    zai: ZaiLanguageModelChatOptions;
  };
  embedding: {
    amazonBedrock: AmazonBedrockEmbeddingModelOptions;
    azure: OpenAIEmbeddingModelOptions;
    bedrock: GatewayUpstreamOptions['embedding']['amazonBedrock'];
    cohere: CohereEmbeddingModelOptions;
    google: GoogleEmbeddingModelOptions;
    googleVertex: GoogleVertexEmbeddingModelOptions;
    mistral: MistralEmbeddingModelOptions;
    openai: OpenAIEmbeddingModelOptions;
    openaiCompatible: OpenAICompatibleEmbeddingModelOptions;
    perplexity: PerplexityEmbeddingModelOptions;
    vertex: GatewayUpstreamOptions['embedding']['googleVertex'];
    voyage: VoyageEmbeddingModelOptions;
  };
  decision: {
    google: GoogleLanguageModelOptions;
    openai: OpenAIDecisionModelOptions;
    parallel: ParallelDecisionModelOptions;
    perplexity: PerplexityDecisionModelOptions;
    typesafe:
      | TypeSafeAiDecisionModelOptions
      | TypeSafeAiFilePartProviderOptions;
  };
  extraction: {
    scaledown: ScaleDownExtractionModelOptions;
  };
  image: {
    azure: AzureImageModelOptions;
    blackForestLabs: BlackForestLabsImageModelOptions;
    bytedance: ByteDanceImageModelOptions;
    meta: MetaImageModelOptions;
    minimax: MiniMaxImageModelOptions;
    openai: OpenAIImageModelEditOptions | OpenAIImageModelGenerationOptions;
    prodia: ProdiaImageModelOptions;
    spacexai: GatewayUpstreamOptions['image']['xai'];
    topaz: TopazImageModelOptions;
    xai: XaiImageModelOptions;
  };
  video: {
    alibaba: AlibabaVideoModelOptions;
    blackForestLabs: BlackForestLabsVideoModelOptions;
    bytedance: ByteDanceVideoModelOptions;
    googleVertex: GoogleVertexVideoModelOptions;
    heygen: HeyGenVideoModelOptions;
    klingai: KlingAIVideoModelOptions;
    minimax: MiniMaxVideoModelOptions;
    spacexai: GatewayUpstreamOptions['video']['xai'];
    tencent: TencentVideoModelOptions;
    topaz: TopazVideoModelOptions;
    vertex: GatewayUpstreamOptions['video']['googleVertex'];
    xai: XaiVideoModelOptions;
  };
  realtime: {
    google: GoogleRealtimeModelOptions;
    openai: OpenAIRealtimeModelLiveOptions;
  };
  reranking: {
    amazonBedrock: AmazonBedrockRerankingModelOptions;
    bedrock: GatewayUpstreamOptions['reranking']['amazonBedrock'];
    cohere: CohereRerankingModelOptions;
    voyage: VoyageRerankingModelOptions;
  };
  speech: {
    assemblyai: AssemblyAISpeechModelOptions;
    azure: AzureSpeechModelOptions;
    elevenlabs: ElevenLabsSpeechModelOptions;
    fishAudio: FishAudioSpeechModelOptions;
    google: GoogleSpeechModelOptions;
    googleVertex: GoogleVertexSpeechModelOptions;
    inworld: InworldSpeechModelOptions;
    mistral: MistralSpeechModelOptions;
    openai: OpenAISpeechModelOptions;
    vertex: GatewayUpstreamOptions['speech']['googleVertex'];
    xai: XaiSpeechModelOptions;
  };
  transcription: {
    assemblyai: AssemblyAITranscriptionModelOptions;
    azure: AzureTranscriptionModelOptions;
    elevenlabs: ElevenLabsTranscriptionModelOptions;
    fishAudio: FishAudioTranscriptionModelOptions;
    google: GoogleTranscriptionModelOptions;
    inworld: InworldTranscriptionModelOptions;
    mistral: MistralTranscriptionModelOptions;
    openai: OpenAITranscriptionModelOptions;
    xai: XaiTranscriptionModelOptions;
  };
};
