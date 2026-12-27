import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'GitHub Copilot — MCP (context7)',
};

const STORAGE_KEY = 'harness-github-copilot-mcp-context7-chat-id';

export default function GitHubCopilotMcpContext7Page() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/github-copilot/mcp-context7"
        exampleLabel="MCP (context7)"
        harnessLabel="GitHub Copilot"
      />
    </ChatIdProvider>
  );
}
