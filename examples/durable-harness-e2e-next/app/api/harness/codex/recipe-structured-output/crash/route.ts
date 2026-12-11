import { agent } from '@/agent/codex/recipe-structured-output';
import { createCrashRequestHandler } from '@/lib/create-crash-request-handler';

export const POST = createCrashRequestHandler({ agent });
