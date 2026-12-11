import 'dotenv/config';
import { cohere as provider } from '@ai-sdk/cohere';
import {
  createFeatureTestSuite,
  createLanguageModelWithCapabilities,
} from './feature-test-suite';

const createChatModel = (modelId: string) =>
  createLanguageModelWithCapabilities(provider.languageModel(modelId));

createFeatureTestSuite({
  name: 'Cohere',
  models: {
    languageModels: [
      createChatModel('command-a-plus-05-2026'),
      createChatModel('command-a-03-2025'),
      createChatModel('command-r-plus-08-2024'),
      createChatModel('command-r-08-2024'),
    ],
  },
  timeout: 30000,
})();
