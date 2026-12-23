import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'GitHub Copilot — Built-in Tool Approval',
};

const STORAGE_KEY = 'harness-github-copilot-builtin-tool-approval-chat-id';

export default function GitHubCopilotBuiltinToolApprovalPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/github-copilot/builtin-tool-approval"
        exampleLabel="Built-in Tool Approval"
        harnessLabel="GitHub Copilot"
      />
    </ChatIdProvider>
  );
}
