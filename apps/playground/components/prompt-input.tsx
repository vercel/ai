import { type KeyboardEvent, useLayoutEffect, useRef } from 'react';

// Tall enough for a few paragraphs. Longer prompts scroll.
const MAX_HEIGHT_PX = 240;

/**
 * Text area for the prompt that grows with its content. Enter submits the
 * form, and Shift+Enter starts a new line.
 */
export function PromptInput({
  value,
  onValueChange,
  placeholder,
  onPasteFiles,
}: {
  value: string;
  onValueChange: (value: string) => void;
  placeholder: string;
  /** Receives files, such as screenshots, that the user pastes. */
  onPasteFiles?: (files: File[]) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  // Fits the height to the content, also when the form clears the value.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;

    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, MAX_HEIGHT_PX)}px`;
  }, [value]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter also confirms a word in an input method editor, such as for
    // Japanese. That must not submit the prompt.
    if (
      event.key !== 'Enter' ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }

    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  };

  return (
    <textarea
      ref={ref}
      aria-label="Prompt"
      rows={1}
      value={value}
      onChange={event => onValueChange(event.target.value)}
      onKeyDown={onKeyDown}
      onPaste={event => {
        const files = [...event.clipboardData.files];
        if (files.length === 0 || !onPasteFiles) return;

        event.preventDefault();
        onPasteFiles(files);
      }}
      placeholder={placeholder}
      className="flex-1 resize-none rounded-md border border-neutral-300 px-3 py-2 text-sm"
    />
  );
}
