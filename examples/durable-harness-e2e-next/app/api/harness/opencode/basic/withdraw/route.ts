import { agent } from '@/agent/opencode/basic';
import { createWithdrawRequestHandler } from '@/lib/create-withdraw-request-handler';

export const POST = createWithdrawRequestHandler({ agent });
