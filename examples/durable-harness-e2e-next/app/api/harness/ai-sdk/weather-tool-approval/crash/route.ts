import { agent } from '@/agent/ai-sdk/weather-tool-approval';
import { createCrashRequestHandler } from '@/lib/create-crash-request-handler';

export const POST = createCrashRequestHandler({ agent });
