import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'Cursor — Built-in Tool Approval',
};

const STORAGE_KEY = 'harness-cursor-builtin-tool-approval-chat-id';

export default function CursorBuiltinToolApprovalPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/cursor/builtin-tool-approval"
        exampleLabel="Built-in Tool Approval"
        harnessLabel="Cursor"
      />
    </ChatIdProvider>
  );
}
