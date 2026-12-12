'use client';

import { useRef, useState } from 'react';

const DEFAULT_PROMPT = 'Why is the sky blue?';

/** AI SDK code that sends the prompt to the model through AI Gateway. */
function getCode(modelId: string, prompt: string): string {
  return `import { streamText } from 'ai';

const result = streamText({
  model: ${JSON.stringify(modelId)},
  prompt: ${JSON.stringify(prompt)},
});

for await (const text of result.textStream) {
  process.stdout.write(text);
}
`;
}

/**
 * Button that shows the AI SDK code for the model of a column, with its
 * last prompt, so that the user can run the comparison in their own app.
 */
export function CodeButton({
  modelId,
  prompt,
}: {
  modelId: string;
  prompt?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [isCopied, setIsCopied] = useState(false);
  const code = getCode(modelId, prompt || DEFAULT_PROMPT);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setIsCopied(false);
          dialogRef.current?.showModal();
        }}
        title="Show the AI SDK code for this model"
        className="rounded-md px-2 py-1 text-sm text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
      >
        Code
      </button>
      <dialog
        ref={dialogRef}
        aria-label={`AI SDK code for ${modelId}`}
        // Clicks on the backdrop target the dialog itself and close it.
        onClick={event => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
        className="m-auto w-[min(42rem,calc(100%-2rem))] rounded-lg p-0 shadow-xl backdrop:bg-black/40"
      >
        <div className="space-y-3 p-5 text-sm">
          <div className="flex items-start justify-between gap-4">
            <p className="text-neutral-600">
              Install <code>ai</code> and set <code>AI_GATEWAY_API_KEY</code> to
              an{' '}
              <a
                href="https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai%2Fapi-keys"
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                AI Gateway API key
              </a>
              , then run this with Node.js.
            </p>
            <form method="dialog">
              <button
                type="submit"
                aria-label="Close"
                className="rounded-md px-2 py-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
              >
                ✕
              </button>
            </form>
          </div>
          <pre className="overflow-x-auto rounded-md bg-neutral-100 p-3 text-xs">
            <code>{code}</code>
          </pre>
          <button
            type="button"
            onClick={() =>
              navigator.clipboard.writeText(code).then(() => setIsCopied(true))
            }
            className="rounded-md bg-neutral-900 px-3 py-1.5 font-medium text-white hover:bg-neutral-700"
          >
            {isCopied ? 'Copied' : 'Copy code'}
          </button>
        </div>
      </dialog>
    </>
  );
}
