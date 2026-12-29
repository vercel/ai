import { agent } from '@/agent/ai-sdk/stock-price-skill';
import { createCrashRequestHandler } from '@/lib/create-crash-request-handler';

export const POST = createCrashRequestHandler({ agent });
