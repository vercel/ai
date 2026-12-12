import { agent } from '@/agent/codex/recipe-structured-output';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const POST = createSteerRequestHandler({ agent });
