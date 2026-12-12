import { agent } from '@/agent/codex/builtin-tool-approval';
import { createPromptRequestHandler } from '@/lib/create-prompt-request-handler';

export const POST = createPromptRequestHandler({ agent });
