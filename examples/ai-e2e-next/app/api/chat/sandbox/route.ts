import {
  sandboxAgent,
  type SandboxAgentUIMessage,
} from '@/agent/openai/sandbox-agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  createAgentUIStreamResponse,
  experimental_createSandbox,
  experimental_getSandbox,
} from 'ai';

async function getOrCreateSandbox(sandboxName?: string) {
  if (sandboxName != null) {
    try {
      const sandbox = await experimental_getSandbox({
        provider: vercelSandbox,
        sandboxId: sandboxName,
      });
      const status = await sandbox.getStatus();
      if (status !== 'stopped' && status !== 'failed') {
        return sandbox;
      }
    } catch {
      // If the previous sandbox is gone, fall through and create a new one.
    }
  }

  return experimental_createSandbox({
    provider: vercelSandbox,
    timeout: 60_000 * 3,
  });
}

function getLatestSandboxName(messages: SandboxAgentUIMessage[]) {
  return messages.findLast(message => message.metadata?.sandboxName)?.metadata
    ?.sandboxName;
}

export async function POST(req: Request) {
  const { messages }: { messages: SandboxAgentUIMessage[] } = await req.json();

  const sandbox = await getOrCreateSandbox(getLatestSandboxName(messages));

  return createAgentUIStreamResponse({
    agent: sandboxAgent,
    uiMessages: messages,
    originalMessages: messages,
    experimental_sandbox: sandbox,
    messageMetadata: ({ part }) => {
      if (part.type === 'start') {
        return { sandboxName: sandbox.id };
      }
    },
  });
}
