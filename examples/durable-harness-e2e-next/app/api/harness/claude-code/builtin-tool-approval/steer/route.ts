import { agent } from '@/agent/claude-code/builtin-tool-approval';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const POST = createSteerRequestHandler({ agent });
