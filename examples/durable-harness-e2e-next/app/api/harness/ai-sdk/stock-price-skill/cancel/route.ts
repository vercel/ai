import { agent } from '@/agent/ai-sdk/stock-price-skill';
import { createCancelRequestHandler } from '@/lib/create-cancel-request-handler';

export const POST = createCancelRequestHandler({ agent });
