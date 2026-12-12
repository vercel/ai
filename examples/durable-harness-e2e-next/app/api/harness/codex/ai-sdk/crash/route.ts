import { agent } from '@/agent/codex/ai-sdk';
import { createCrashRequestHandler } from '@/lib/create-crash-request-handler';

export const maxDuration = 60;

export const POST = createCrashRequestHandler({ agent });
