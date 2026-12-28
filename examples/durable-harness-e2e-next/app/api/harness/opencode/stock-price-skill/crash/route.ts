import { agent } from '@/agent/opencode/stock-price-skill';
import { createCrashRequestHandler } from '@/lib/create-crash-request-handler';

export const POST = createCrashRequestHandler({ agent });
