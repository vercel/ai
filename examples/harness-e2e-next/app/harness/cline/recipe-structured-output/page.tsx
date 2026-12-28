import ChatIdProvider from '@/components/chat-id-provider';
import ClineHarnessChat from '@/components/cline-harness-chat';

export const metadata = {
  title: 'Cline — Recipe Structured Output',
};

const STORAGE_KEY = 'harness-cline-recipe-structured-output-chat-id';

export default function ClineRecipeStructuredOutputPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ClineHarnessChat
        apiRoute="/api/harness/cline/recipe-structured-output"
        exampleLabel="Recipe Structured Output"
      />
    </ChatIdProvider>
  );
}
