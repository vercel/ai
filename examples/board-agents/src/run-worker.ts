import 'dotenv/config';
import { createBoard, SUBAGENT_ROLES, type SubagentRole } from './board';
import { runSubagentWorker } from './worker';

function parseRole(value: string | undefined): SubagentRole {
  if (value && (SUBAGENT_ROLES as readonly string[]).includes(value)) {
    return value as SubagentRole;
  }
  console.error(
    `Usage: pnpm worker <${SUBAGENT_ROLES.join('|')}> [profile-name]`,
  );
  process.exit(1);
}

async function main() {
  const role = parseRole(process.argv[2]);
  const profile = process.argv[3] ?? role;
  const { team, close } = createBoard();
  const controller = new AbortController();

  const stop = () => {
    console.log(`\n[${profile}] shutting down...`);
    controller.abort();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);

  console.log(`[${profile}] waiting for ready tasks labeled role=${role}...`);

  const from = process.env.TASK_OWNER ? [process.env.TASK_OWNER] : undefined;

  try {
    await runSubagentWorker({
      team,
      role,
      profile,
      waitSeconds: 300,
      from,
      signal: controller.signal,
      onEvent: message => console.log(message),
    });
  } finally {
    await close();
  }
}

void main().catch(error => {
  console.error(error);
  process.exit(1);
});
