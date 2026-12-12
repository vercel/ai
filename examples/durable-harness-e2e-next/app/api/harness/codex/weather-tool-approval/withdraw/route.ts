import { agent } from '@/agent/codex/weather-tool-approval';
import { createWithdrawRequestHandler } from '@/lib/create-withdraw-request-handler';

export const POST = createWithdrawRequestHandler({ agent });
