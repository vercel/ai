import { agent } from '@/agent/codex/builtin-tool-approval';
import { createCrashRequestHandler } from '@/lib/create-crash-request-handler';

export const POST = createCrashRequestHandler({ agent });
