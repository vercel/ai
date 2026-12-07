import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type ToolSet,
} from 'ai';
import { createUserGateway, getErrorMessage } from '@/lib/gateway';
import { getLanguageModels } from '@/lib/models';
import type { ChatMessage } from '@/lib/chat';
import { getFreshSession } from '@/lib/session';

export async function POST(request: Request) {
  const session = await getFreshSession();

  if (!session) {
    return new Response('Your session expired. Reload to sign in again.', {
      status: 401,
    });
  }

  if (!session.team) {
    return new Response('Grant access to a team that can use AI Gateway.', {
      status: 403,
    });
  }

  const { model, messages }: { model?: unknown; messages?: ChatMessage[] } =
    await request.json().catch(() => ({}));

  if (typeof model !== 'string' || !Array.isArray(messages)) {
    return new Response('Expected a model and messages.', { status: 400 });
  }

  const { accessToken, team } = session;

  // Without a limit, some providers request as many output tokens as the
  // context window has, which fails because the prompt needs room too. The
  // public catalog is cached, so this does not slow down the request.
  const { maxOutputTokens } =
    (await getLanguageModels()).find(option => option.id === model) ?? {};

  // Authenticated with the user's access token and billed to their team.
  const gateway = createUserGateway({ accessToken, team });
  const result = streamText({
    model: gateway(model),
    messages: await convertToModelMessages(messages),
    maxOutputTokens,
    // Stop clicks abort the request. Forwarding the signal stops the model,
    // so the team is not billed for tokens that nobody reads.
    abortSignal: request.signal,
    // Some providers only send the reasoning text when asked to. Options for
    // other providers than the one that serves the model are ignored.
    providerOptions: {
      openai: { reasoningSummary: 'auto' },
      google: { thinkingConfig: { includeThoughts: true } },
    },
  });

  const stream = createUIMessageStream<ChatMessage>({
    execute: async ({ writer }) => {
      // Forwards the reply. The finish chunk is sent last, with the cost.
      const reply = toUIMessageStream<ToolSet, ChatMessage>({
        stream: result.stream,
        onError: error => getErrorMessage(error, team),
        sendFinish: false,
        // The column can switch models between replies, so each reply
        // records its model as soon as it starts.
        messageMetadata: ({ part }) =>
          part.type === 'start' ? { model } : undefined,
      });
      for await (const chunk of reply) {
        writer.write(chunk);
      }

      // The provider metadata of the reply has the cost.
      let cost: number | undefined;

      try {
        const gatewayMetadata = (await result.providerMetadata)?.gateway;
        const value = Number(
          gatewayMetadata?.gatewayCost ?? gatewayMetadata?.cost,
        );
        cost = Number.isFinite(value) ? value : undefined;
      } catch {
        // The reply failed. The error is already in the stream.
      }

      writer.write({ type: 'finish', messageMetadata: { model, cost } });
    },
    onError: error => getErrorMessage(error, team),
  });

  return createUIMessageStreamResponse({ stream });
}
