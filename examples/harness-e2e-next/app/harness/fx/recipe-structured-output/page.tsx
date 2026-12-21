import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'fx — Recipe Structured Output',
};

const STORAGE_KEY = 'harness-fx-recipe-structured-output-chat-id';

export default function FxRecipeStructuredOutputPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/fx/recipe-structured-output"
        exampleLabel="Recipe Structured Output"
        harnessLabel="fx"
      />
    </ChatIdProvider>
  );
}
