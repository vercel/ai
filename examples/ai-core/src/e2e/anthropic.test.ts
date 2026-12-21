import 'dotenv/config';
import { anthropic } from '@ai-sdk/anthropic';
import {
  createFeatureTestSuite,
  createLanguageModelWithCapabilities,
} from './feature-test-suite';

createFeatureTestSuite({
  name: 'Anthropic',
  models: {
    languageModels: [
      createLanguageModelWithCapabilities(anthropic('claude-opus-5-6')),
      createLanguageModelWithCapabilities(anthropic('claude-sonnet-5-6')),
    ],
  },
  timeout: 30000,
})();
