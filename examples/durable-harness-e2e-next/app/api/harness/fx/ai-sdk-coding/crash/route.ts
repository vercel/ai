import { agent } from '@/agent/fx/ai-sdk-coding';
import { createCrashRequestHandler } from '@/lib/create-crash-request-handler';

export const maxDuration = 60;

export const POST = createCrashRequestHandler({ agent });
