import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'fx — Built-in Tool Approval',
};

const STORAGE_KEY = 'harness-fx-builtin-tool-approval-chat-id';

export default function FxBuiltinToolApprovalPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/fx/builtin-tool-approval"
        exampleLabel="Built-in Tool Approval"
        harnessLabel="fx"
      />
    </ChatIdProvider>
  );
}
