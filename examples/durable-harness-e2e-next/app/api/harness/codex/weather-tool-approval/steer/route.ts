import { agent } from '@/agent/codex/weather-tool-approval';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const POST = createSteerRequestHandler({ agent });
