import { agent } from '@/agent/claude-code/recipe-structured-output';
import { createWithdrawRequestHandler } from '@/lib/create-withdraw-request-handler';

export const POST = createWithdrawRequestHandler({ agent });
