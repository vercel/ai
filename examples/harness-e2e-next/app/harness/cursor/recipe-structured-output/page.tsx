import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'Cursor — Recipe Structured Output',
};

const STORAGE_KEY = 'harness-cursor-recipe-structured-output-chat-id';

export default function CursorRecipeStructuredOutputPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/cursor/recipe-structured-output"
        exampleLabel="Recipe Structured Output"
        harnessLabel="Cursor"
      />
    </ChatIdProvider>
  );
}
