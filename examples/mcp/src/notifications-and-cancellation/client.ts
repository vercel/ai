import { createMCPClient, MCPClientError } from '@ai-sdk/mcp';

const port = Number(process.env.PORT ?? 3004);

async function main() {
  const client = await createMCPClient({
    transport: {
      type: 'http',
      url: `http://localhost:${port}/mcp`,
    },
  });

  try {
    console.log('serverInfo:', client.serverInfo);

    // 1. Receive an in-band notification during an SSE tool call
    const receivedNotifications: Array<{ method: string; params?: unknown }> =
      [];
    const unsubscribe = client.onNotification(notification => {
      receivedNotifications.push({
        method: notification.method,
        params: notification.params,
      });
    });

    const toolResult = await client.callTool({ name: 'notify-demo' });
    unsubscribe();

    console.log('received notifications:', receivedNotifications);
    console.log('tool result:', toolResult);

    // 2. Cancel an in-flight SSE request with AbortController
    const abortController = new AbortController();
    const abortTimer = setTimeout(() => {
      abortController.abort(new Error('Cancelled by caller'));
    }, 50);

    try {
      await client.callTool({
        name: 'slow-demo',
        options: { signal: abortController.signal },
      });
      throw new Error('Expected slow-demo tool call to be aborted');
    } catch (error) {
      if (MCPClientError.isInstance(error)) {
        console.log('cancellation outcome:', {
          message: error.message,
          cause:
            error.cause instanceof Error
              ? error.cause.message
              : String(error.cause),
        });
      } else {
        throw error;
      }
    } finally {
      clearTimeout(abortTimer);
    }
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
