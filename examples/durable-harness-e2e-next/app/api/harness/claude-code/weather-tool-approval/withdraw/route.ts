import { agent } from '@/agent/claude-code/weather-tool-approval';
import { createWithdrawRequestHandler } from '@/lib/create-withdraw-request-handler';

export const POST = createWithdrawRequestHandler({ agent });
