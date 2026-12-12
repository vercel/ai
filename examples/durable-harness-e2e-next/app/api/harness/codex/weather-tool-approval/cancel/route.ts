import { agent } from '@/agent/codex/weather-tool-approval';
import { createCancelRequestHandler } from '@/lib/create-cancel-request-handler';

export const POST = createCancelRequestHandler({ agent });
