import ChatIdProvider from '@/components/chat-id-provider';
import OpenCodeHarnessChat from '@/components/opencode-harness-chat';

export const metadata = {
  title: 'OpenCode — Built-in Tool Approval',
};

const STORAGE_KEY = 'harness-opencode-builtin-tool-approval-chat-id';

export default function OpenCodeBuiltinToolApprovalPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <OpenCodeHarnessChat
        apiRoute="/api/harness/opencode/builtin-tool-approval"
        exampleLabel="Built-in Tool Approval"
      />
    </ChatIdProvider>
  );
}
