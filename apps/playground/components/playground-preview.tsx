import { getDefaultModelIds } from '@/lib/models';

const replies = [
  {
    text: 'Use a Set to keep one copy of each value, then spread it back into an array.',
    code: `const values = [1, 2, 2, 3];
const unique = [...new Set(values)];
// [1, 2, 3]`,
  },
  {
    text: 'Array.from converts a Set of unique values back into an array in the original order.',
    code: `function unique(items) {
  return Array.from(new Set(items));
}

unique([1, 2, 2, 3]); // [1, 2, 3]`,
  },
];

// The signed-out page only renders a static illustration. Removing the
// sign-in card or the blur must never expose a working playground.
export function PlaygroundPreview() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      <div className="flex h-full flex-col bg-white text-sm opacity-70 blur-[2px]">
        <div className="border-b border-neutral-200 px-4 py-3 text-base font-semibold">
          AI SDK Playground
        </div>
        <div className="flex justify-between border-b border-neutral-200 bg-neutral-50 px-4 py-2 text-neutral-600">
          AI Gateway credits
          <span className="underline">Add model</span>
        </div>
        <div className="flex min-h-0 flex-1 divide-x divide-neutral-200 overflow-hidden">
          {getDefaultModelIds([]).map((model, index) => (
            <div key={model} className="w-full shrink-0 sm:w-1/2">
              <div className="flex items-center gap-4 border-b border-neutral-200 p-3">
                <span className="flex-1 truncate rounded-md border border-neutral-300 px-3 py-1.5">
                  {model}
                </span>
                <span className="text-neutral-500">Code</span>
                <span className="text-neutral-500">✕</span>
              </div>
              <div className="bg-neutral-100 px-4 py-3">
                <div className="mb-1 text-xs font-medium text-neutral-500">
                  You
                </div>
                How can I remove duplicates from a JavaScript array?
              </div>
              <div className="space-y-3 px-4 py-3">
                <div className="text-xs font-medium text-neutral-500">
                  {model}
                </div>
                <p>{replies[index].text}</p>
                <pre className="rounded-md bg-neutral-100 p-3 text-xs">
                  {replies[index].code}
                </pre>
                <div className="flex gap-3 text-xs text-neutral-500">
                  <span>Copy</span>
                  <span>Regenerate</span>
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="flex gap-2 border-t border-neutral-200 p-3">
          <span className="rounded-md border border-neutral-300 px-3 py-2">
            Image
          </span>
          <span className="flex-1 truncate rounded-md border border-neutral-300 px-3 py-2 text-neutral-500">
            Send a prompt to both models…
          </span>
          <span className="rounded-md bg-neutral-900 px-4 py-2 text-white">
            Send
          </span>
        </div>
      </div>
    </div>
  );
}
