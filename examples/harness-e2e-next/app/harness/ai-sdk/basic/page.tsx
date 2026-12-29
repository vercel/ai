import AiSdkHarnessChat from '@/components/ai-sdk-harness-chat';
import ChatIdProvider from '@/components/chat-id-provider';

export const metadata = {
  title: 'AI SDK — Basic',
};

const STORAGE_KEY = 'harness-ai-sdk-basic-chat-id';

export default function AiSdkBasicPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <AiSdkHarnessChat
        apiRoute="/api/harness/ai-sdk/basic"
        exampleLabel="Basic"
      />
    </ChatIdProvider>
  );
}
