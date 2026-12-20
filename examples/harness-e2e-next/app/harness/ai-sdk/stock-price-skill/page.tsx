import AiSdkHarnessChat from '@/components/ai-sdk-harness-chat';
import ChatIdProvider from '@/components/chat-id-provider';

export const metadata = {
  title: 'AI SDK — Stock Price Skill',
};

const STORAGE_KEY = 'harness-ai-sdk-stock-price-skill-chat-id';

export default function AiSdkStockPriceSkillPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <AiSdkHarnessChat
        apiRoute="/api/harness/ai-sdk/stock-price-skill"
        exampleLabel="Stock Price Skill"
      />
    </ChatIdProvider>
  );
}
