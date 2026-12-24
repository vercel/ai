import ChatIdProvider from '@/components/chat-id-provider';
import ClineHarnessChat from '@/components/cline-harness-chat';

export const metadata = {
  title: 'Cline — MCP (context7)',
};

const STORAGE_KEY = 'harness-cline-mcp-context7-chat-id';

export default function ClineMcpContext7Page() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ClineHarnessChat
        apiRoute="/api/harness/cline/mcp-context7"
        exampleLabel="MCP (context7)"
      />
    </ChatIdProvider>
  );
}
