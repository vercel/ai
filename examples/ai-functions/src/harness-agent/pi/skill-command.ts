import { HarnessAgent, type HarnessAgentSession } from '@ai-sdk/harness/agent';
import { createPi } from './_create';
import { vercelSandbox } from '@ai-sdk/sandbox-vercel';
import { experimental_createSandbox } from 'ai';
import { printFullStream } from '../../lib/print-full-stream';
import { run } from '../../lib/run';

const pi = createPi();

/*
 * A prompt that starts with `/skill:<name>` invokes a skill explicitly instead
 * of leaving it to the agent to decide. The skill's `SKILL.md` lives in the
 * sandbox, so its content is read from the sandbox and sent to the model
 * ahead of the rest of the prompt.
 */
run(async () => {
  const agent = new HarnessAgent({
    harness: pi,
    skills: [
      {
        name: 'release-notes-format',
        description:
          'Use when the user asks to write, draft, or update release notes. Provides our team-specific format that you will not know otherwise.',
        content: `# Release notes format

Before drafting release notes, read \`release-notes-format.md\`. It is the source of truth for the section order, tone, PR reference style, and version-tag rule.`,
        files: [
          {
            path: 'release-notes-format.md',
            content: `# Release notes format reference

Structure release notes as exactly three top-level sections in this order:

## Highlights
User-facing new features. One short paragraph per item, present tense.
Reference PRs inline as bare \`#1234\` (no link).

## Fixes
Bug fixes only. One bullet per fix, imperative mood ("Fix X" not "Fixed X").

## Breaking changes
Schema changes, removed APIs, behaviour changes that require migration.
Each item: a one-line summary followed by a "**Migration:**" sub-bullet.
Omit this section entirely if there are no breaking changes.

End the document with the version tag on a line by itself, prefixed with \`v\`.`,
          },
        ],
      },
    ],
  });

  const sandbox = await experimental_createSandbox({
    provider: vercelSandbox,
    timeout: 10 * 60 * 1000,
    template: await agent.getSandboxTemplate(),
    providerOptions: {
      vercel: {
        runtime: 'node24',
      },
    },
  });
  let session: HarnessAgentSession | undefined;
  try {
    session = await agent.createSession({ sandbox });
    const result = await agent.stream({
      session,
      prompt:
        '/skill:release-notes-format Draft release notes for v2.4.0. We added a dark mode toggle in #892, fixed an autofocus bug in the search bar in #901, and renamed the `--legacy` CLI flag to `--compat` (old flag removed, no alias).',
    });
    await printFullStream({ result });
  } finally {
    await session?.destroy();
    await sandbox.delete();
  }
});
