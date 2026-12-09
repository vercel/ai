import { agent } from '@/agent/fx/builtin-tool-approval';
import { createSteerRequestHandler } from '@/lib/create-steer-request-handler';

export const POST = createSteerRequestHandler({ agent });
