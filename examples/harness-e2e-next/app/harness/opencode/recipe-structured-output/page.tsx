import ChatIdProvider from '@/components/chat-id-provider';
import OpenCodeHarnessChat from '@/components/opencode-harness-chat';

export const metadata = {
  title: 'OpenCode — Recipe Structured Output',
};

const STORAGE_KEY = 'harness-opencode-recipe-structured-output-chat-id';

export default function OpenCodeRecipeStructuredOutputPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <OpenCodeHarnessChat
        apiRoute="/api/harness/opencode/recipe-structured-output"
        exampleLabel="Recipe Structured Output"
      />
    </ChatIdProvider>
  );
}
