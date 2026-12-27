import ChatIdProvider from '@/components/chat-id-provider';
import ClaudeCodeHarnessChat from '@/components/claude-code-harness-chat';

export const metadata = {
  title: 'Claude Code — Stock Price Skill',
};

const STORAGE_KEY = 'harness-claude-code-stock-price-skill-chat-id';

export default function ClaudeCodeStockPriceSkillPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ClaudeCodeHarnessChat
        apiRoute="/api/harness/claude-code/stock-price-skill"
        exampleLabel="Stock Price Skill"
      />
    </ChatIdProvider>
  );
}
