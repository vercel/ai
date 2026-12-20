import { agent } from '@/agent/opencode/weather-tool-approval';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const POST = createSteerRequestHandler({ agent });
