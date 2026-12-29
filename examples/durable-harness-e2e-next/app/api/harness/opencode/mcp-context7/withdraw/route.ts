import { agent } from '@/agent/opencode/mcp-context7';
import { createWithdrawRequestHandler } from '@/lib/create-withdraw-request-handler';

export const POST = createWithdrawRequestHandler({ agent });
