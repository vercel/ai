'use client';

import { useChatId } from '@/components/chat-id-provider';
import ClaudeCodeHarnessChat from '@/components/claude-code/claude-code-harness-chat';
import CodexHarnessChat from '@/components/codex/codex-harness-chat';
import AiSdkHarnessChat from '@/components/ai-sdk/ai-sdk-harness-chat';
import FxHarnessChat from '@/components/fx/fx-harness-chat';
import OpenCodeHarnessChat from '@/components/opencode/opencode-harness-chat';
import PiHarnessChat from '@/components/pi/pi-harness-chat';
import { AGENT_CONFIGURATIONS } from '@/lib/harness';

/**
 * Chat for the harness the current browser tab's session runs on.
 */
export default function SessionHarnessChat() {
  const { harness, configuration } = useChatId();
  const exampleLabel = AGENT_CONFIGURATIONS[configuration].label;
  switch (harness) {
    case 'pi':
      return <PiHarnessChat exampleLabel={exampleLabel} />;
    case 'fx':
      return <FxHarnessChat exampleLabel={exampleLabel} />;
    case 'claude-code':
      return <ClaudeCodeHarnessChat exampleLabel={exampleLabel} />;
    case 'codex':
      return <CodexHarnessChat exampleLabel={exampleLabel} />;
    case 'ai-sdk':
      return <AiSdkHarnessChat exampleLabel={exampleLabel} />;
    case 'opencode':
      return <OpenCodeHarnessChat exampleLabel={exampleLabel} />;
  }
}
