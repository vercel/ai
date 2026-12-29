import { agent } from '@/agent/opencode/recipe-structured-output';
import { createCancelRequestHandler } from '@/lib/create-cancel-request-handler';

export const POST = createCancelRequestHandler({ agent });
