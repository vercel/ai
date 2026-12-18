import { agent } from '@/agent/pi/weather-tool-approval';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const POST = createSteerRequestHandler({ agent });
