import ChatIdProvider from '@/components/chat-id-provider';
import PiHarnessChat from '@/components/pi-harness-chat';

export const metadata = {
  title: 'Pi — Stock Price Skill',
};

const STORAGE_KEY = 'harness-pi-stock-price-skill-chat-id';

export default function PiStockPriceSkillPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <PiHarnessChat
        apiRoute="/api/harness/pi/stock-price-skill"
        exampleLabel="Stock Price Skill"
      />
    </ChatIdProvider>
  );
}
