'use client';

import { getBrowserDurableAgent } from '@/agent/browser-agents';
import type { HarnessId, ScenarioId } from '@/lib/harness-config';
import { getHarnessArenaErrorMessage } from '@/lib/harness-ui-stream';
import {
  readStoredAgentSession,
  writeStoredAgentSession,
  type StoredAgentSession,
} from '@/lib/stored-agent-session';
import { createUnkernelSandboxSession } from '@/lib/unkernel-sandbox';
import {
  convertToModelMessages,
  type ChatTransport,
  type UIMessage,
  type UIMessageChunk,
} from 'ai';

async function ensureStoredSession({
  harness,
  scenario,
  chatId,
}: {
  harness: HarnessId;
  scenario: ScenarioId;
  chatId: string;
}): Promise<StoredAgentSession> {
  const existing = readStoredAgentSession({ chatId });
  if (existing != null) {
    return existing;
  }
  const agent = await getBrowserDurableAgent({ harness, scenario });
  const sandboxSession = await createUnkernelSandboxSession();
  const session = await agent.createSession({
    sessionId: chatId,
    sandboxSession,
  });
  const stored: StoredAgentSession = {
    sessionId: session.sessionId,
    sandboxId: session.sandboxId,
    runId: session.runId,
    scenario,
  };
  writeStoredAgentSession({ chatId, session: stored });
  return stored;
}

export function createBrowserHarnessTransport({
  harness,
  scenario,
  chatId,
}: {
  harness: HarnessId;
  scenario: ScenarioId;
  chatId: string;
}): ChatTransport<UIMessage> {
  return {
    async sendMessages({ messages, abortSignal }) {
      const [agent, stored] = await Promise.all([
        getBrowserDurableAgent({ harness, scenario }),
        ensureStoredSession({ harness, scenario, chatId }),
      ]);
      const session = await agent.createSession(stored);
      const modelMessages = await convertToModelMessages(messages);
      const result = await agent.stream({
        session,
        messages: modelMessages,
        abortSignal,
      });
      return result.toUIMessageStream({
        onError: getHarnessArenaErrorMessage,
        originalMessages: messages,
      }) as ReadableStream<UIMessageChunk>;
    },

    async reconnectToStream() {
      const stored = readStoredAgentSession({ chatId });
      if (stored == null) return null;
      const agent = await getBrowserDurableAgent({ harness, scenario });
      const session = await agent.createSession(stored);
      try {
        const result = await agent.readStream({ session });
        /*
         * Unlike `@workflow/world-local`, `workflow-world-browser` does not
         * automatically re-enqueue active runs after a tab reload. Trigger a
         * recovery drive in the background so any unfinished turn interrupted
         * by the reload resumes and continues streaming into `readStream()`.
         */
        void agent.drive({ session }).catch(error => {
          console.error(
            '[harness-arena-in-browser] Recovery drive failed.',
            error,
          );
        });
        return result.toUIMessageStream({
          onError: getHarnessArenaErrorMessage,
        }) as ReadableStream<UIMessageChunk>;
      } catch (error) {
        if (error instanceof Error && error.message.includes('has no turn')) {
          return null;
        }
        throw error;
      }
    },
  };
}
