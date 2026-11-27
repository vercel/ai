import { agent } from '@/agent/pi/basic';
import { createWithdrawRequestHandler } from '@/lib/create-withdraw-request-handler';

export const POST = createWithdrawRequestHandler({ agent });
