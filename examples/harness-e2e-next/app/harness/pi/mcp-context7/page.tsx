import ChatIdProvider from '@/components/chat-id-provider';
import PiHarnessChat from '@/components/pi-harness-chat';

export const metadata = {
  title: 'Pi — MCP (context7)',
};

const STORAGE_KEY = 'harness-pi-mcp-context7-chat-id';

export default function PiMcpContext7Page() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <PiHarnessChat
        apiRoute="/api/harness/pi/mcp-context7"
        exampleLabel="MCP (context7)"
      />
    </ChatIdProvider>
  );
}
