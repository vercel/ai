import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'GitHub Copilot — Recipe Structured Output',
};

const STORAGE_KEY = 'harness-github-copilot-recipe-structured-output-chat-id';

export default function GitHubCopilotRecipeStructuredOutputPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/github-copilot/recipe-structured-output"
        exampleLabel="Recipe Structured Output"
        harnessLabel="GitHub Copilot"
      />
    </ChatIdProvider>
  );
}
