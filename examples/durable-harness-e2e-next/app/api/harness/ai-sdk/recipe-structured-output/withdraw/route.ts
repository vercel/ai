import { agent } from '@/agent/ai-sdk/recipe-structured-output';
import { createWithdrawRequestHandler } from '@/lib/create-withdraw-request-handler';

export const POST = createWithdrawRequestHandler({ agent });
