import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'fx — Stock Price Skill',
};

const STORAGE_KEY = 'harness-fx-stock-price-skill-chat-id';

export default function FxStockPriceSkillPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/fx/stock-price-skill"
        exampleLabel="Stock Price Skill"
        harnessLabel="fx"
      />
    </ChatIdProvider>
  );
}
