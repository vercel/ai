import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HarnessV1, HarnessV2 } from '@ai-sdk/harness';
import type { HarnessAgent } from '@ai-sdk/harness/agent';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import {
  runAgentTUI,
  type AgentTUIAgent,
  type RunAgentTUIOptions,
} from '@ai-sdk/tui';
import {
  experimental_createSandbox,
  type Experimental_Sandbox as Sandbox,
} from 'ai';
import { config } from 'dotenv';

type TUIHarnessAgent = HarnessAgent<HarnessV1<any> | HarnessV2<any>, any, any>;
type TUIHarnessSession = Awaited<ReturnType<TUIHarnessAgent['createSession']>>;

export type RunTUIOptions = Omit<
  Extract<RunAgentTUIOptions, { agent: AgentTUIAgent }>,
  'agent'
> & {
  agent: TUIHarnessAgent;
  entrypointUrl: string;
  ports?: number[];
};

export async function runTUI(options: RunTUIOptions) {
  const { agent, entrypointUrl, ports, ...tuiOptions } = options;
  loadEnvFiles({ entrypointUrl });

  let sandbox: Sandbox | undefined;
  let session: TUIHarnessSession | undefined;

  try {
    sandbox = await experimental_createSandbox({
      provider: vercelSandbox,
      ...(ports == null ? {} : { ports }),
      template: await agent.getSandboxTemplate(),
      providerOptions: {
        vercel: {
          runtime: 'node24',
        },
      },
    });
    session = await agent.createSession({ sandbox });
    await runAgentTUI({
      ...tuiOptions,
      agent: createTUIAgent({ agent, session }),
    });
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    if (session != null && 'destroy' in session) {
      await session.destroy().catch(() => {});
    }
    try {
      await sandbox?.delete();
    } catch {}
  }
}

function createTUIAgent(options: {
  agent: TUIHarnessAgent;
  session: TUIHarnessSession;
}): AgentTUIAgent {
  const { agent, session } = options;

  return {
    version: 'agent-v1',
    id: agent.id,
    tools: agent.tools,
    generate(request: Parameters<AgentTUIAgent['generate']>[0]) {
      return agent.generate(
        withSession({ request, session }) as Parameters<
          typeof agent.generate
        >[0],
      );
    },
    stream(request: Parameters<AgentTUIAgent['stream']>[0]) {
      return agent.stream(
        withSession({ request, session }) as Parameters<typeof agent.stream>[0],
      );
    },
  } as AgentTUIAgent;
}

function withSession({
  request,
  session,
}: {
  request: unknown;
  session: TUIHarnessSession;
}) {
  const requestObject =
    typeof request === 'object' && request !== null ? request : {};
  return {
    ...requestObject,
    session,
  };
}

function loadEnvFiles(options: { entrypointUrl: string }) {
  const entrypointDir = dirname(fileURLToPath(options.entrypointUrl));
  const cwd = process.cwd();
  const dirs = entrypointDir === cwd ? [entrypointDir] : [entrypointDir, cwd];
  const envFiles = ['.env.local', '.env'];
  const loaded = new Set<string>();

  for (const dir of dirs) {
    for (const envFile of envFiles) {
      const path = `${dir}/${envFile}`;
      if (loaded.has(path) || !existsSync(path)) {
        continue;
      }
      config({ path });
      loaded.add(path);
    }
  }
}
