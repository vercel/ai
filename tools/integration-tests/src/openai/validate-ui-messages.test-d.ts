import { openai } from '@ai-sdk/openai';
import { safeValidateUIMessages, type ToolSet, validateUIMessages } from 'ai';
import { it } from 'vitest';

it('infers a provider-executed tool set from OpenAI tools', () => {
  const tools = {
    code_interpreter: openai.tools.codeInterpreter(),
  } satisfies ToolSet;

  validateUIMessages({ messages: [], tools });
  safeValidateUIMessages({ messages: [], tools });
});
