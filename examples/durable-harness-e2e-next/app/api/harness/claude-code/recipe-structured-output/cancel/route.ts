import { agent } from '@/agent/claude-code/recipe-structured-output';
import { createCancelRequestHandler } from '@/lib/create-cancel-request-handler';

export const POST = createCancelRequestHandler({ agent });
