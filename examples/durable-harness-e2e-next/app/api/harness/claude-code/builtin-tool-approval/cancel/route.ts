import { agent } from '@/agent/claude-code/builtin-tool-approval';
import { createCancelRequestHandler } from '@/lib/create-cancel-request-handler';

export const POST = createCancelRequestHandler({ agent });
