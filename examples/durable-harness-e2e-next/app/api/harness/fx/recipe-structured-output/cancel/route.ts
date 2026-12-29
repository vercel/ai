import { agent } from '@/agent/fx/recipe-structured-output';
import { createCancelRequestHandler } from '@/lib/create-cancel-request-handler';

export const POST = createCancelRequestHandler({ agent });
