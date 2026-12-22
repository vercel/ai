import AiSdkHarnessChat from '@/components/ai-sdk-harness-chat';
import ChatIdProvider from '@/components/chat-id-provider';

export const metadata = {
  title: 'AI SDK — MCP (context7)',
};

const STORAGE_KEY = 'harness-ai-sdk-mcp-context7-chat-id';

export default function AiSdkMcpContext7Page() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <AiSdkHarnessChat
        apiRoute="/api/harness/ai-sdk/mcp-context7"
        exampleLabel="MCP (context7)"
      />
    </ChatIdProvider>
  );
}
