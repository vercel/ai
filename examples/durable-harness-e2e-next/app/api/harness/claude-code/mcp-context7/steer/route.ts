import { agent } from '@/agent/claude-code/mcp-context7';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const POST = createSteerRequestHandler({ agent });
