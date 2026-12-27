import { agent } from '@/agent/codex/weather-tool-approval';
import { createPromptRequestHandler } from '@/lib/create-prompt-request-handler';

export const POST = createPromptRequestHandler({ agent });
