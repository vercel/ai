import AiSdkHarnessChat from '@/components/ai-sdk-harness-chat';
import ChatIdProvider from '@/components/chat-id-provider';

export const metadata = {
  title: 'AI SDK — Recipe Structured Output',
};

const STORAGE_KEY = 'harness-ai-sdk-recipe-structured-output-chat-id';

export default function AiSdkRecipeStructuredOutputPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <AiSdkHarnessChat
        apiRoute="/api/harness/ai-sdk/recipe-structured-output"
        exampleLabel="Recipe Structured Output"
      />
    </ChatIdProvider>
  );
}
