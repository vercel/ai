import { anthropic } from '@ai-sdk/anthropic';
import { validateModelMessages, type ModelMessage } from 'ai';
import { print } from '../../lib/print';
import { run } from '../../lib/run';

run(async () => {
  const model = anthropic('claude-sonnet-5-5');

  const before: ModelMessage[] = [
    { role: 'user', content: 'Check service status' },
    {
      role: 'assistant',
      content: [
        {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'checkStatus',
          input: { service: 'api' },
        },
      ],
    },
    {
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'checkStatus',
          output: { type: 'text', value: 'healthy' },
        },
      ],
    },
  ];

  // Example of a broken rewrite that accidentally sliced away the assistant tool-call
  // and left an orphaned tool-result behind:
  const brokenRewrite = before.slice(2);

  const invalid = validateModelMessages({
    messages: brokenRewrite,
    previousMessages: before,
    model,
  });

  print('Broken rewrite validation:', invalid);

  // Valid history passes both structural and provider-level checks:
  const valid = validateModelMessages({
    messages: before,
    previousMessages: before,
    model,
  });

  print('Valid history validation:', {
    valid: valid.valid,
    issueCount: valid.issues.length,
  });
});
