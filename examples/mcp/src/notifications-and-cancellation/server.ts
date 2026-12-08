import express from 'express';

const app = express();
app.use(express.json());

const protocolVersion = '2026-07-28';
const port = Number(process.env.PORT ?? 3004);

app.post('/mcp', (request, response) => {
  const body = request.body as {
    id?: string | number;
    method?: string;
    params?: {
      name?: string;
      arguments?: Record<string, unknown>;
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
          capabilities: { tools: {} },
          _meta: {
            'io.modelcontextprotocol/serverInfo': {
              name: 'ai-sdk-mcp-notifications-example',
              version: '1.0.0',
            },
          },
        },
      });
      return;
    }

    case 'tools/list': {
      response.json({
        jsonrpc: '2.0',
        id: body.id,
        result: {
          resultType: 'complete',
          tools: [
            {
              name: 'notify-demo',
              description:
                'Emits an in-band notification before returning its tool result.',
              inputSchema: {
                type: 'object',
                properties: {},
                additionalProperties: false,
              },
            },
            {
              name: 'slow-demo',
              description:
                'Holds an SSE stream open until the client cancels the request.',
              inputSchema: {
                type: 'object',
                properties: {},
                additionalProperties: false,
              },
            },
          ],
        },
      });
      return;
    }

    case 'tools/call': {
      if (body.params?.name === 'notify-demo') {
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        response.flushHeaders();

        const notification = {
          jsonrpc: '2.0',
          method: 'notifications/message',
          params: {
            level: 'info',
            data: 'Processing request...',
          },
        };
        response.write(
          `event: message\ndata: ${JSON.stringify(notification)}\n\n`,
        );

        const result = {
          jsonrpc: '2.0',
          id: body.id,
          result: {
            resultType: 'complete',
            content: [{ type: 'text', text: 'Completed notify-demo' }],
            isError: false,
          },
        };
        response.write(`event: message\ndata: ${JSON.stringify(result)}\n\n`);
        response.end();
        return;
      }

      if (body.params?.name === 'slow-demo') {
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        response.flushHeaders();
        response.write(': keep-alive\n\n');

        response.on('close', () => {
          console.log('slow-demo: client closed SSE stream (cancelled)');
        });
        return;
      }

      response.status(404).json({
        jsonrpc: '2.0',
        id: body.id,
        error: { code: -32601, message: 'Unknown tool' },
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
    `MCP notifications & cancellation example server listening on http://localhost:${port}/mcp`,
  );
});
