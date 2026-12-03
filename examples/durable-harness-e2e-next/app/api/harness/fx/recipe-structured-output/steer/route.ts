import { agent } from '@/agent/fx/recipe-structured-output';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const POST = createSteerRequestHandler({ agent });
