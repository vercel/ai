import ChatIdProvider from '@/components/chat-id-provider';
import ACPHarnessChat from '@/components/acp-harness-chat';

export const metadata = {
  title: 'ACP: Grok Build — AI SDK Coding',
};

const STORAGE_KEY = 'harness-acp-grok-build-ai-sdk-coding-chat-id';

export default function GrokBuildACPAiSdkCodingPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <ACPHarnessChat
        apiRoute="/api/harness/acp-grok-build/ai-sdk-coding"
        exampleLabel="AI SDK Coding"
        harnessLabel="ACP: Grok Build"
      />
    </ChatIdProvider>
  );
}
