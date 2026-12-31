import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'Cursor — Stock Price Skill',
};

const STORAGE_KEY = 'harness-cursor-stock-price-skill-chat-id';

export default function CursorStockPriceSkillPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/cursor/stock-price-skill"
        exampleLabel="Stock Price Skill"
        harnessLabel="Cursor"
      />
    </ChatIdProvider>
  );
}
