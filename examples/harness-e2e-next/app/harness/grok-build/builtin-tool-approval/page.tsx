import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'Grok Build — Built-in Tool Approval',
};

const STORAGE_KEY = 'harness-grok-build-builtin-tool-approval-chat-id';

export default function GrokBuildBuiltinToolApprovalPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/grok-build/builtin-tool-approval"
        exampleLabel="Built-in Tool Approval"
        harnessLabel="Grok Build"
      />
    </ChatIdProvider>
  );
}
