import { agent } from '@/agent/ai-sdk/stock-price-skill';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const POST = createSteerRequestHandler({ agent });
