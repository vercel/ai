import ChatIdProvider from '@/components/chat-id-provider';
import CodexHarnessChat from '@/components/codex-harness-chat';

export const metadata = {
  title: 'Codex — MCP (context7)',
};

const STORAGE_KEY = 'harness-codex-mcp-context7-chat-id';

export default function CodexMcpContext7Page() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <CodexHarnessChat
        apiRoute="/api/harness/codex/mcp-context7"
        exampleLabel="MCP (context7)"
      />
    </ChatIdProvider>
  );
}
