import ChatIdProvider from '@/components/chat-id-provider';
import PiHarnessChat from '@/components/pi-harness-chat';

export const metadata = {
  title: 'Pi — Recipe Structured Output',
};

const STORAGE_KEY = 'harness-pi-recipe-structured-output-chat-id';

export default function PiRecipeStructuredOutputPage() {
  return (
    <ChatIdProvider storageKey={STORAGE_KEY}>
      <PiHarnessChat
        apiRoute="/api/harness/pi/recipe-structured-output"
        exampleLabel="Recipe Structured Output"
      />
    </ChatIdProvider>
  );
}
