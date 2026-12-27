import { createGoogleVertex } from '@ai-sdk/google-vertex';
import { experimental_decide } from 'ai';
import { run } from '../../lib/run';

// Gemini Decisions on Vertex AI is available in `global`, `us`, and `eu`.
const googleVertex = createGoogleVertex({ location: 'global' });

run(async () => {
  const result = await experimental_decide({
    model: googleVertex.decisionModel('gemini-decision-2'),
    state: {
      message:
        'I was charged twice. A refund is pending, so I can keep working.',
    },
    questions: {
      department: {
        type: 'choice',
        instructions: 'Which team should handle this?',
        criteria: { billing: 'Charges and refunds', support: 'Other requests' },
      },
      severity: {
        type: 'score',
        instructions: 'How severe is the issue?',
        criteria: ['Cosmetic', 'Workaround exists', 'Blocking'],
      },
      requestsRefund: {
        type: 'boolean',
        instructions: 'Is the customer requesting money back?',
      },
    },
  });
  console.log('Answers:', result.answers);
  console.log('Provider metadata:', result.providerMetadata);
  console.log('Usage:', result.usage);
});
