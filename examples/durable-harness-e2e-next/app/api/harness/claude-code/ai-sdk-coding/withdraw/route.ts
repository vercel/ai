import { agent } from '@/agent/claude-code/ai-sdk-coding';
import { createWithdrawRequestHandler } from '@/lib/create-withdraw-request-handler';

export const maxDuration = 60;

export const POST = createWithdrawRequestHandler({ agent });
