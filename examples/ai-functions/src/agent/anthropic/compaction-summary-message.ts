import { anthropic } from '@ai-sdk/anthropic';
import {
  createSummaryMessage,
  extractSummary,
  generateText,
  type ModelMessage,
} from 'ai';
import { print } from '../../lib/print';
import { run } from '../../lib/run';

run(async () => {
  // Existing conversation that already contains a previous compaction summary:
  const history: ModelMessage[] = [
    createSummaryMessage('User is migrating service-auth from Node 20 to 22.', {
      metadata: { generation: 1 },
    }),
    { role: 'user', content: 'We also updated the Dockerfile base image.' },
    {
      role: 'assistant',
      content: 'Noted — Dockerfile now targets node:22-alpine.',
    },
    { role: 'user', content: 'What are the remaining migration tasks?' },
  ];

  // Separate any previous summary so we fold it in place instead of stacking summaries:
  const { summary: previousSummary, messages: conversation } =
    extractSummary(history);

  console.log('previousSummary: ', previousSummary);
  console.log('conversation: ', conversation);

  const { text: updatedSummaryText } = await generateText({
    model: anthropic('claude-haiku-4-5'),
    instructions:
      'Update the running conversation summary concisely. Preserve concrete decisions and versions.',
    messages: [
      ...(previousSummary ? [previousSummary] : []),
      ...conversation,
      { role: 'user', content: 'Produce the updated summary.' },
    ],
  });

  const nextSummary = createSummaryMessage(updatedSummaryText, {
    metadata: { generation: 2 },
  });

  print('Updated summary message:', nextSummary);
});
