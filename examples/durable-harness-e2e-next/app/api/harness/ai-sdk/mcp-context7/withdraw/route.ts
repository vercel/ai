import { agent } from '@/agent/ai-sdk/mcp-context7';
import { createWithdrawRequestHandler } from '@/lib/create-withdraw-request-handler';

export const POST = createWithdrawRequestHandler({ agent });
