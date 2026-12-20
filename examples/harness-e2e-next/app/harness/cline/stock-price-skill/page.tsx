import ChatIdProvider from '@/components/chat-id-provider';
import ClineHarnessChat from '@/components/cline-harness-chat';

export const metadata = {
  title: 'Cline — Stock Price Skill',
};

const STORAGE_KEY = 'harness-cline-stock-price-skill-chat-id';

export default function ClineStockPriceSkillPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ClineHarnessChat
        apiRoute="/api/harness/cline/stock-price-skill"
        exampleLabel="Stock Price Skill"
      />
    </ChatIdProvider>
  );
}
