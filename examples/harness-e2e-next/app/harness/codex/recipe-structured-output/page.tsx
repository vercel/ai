import ChatIdProvider from '@/components/chat-id-provider';
import CodexHarnessChat from '@/components/codex-harness-chat';

export const metadata = {
  title: 'Codex — Recipe Structured Output',
};

const STORAGE_KEY = 'harness-codex-recipe-structured-output-chat-id';

export default function CodexRecipeStructuredOutputPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <CodexHarnessChat
        apiRoute="/api/harness/codex/recipe-structured-output"
        exampleLabel="Recipe Structured Output"
      />
    </ChatIdProvider>
  );
}
