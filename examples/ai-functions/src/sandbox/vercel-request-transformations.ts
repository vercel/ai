import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';
import { run } from '../lib/run';

const echoHost = 'httpbin.org';
const injectedHeaderValue = 'injected-outside-the-sandbox';

run(async () => {
  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
    timeout: 10 * 60 * 1000,
    networkPolicy: { mode: 'deny-all' },
    providerOptions: {
      vercel: {
        runtime: 'node24',
      },
    },
  });

  try {
    await sandbox.addRequestTransformations({
      transformations: [
        {
          match: {
            host: echoHost,
            path: { exact: '/headers' },
          },
          transform: {
            headers: { 'x-ai-sdk-example': injectedHeaderValue },
          },
        },
      ],
    });

    await sandbox.setNetworkPolicy({
      policy: {
        mode: 'custom',
        allowedHosts: [echoHost],
      },
    });

    const result = await sandbox.workspace.run({
      command:
        `node -e "fetch('https://${echoHost}/headers')` +
        `.then(async response => { if (!response.ok) throw new Error(String(response.status)); console.log(await response.text()); })"`,
    });

    if (result.exitCode !== 0) {
      throw new Error(`Echo request failed: ${result.stderr}`);
    }
    if (!result.stdout.includes(injectedHeaderValue)) {
      throw new Error('The echo response did not contain the injected header.');
    }

    console.log(result.stdout);
  } finally {
    await sandbox.delete();
  }
});
