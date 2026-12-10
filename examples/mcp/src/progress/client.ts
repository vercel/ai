import {
  createMCPClient,
  MCPClientError,
  type ProgressNotificationParams,
} from '@ai-sdk/mcp';

const port = Number(process.env.PORT ?? 3002);

async function main() {
  const client = await createMCPClient({
    transport: {
      type: 'http',
      url: `http://localhost:${port}/mcp`,
    },
  });

  try {
    console.log('serverInfo:', client.serverInfo);

    // 1. Progress updates reset `timeout` (120ms) across ~210ms total work
    const progressUpdates: ProgressNotificationParams[] = [];
    const result = await client.callTool({
      name: 'process-batch',
      arguments: { steps: 3 },
      options: {
        timeout: 120,
        maxTotalTimeout: 2000,
        resetTimeoutOnProgress: true,
        onProgress: progress => {
          progressUpdates.push(progress);
          console.log('progress:', progress);
        },
      },
    });
    console.log('result:', result);
    console.log('received progress count:', progressUpdates.length);

    // 2. `maxTotalTimeout` enforces a hard upper bound despite continuous progress
    const boundedUpdates: ProgressNotificationParams[] = [];
    try {
      await client.callTool({
        name: 'unbounded-batch',
        options: {
          timeout: 120,
          maxTotalTimeout: 180,
          resetTimeoutOnProgress: true,
          onProgress: progress => {
            boundedUpdates.push(progress);
          },
        },
      });
      throw new Error('Expected unbounded-batch to hit maxTotalTimeout');
    } catch (error) {
      if (MCPClientError.isInstance(error)) {
        console.log('bounded timeout:', {
          receivedProgressCount: boundedUpdates.length,
          message: error.message,
        });
      } else {
        throw error;
      }
    }
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
