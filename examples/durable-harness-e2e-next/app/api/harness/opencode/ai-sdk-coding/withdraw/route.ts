import { agent } from '@/agent/opencode/ai-sdk-coding';
import { createWithdrawRequestHandler } from '@/lib/create-withdraw-request-handler';

export const POST = createWithdrawRequestHandler({ agent });
