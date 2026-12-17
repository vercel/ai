import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'GitHub Copilot — Stock Price Skill',
};

const STORAGE_KEY = 'harness-github-copilot-stock-price-skill-chat-id';

export default function GitHubCopilotStockPriceSkillPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/github-copilot/stock-price-skill"
        exampleLabel="Stock Price Skill"
        harnessLabel="GitHub Copilot"
      />
    </ChatIdProvider>
  );
}
