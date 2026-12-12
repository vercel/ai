import { agent } from '@/agent/ai-sdk/stock-price-skill';
import { createWithdrawRequestHandler } from '@/lib/create-withdraw-request-handler';

export const POST = createWithdrawRequestHandler({ agent });
