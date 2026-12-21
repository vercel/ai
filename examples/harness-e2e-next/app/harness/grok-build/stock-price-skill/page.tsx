import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'Grok Build — Stock Price Skill',
};

const STORAGE_KEY = 'harness-grok-build-stock-price-skill-chat-id';

export default function GrokBuildStockPriceSkillPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/grok-build/stock-price-skill"
        exampleLabel="Stock Price Skill"
        harnessLabel="Grok Build"
      />
    </ChatIdProvider>
  );
}
