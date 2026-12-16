import { agent } from '@/agent/codex/ai-sdk';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const maxDuration = 60;

export const POST = createSteerRequestHandler({ agent });
