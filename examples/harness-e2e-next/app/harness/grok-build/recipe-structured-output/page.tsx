import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'Grok Build — Recipe Structured Output',
};

const STORAGE_KEY = 'harness-grok-build-recipe-structured-output-chat-id';

export default function GrokBuildRecipeStructuredOutputPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/grok-build/recipe-structured-output"
        exampleLabel="Recipe Structured Output"
        harnessLabel="Grok Build"
      />
    </ChatIdProvider>
  );
}
