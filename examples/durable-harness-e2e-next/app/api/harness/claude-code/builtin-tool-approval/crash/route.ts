import { agent } from '@/agent/claude-code/builtin-tool-approval';
import { createCrashRequestHandler } from '@/lib/create-crash-request-handler';

export const POST = createCrashRequestHandler({ agent });
