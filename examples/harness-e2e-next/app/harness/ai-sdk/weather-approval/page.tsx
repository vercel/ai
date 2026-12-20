import AiSdkHarnessChat from '@/components/ai-sdk-harness-chat';
import ChatIdProvider from '@/components/chat-id-provider';

export const metadata = {
  title: 'AI SDK — Weather Approval',
};

const STORAGE_KEY = 'harness-ai-sdk-weather-approval-chat-id';

export default function AiSdkWeatherApprovalPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <AiSdkHarnessChat
        apiRoute="/api/harness/ai-sdk/weather-approval"
        exampleLabel="Weather Approval"
      />
    </ChatIdProvider>
  );
}
