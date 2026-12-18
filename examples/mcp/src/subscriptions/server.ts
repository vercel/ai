import express from 'express';

const app = express();
app.use(express.json());

const protocolVersion = '2026-07-28';
const port = Number(process.env.PORT ?? 3003);

type SubscriptionFilter = {
  toolsListChanged?: boolean;
  promptsListChanged?: boolean;
  resourcesListChanged?: boolean;
  resourceSubscriptions?: string[];
};

const supportedResources = new Set(['file:///status.json', 'file:///notes.md']);

app.post('/mcp', (request, response) => {
  const body = request.body as {
    id?: string | number;
    method?: string;
    params?: {
      notifications?: SubscriptionFilter;
      _meta?: Record<string, unknown>;
    };
  };

  if (
    request.get('MCP-Protocol-Version') !== protocolVersion ||
    body.params?._meta?.['io.modelcontextprotocol/protocolVersion'] !==
      protocolVersion
  ) {
    response.status(400).json({
      jsonrpc: '2.0',
      id: body.id,
      error: {
        code: -32022,
        message: 'Unsupported protocol version',
        data: {
          requested: request.get('MCP-Protocol-Version'),
          supported: [protocolVersion],
        },
      },
    });
    return;
  }

  switch (body.method) {
    case 'server/discover': {
      response.json({
        jsonrpc: '2.0',
        id: body.id,
        result: {
          resultType: 'complete',
          supportedVersions: [protocolVersion],
          capabilities: {
            tools: { listChanged: true },
            resources: { subscribe: true, listChanged: true },
            prompts: { listChanged: true },
          },
          _meta: {
            'io.modelcontextprotocol/serverInfo': {
              name: 'ai-sdk-mcp-subscriptions-example',
              version: '1.0.0',
            },
          },
        },
      });
      return;
    }

    case 'subscriptions/listen': {
      const requested = body.params?.notifications ?? {};
      const honored: SubscriptionFilter = {
        ...(requested.toolsListChanged ? { toolsListChanged: true } : {}),
        ...(requested.promptsListChanged ? { promptsListChanged: true } : {}),
        ...(requested.resourcesListChanged
          ? { resourcesListChanged: true }
          : {}),
        ...(requested.resourceSubscriptions != null
          ? {
              resourceSubscriptions: requested.resourceSubscriptions.filter(
                uri => supportedResources.has(uri),
              ),
            }
          : {}),
      };

      const subscriptionId = body.id;
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.flushHeaders();

      const timers: Array<ReturnType<typeof setTimeout>> = [];
      const writeMessage = (payload: Record<string, unknown>) => {
        if (!response.writableEnded) {
          response.write(
            `event: message\ndata: ${JSON.stringify(payload)}\n\n`,
          );
        }
      };

      // Emit an SSE keep-alive comment before acknowledging the subscription
      response.write(':\n\n');

      writeMessage({
        jsonrpc: '2.0',
        method: 'notifications/subscriptions/acknowledged',
        params: {
          notifications: honored,
          _meta: {
            'io.modelcontextprotocol/subscriptionId': subscriptionId,
          },
        },
      });

      timers.push(
        setTimeout(() => {
          if (!response.writableEnded) {
            response.write(':\n\n');
          }
          if (honored.toolsListChanged) {
            writeMessage({
              jsonrpc: '2.0',
              method: 'notifications/tools/list_changed',
              params: {
                _meta: {
                  'io.modelcontextprotocol/subscriptionId': subscriptionId,
                },
              },
            });
          }
        }, 60),
      );

      timers.push(
        setTimeout(() => {
          const updatedUri = honored.resourceSubscriptions?.[0];
          if (updatedUri != null) {
            writeMessage({
              jsonrpc: '2.0',
              method: 'notifications/resources/updated',
              params: {
                uri: updatedUri,
                _meta: {
                  'io.modelcontextprotocol/subscriptionId': subscriptionId,
                },
              },
            });
          }
        }, 120),
      );

      timers.push(
        setTimeout(() => {
          writeMessage({
            jsonrpc: '2.0',
            id: subscriptionId,
            result: {
              resultType: 'complete',
              _meta: {
                'io.modelcontextprotocol/subscriptionId': subscriptionId,
              },
            },
          });
          if (!response.writableEnded) {
            response.end();
          }
        }, 180),
      );

      response.on('close', () => {
        for (const timer of timers) {
          clearTimeout(timer);
        }
      });
      return;
    }

    default: {
      response.status(404).json({
        jsonrpc: '2.0',
        id: body.id,
        error: { code: -32601, message: 'Method not found' },
      });
    }
  }
});

app.listen(port, () => {
  console.log(
    `MCP subscriptions example server listening on http://localhost:${port}/mcp`,
  );
});
