import { anthropic } from '@ai-sdk/anthropic';
import {
  experimental_getBatchResults as getBatchResults,
  experimental_getBatchStatus as getBatchStatus,
  experimental_startBatch as startBatch,
  registerTelemetry,
} from 'ai';
import { setTimeout } from 'node:timers/promises';
import { print } from '../../lib/print';
import { run } from '../../lib/run';

registerTelemetry({
  experimental_onBatchEnd(event) {
    if (event.operationId === 'ai.startBatch') {
      print('Requests by model', event.models);
    } else if (event.operationId === 'ai.getBatchResults') {
      print('Result counts', event.resultCounts);
    }
  },
});

run(async () => {
  const provider = anthropic;
  const batch = await startBatch({
    provider,
    requests: [
      {
        id: 'summary',
        type: 'text',
        model: 'claude-haiku-5-5',
        prompt: 'Summarize the water cycle in one sentence.',
      },
      {
        id: 'lesson',
        type: 'text',
        model: 'claude-sonnet-5-5',
        prompt: 'Write a short lesson plan about the water cycle.',
      },
    ],
  });

  let status = batch.status;
  while (status === 'pending') {
    await setTimeout(10_000);
    ({ status } = await getBatchStatus({
      provider,
      batch,
      telemetry: { isEnabled: false },
    }));
  }

  if (status === 'completed') {
    // Consume the stream to finish the retrieval span.
    for await (const item of getBatchResults({ provider, batch })) {
      if (item.status === 'succeeded' && item.type === 'text') {
        print(item.id, item.text);
      }
    }
  }
});
