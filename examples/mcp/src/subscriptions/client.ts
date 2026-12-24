import { createMCPClient, type MCPSubscriptionNotification } from '@ai-sdk/mcp';

const port = Number(process.env.PORT ?? 3003);

async function main() {
  const client = await createMCPClient({
    transport: {
      type: 'http',
      url: `http://localhost:${port}/mcp`,
    },
  });

  try {
    console.log('serverInfo:', client.serverInfo);

    const received: MCPSubscriptionNotification[] = [];
    const subscription = await client.subscribe({
      notifications: {
        toolsListChanged: true,
        resourceSubscriptions: ['file:///status.json', 'file:///unknown.txt'],
      },
      onNotification: notification => {
        received.push(notification);
        console.log('notification:', notification);
      },
      options: {
        timeout: 2000,
      },
    });

    console.log('acknowledged:', {
      id: subscription.id,
      notifications: subscription.notifications,
    });

    const closeResult = await subscription.closed;
    console.log('closed:', closeResult);
    console.log('received count:', received.length);
  } finally {
    await client.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
