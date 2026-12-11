import express, { type Response } from 'express';

const app = express();
app.use(express.json({ limit: '64kb' }));

const protocolVersion = '2026-07-28';
const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3002);
const MAX_PROGRESS_TOKEN_LENGTH = 128;
const MAX_PROCESS_BATCH_STEPS = 20;
const MAX_UNBOUNDED_BATCH_HEARTBEATS = 100;
const DRAIN_TIMEOUT_MS = 5000;

function parseProgressToken(
  value: unknown,
):
  | { valid: true; token: string | number | undefined }
  | { valid: false; message: string } {
  if (value === undefined) {
    return { valid: true, token: undefined };
  }

  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return { valid: true, token: value };
  }

  if (typeof value === 'string' && value.length <= MAX_PROGRESS_TOKEN_LENGTH) {
    return { valid: true, token: value };
  }

  return {
    valid: false,
    message: `progressToken must be an integer or a string of at most ${MAX_PROGRESS_TOKEN_LENGTH} characters`,
  };
}

function createSseStreamController(response: Response) {
  let closed = false;
  let stepTimer: ReturnType<typeof setTimeout> | undefined;
  let drainTimer: ReturnType<typeof setTimeout> | undefined;
  let onDrainListener: (() => void) | undefined;

  const cleanup = () => {
    closed = true;
    if (stepTimer != null) {
      clearTimeout(stepTimer);
      stepTimer = undefined;
    }
    if (drainTimer != null) {
      clearTimeout(drainTimer);
      drainTimer = undefined;
    }
    if (onDrainListener != null) {
      response.off('drain', onDrainListener);
      onDrainListener = undefined;
    }
  };

  response.on('close', cleanup);

  const isClosed = () => closed || response.destroyed || response.writableEnded;

  const writeEvent = (
    payload: Record<string, unknown>,
    onReady: () => void,
  ) => {
    if (isClosed()) {
      cleanup();
      return;
    }

    const canContinue = response.write(
      `event: message\ndata: ${JSON.stringify(payload)}\n\n`,
    );
    if (canContinue) {
      onReady();
      return;
    }

    // Pause production until the socket drains, or close unresponsive slow readers.
    onDrainListener = () => {
      if (drainTimer != null) {
        clearTimeout(drainTimer);
        drainTimer = undefined;
      }
      onDrainListener = undefined;
      if (!isClosed()) {
        onReady();
      }
    };
    response.once('drain', onDrainListener);
    drainTimer = setTimeout(() => {
      cleanup();
      response.destroy();
    }, DRAIN_TIMEOUT_MS);
  };

  const schedule = (delayMs: number, fn: () => void) => {
    if (isClosed()) {
      cleanup();
      return;
    }
    stepTimer = setTimeout(() => {
      stepTimer = undefined;
      if (!isClosed()) {
        fn();
      }
    }, delayMs);
  };

  return { writeEvent, schedule, cleanup, isClosed };
}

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
              name: 'ai-sdk-mcp-progress-example',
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
              name: 'process-batch',
              description:
                'Processes a batch of items while streaming progress updates.',
              inputSchema: {
                type: 'object',
                properties: {
                  steps: { type: 'number' },
                },
                additionalProperties: false,
              },
            },
            {
              name: 'unbounded-batch',
              description:
                'Streams progress updates to exercise maxTotalTimeout.',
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
      const parsedToken = parseProgressToken(body.params?._meta?.progressToken);
      if (!parsedToken.valid) {
        response.status(400).json({
          jsonrpc: '2.0',
          id: body.id,
          error: {
            code: -32602,
            message: parsedToken.message,
          },
        });
        return;
      }
      const progressToken = parsedToken.token;

      if (body.params?.name === 'process-batch') {
        const rawSteps = body.params.arguments?.steps;
        const total =
          typeof rawSteps === 'number' &&
          Number.isInteger(rawSteps) &&
          rawSteps > 0
            ? Math.min(rawSteps, MAX_PROCESS_BATCH_STEPS)
            : 3;

        response.writeHead(200, { 'content-type': 'text/event-stream' });
        response.flushHeaders();

        const stream = createSseStreamController(response);
        let step = 0;

        const runStep = () => {
          step += 1;

          const finishOrContinue = () => {
            if (step >= total) {
              stream.writeEvent(
                {
                  jsonrpc: '2.0',
                  id: body.id,
                  result: {
                    resultType: 'complete',
                    content: [
                      {
                        type: 'text',
                        text: `Finished processing ${total} steps`,
                      },
                    ],
                    isError: false,
                  },
                },
                () => {
                  stream.cleanup();
                  if (!response.writableEnded) {
                    response.end();
                  }
                },
              );
              return;
            }

            stream.schedule(70, runStep);
          };

          if (progressToken != null) {
            stream.writeEvent(
              {
                jsonrpc: '2.0',
                method: 'notifications/progress',
                params: {
                  progressToken,
                  progress: step,
                  total,
                  message: `Processed step ${step} of ${total}`,
                },
              },
              finishOrContinue,
            );
          } else {
            finishOrContinue();
          }
        };

        stream.schedule(70, runStep);
        return;
      }

      if (body.params?.name === 'unbounded-batch') {
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        response.flushHeaders();

        const stream = createSseStreamController(response);
        let step = 0;

        const runHeartbeat = () => {
          step += 1;

          const nextOrEnd = () => {
            if (step >= MAX_UNBOUNDED_BATCH_HEARTBEATS) {
              stream.cleanup();
              if (!response.writableEnded) {
                response.end();
              }
              return;
            }
            stream.schedule(50, runHeartbeat);
          };

          if (progressToken != null) {
            stream.writeEvent(
              {
                jsonrpc: '2.0',
                method: 'notifications/progress',
                params: {
                  progressToken,
                  progress: step,
                  message: `Heartbeat ${step}`,
                },
              },
              nextOrEnd,
            );
          } else {
            nextOrEnd();
          }
        };

        stream.schedule(50, runHeartbeat);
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

app.listen(port, host, () => {
  console.log(
    `MCP progress example server listening on http://${host}:${port}/mcp`,
  );
});
