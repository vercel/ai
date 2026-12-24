import { agent } from '@/agent/fx/recipe-structured-output';
import { createCrashRequestHandler } from '@/lib/create-crash-request-handler';

export const POST = createCrashRequestHandler({ agent });
