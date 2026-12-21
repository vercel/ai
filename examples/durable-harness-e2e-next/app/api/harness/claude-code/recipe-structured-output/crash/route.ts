import { agent } from '@/agent/claude-code/recipe-structured-output';
import { createCrashRequestHandler } from '@/lib/create-crash-request-handler';

export const POST = createCrashRequestHandler({ agent });
