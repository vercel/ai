import { agent } from '@/agent/claude-code/stock-price-skill';
import { createCancelRequestHandler } from '@/lib/create-cancel-request-handler';

export const POST = createCancelRequestHandler({ agent });
