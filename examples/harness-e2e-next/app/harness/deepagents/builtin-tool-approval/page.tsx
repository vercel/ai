import ChatIdProvider from '@/components/chat-id-provider';
import DeepAgentsHarnessChat from '@/components/deepagents-harness-chat';

export const metadata = {
  title: 'Deep Agents — Built-in Tool Approval',
};

const STORAGE_KEY = 'harness-deepagents-builtin-tool-approval-chat-id';

export default function DeepAgentsBuiltinToolApprovalPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <DeepAgentsHarnessChat
        apiRoute="/api/harness/deepagents/builtin-tool-approval"
        exampleLabel="Built-in Tool Approval"
      />
    </ChatIdProvider>
  );
}
