import { googleVertex } from '@ai-sdk/google-vertex';
import { generateText } from 'ai';
import { print } from '../../lib/print';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: googleVertex('gemini-2.5-flash'),
    tools: {
      url_context: googleVertex.tools.urlContext({}),
    },
    // Google's benign Safe Browsing test page. Vertex AI blocks fetching it
    // and returns a `urlMetadata` entry without `urlRetrievalStatus` (its
    // proto3 enum only defines UNSPECIFIED/SUCCESS/ERROR, and proto3 JSON
    // serialization omits the default UNSPECIFIED = 0 value).
    prompt:
      'Summarize what is at https://testsafebrowsing.appspot.com/s/malware.html in one sentence.',
  });

  console.log(result.text);
  console.log();
  print('Sources:', result.sources);
  console.log();
  print('Provider metadata:', result.finalStep.providerMetadata?.vertex);
});
