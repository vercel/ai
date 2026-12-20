import ChatIdProvider from '@/components/chat-id-provider';
import PiHarnessChat from '@/components/pi-harness-chat';

export const metadata = {
  title: 'Pi — Built-in Tool Approval',
};

const STORAGE_KEY = 'harness-pi-builtin-tool-approval-chat-id';

export default function PiBuiltinToolApprovalPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <PiHarnessChat
        apiRoute="/api/harness/pi/builtin-tool-approval"
        exampleLabel="Built-in Tool Approval"
      />
    </ChatIdProvider>
  );
}
