import AiSdkHarnessChat from '@/components/ai-sdk-harness-chat';
import ChatIdProvider from '@/components/chat-id-provider';

export const metadata = {
  title: 'AI SDK — AI SDK Coding',
};

const STORAGE_KEY = 'harness-ai-sdk-ai-sdk-coding-chat-id';

export default function AiSdkAiSdkCodingPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <AiSdkHarnessChat
        apiRoute="/api/harness/ai-sdk/ai-sdk-coding"
        exampleLabel="AI SDK Coding"
      />
    </ChatIdProvider>
  );
}
