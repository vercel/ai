import { agent } from '@/agent/opencode/stock-price-skill';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const POST = createSteerRequestHandler({ agent });
