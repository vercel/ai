import ChatIdProvider from '@/components/chat-id-provider';
import ClaudeCodeHarnessChat from '@/components/claude-code-harness-chat';

export const metadata = {
  title: 'Claude Code — MCP (context7)',
};

const STORAGE_KEY = 'harness-claude-code-mcp-context7-chat-id';

export default function ClaudeCodeMcpContext7Page() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ClaudeCodeHarnessChat
        apiRoute="/api/harness/claude-code/mcp-context7"
        exampleLabel="MCP (context7)"
      />
    </ChatIdProvider>
  );
}
