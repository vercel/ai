import { agent } from '@/agent/ai-sdk/ai-sdk';
import { createWithdrawRequestHandler } from '@/lib/create-withdraw-request-handler';

export const maxDuration = 60;

export const POST = createWithdrawRequestHandler({ agent });
