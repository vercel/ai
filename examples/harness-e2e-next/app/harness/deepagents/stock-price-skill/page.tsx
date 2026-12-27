import ChatIdProvider from '@/components/chat-id-provider';
import DeepAgentsHarnessChat from '@/components/deepagents-harness-chat';

export const metadata = {
  title: 'Deep Agents — Stock Price Skill',
};

const STORAGE_KEY = 'harness-deepagents-stock-price-skill-chat-id';

export default function DeepAgentsStockPriceSkillPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <DeepAgentsHarnessChat
        apiRoute="/api/harness/deepagents/stock-price-skill"
        exampleLabel="Stock Price Skill"
      />
    </ChatIdProvider>
  );
}
