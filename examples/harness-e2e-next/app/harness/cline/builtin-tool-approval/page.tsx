import ChatIdProvider from '@/components/chat-id-provider';
import ClineHarnessChat from '@/components/cline-harness-chat';

export const metadata = {
  title: 'Cline — Built-in Tool Approval',
};

const STORAGE_KEY = 'harness-cline-builtin-tool-approval-chat-id';

export default function ClineBuiltinToolApprovalPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ClineHarnessChat
        apiRoute="/api/harness/cline/builtin-tool-approval"
        exampleLabel="Built-in Tool Approval"
      />
    </ChatIdProvider>
  );
}
