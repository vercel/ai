import type { FileUIPart } from 'ai';

/** Images that the user attached to the next prompt. */
export function AttachmentPreviews({
  attachments,
  onRemove,
}: {
  attachments: FileUIPart[];
  onRemove: (attachment: FileUIPart) => void;
}) {
  if (attachments.length === 0) return null;

  return (
    <ul aria-label="Attached images" className="flex flex-wrap gap-2">
      {attachments.map(attachment => (
        <li key={attachment.url} className="relative">
          {/* A data URL, which next/image cannot optimize. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={attachment.url}
            alt={attachment.filename ?? 'Attached image'}
            className="size-16 rounded-md border border-neutral-200 object-cover"
          />
          <button
            type="button"
            onClick={() => onRemove(attachment)}
            aria-label={`Remove ${attachment.filename ?? 'image'}`}
            className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-neutral-900 text-[10px] text-white"
          >
            ✕
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Images of a prompt in the conversation. */
export function MessageImages({ images }: { images: FileUIPart[] }) {
  if (images.length === 0) return null;

  return (
    <div className="mb-2 flex flex-wrap gap-2">
      {images.map((image, index) => (
        // Browsers do not open data URLs in a tab, so this is not a link.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={index}
          src={image.url}
          alt={image.filename ?? 'Image'}
          title={image.filename}
          className="max-h-40 max-w-full rounded-md border border-neutral-200"
        />
      ))}
    </div>
  );
}
