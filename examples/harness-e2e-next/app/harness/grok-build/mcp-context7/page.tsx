import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'Grok Build — MCP (context7)',
};

const STORAGE_KEY = 'harness-grok-build-mcp-context7-chat-id';

export default function GrokBuildMcpContext7Page() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/grok-build/mcp-context7"
        exampleLabel="MCP (context7)"
        harnessLabel="Grok Build"
      />
    </ChatIdProvider>
  );
}
