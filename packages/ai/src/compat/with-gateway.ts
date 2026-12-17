import {
  customProvider as coreCustomProvider,
  embed as coreEmbed,
  embedMany as coreEmbedMany,
  experimental_decide as coreExperimentalDecide,
  experimental_extract as coreExperimentalExtract,
  experimental_generateSpeech as coreExperimentalGenerateSpeech,
  experimental_generateVideo as coreExperimentalGenerateVideo,
  experimental_getVideoStatus as coreExperimentalGetVideoStatus,
  experimental_startVideo as coreExperimentalStartVideo,
  experimental_streamSpeech as coreExperimentalStreamSpeech,
  experimental_streamTranscribe as coreExperimentalStreamTranscribe,
  experimental_streamTranslate as coreExperimentalStreamTranslate,
  experimental_transcribe as coreExperimentalTranscribe,
  generateImage as coreGenerateImage,
  generateSpeech as coreGenerateSpeech,
  rerank as coreRerank,
  streamSpeechTranslation as coreStreamSpeechTranslation,
  streamTranscription as coreStreamTranscription,
  transcribe as coreTranscribe,
} from '@ai-sdk/core';
import { gateway } from '@ai-sdk/gateway';
import { withGatewayDefault } from './resolve-model';

export const embed = /*#__PURE__*/ withGatewayDefault(coreEmbed);
export const embedMany = /*#__PURE__*/ withGatewayDefault(coreEmbedMany);
export const generateImage =
  /*#__PURE__*/ withGatewayDefault(coreGenerateImage);
export const generateSpeech =
  /*#__PURE__*/ withGatewayDefault(coreGenerateSpeech);
/** @deprecated Use `generateSpeech` instead. */
export const experimental_generateSpeech = /*#__PURE__*/ withGatewayDefault(
  coreExperimentalGenerateSpeech,
);
export const experimental_streamSpeech = /*#__PURE__*/ withGatewayDefault(
  coreExperimentalStreamSpeech,
);
export const experimental_generateVideo = /*#__PURE__*/ withGatewayDefault(
  coreExperimentalGenerateVideo,
);
export const experimental_startVideo = /*#__PURE__*/ withGatewayDefault(
  coreExperimentalStartVideo,
);
export const experimental_getVideoStatus: typeof coreExperimentalGetVideoStatus =
  (model, options) =>
    coreExperimentalGetVideoStatus(model, {
      ...options,
      _internal: {
        ...options._internal,
        defaultProvider: options._internal?.defaultProvider ?? gateway,
      },
    });
export const transcribe = /*#__PURE__*/ withGatewayDefault(coreTranscribe);
/** @deprecated Use `transcribe` instead. */
export const experimental_transcribe = /*#__PURE__*/ withGatewayDefault(
  coreExperimentalTranscribe,
);
export const streamTranscription = /*#__PURE__*/ withGatewayDefault(
  coreStreamTranscription,
);
/** @deprecated Use `streamTranscription` instead. */
export const experimental_streamTranscribe = /*#__PURE__*/ withGatewayDefault(
  coreExperimentalStreamTranscribe,
);
export const streamSpeechTranslation = /*#__PURE__*/ withGatewayDefault(
  coreStreamSpeechTranslation,
);
/** @deprecated Use `streamSpeechTranslation` instead. */
export const experimental_streamTranslate = /*#__PURE__*/ withGatewayDefault(
  coreExperimentalStreamTranslate,
);
export const rerank = /*#__PURE__*/ withGatewayDefault(coreRerank);
export const experimental_decide = /*#__PURE__*/ withGatewayDefault(
  coreExperimentalDecide,
);
/** @deprecated Use `experimental_decide` instead. */
export const experimental_evaluate: typeof experimental_decide =
  experimental_decide;
export const experimental_extract = /*#__PURE__*/ withGatewayDefault(
  coreExperimentalExtract,
);
export const customProvider =
  /*#__PURE__*/ withGatewayDefault(coreCustomProvider);
