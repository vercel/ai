import ChatIdProvider from '@/components/chat-id-provider';
import ClaudeCodeHarnessChat from '@/components/claude-code-harness-chat';

export const metadata = {
  title: 'Claude Code — Built-in Tool Approval',
};

const STORAGE_KEY = 'harness-claude-code-builtin-tool-approval-chat-id';

export default function ClaudeCodeBuiltinToolApprovalPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ClaudeCodeHarnessChat
        apiRoute="/api/harness/claude-code/builtin-tool-approval"
        exampleLabel="Built-in Tool Approval"
      />
    </ChatIdProvider>
  );
}
