import { agent } from '@/agent/ai-sdk/builtin-tool-approval';
import { createWithdrawRequestHandler } from '@/lib/create-withdraw-request-handler';

export const POST = createWithdrawRequestHandler({ agent });
