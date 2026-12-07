import { type Experimental_DownloadFunction, validateUIMessages } from 'ai';
import type { ChatMessage } from './chat';
import { isAttachedImagePart, isInlineFilePart } from './images';

/**
 * Parses the messages of a chat request.
 *
 * The browser sends the whole conversation with every request, so its parts
 * are not trusted. Only what the app itself sends is accepted: text, reasoning,
 * and files that the app inlined as data URLs. An untyped file part would make
 * the AI SDK download its URL on this server, so the chat route must never see
 * one.
 *
 * @throws when the messages are not UI messages or contain a file that the app
 * could not have sent.
 */
export async function parseChatMessages(
  value: unknown,
): Promise<ChatMessage[]> {
  const messages = await validateUIMessages<ChatMessage>({ messages: value });

  const hasOtherFile = messages.some(message =>
    message.parts.some(part => {
      if (part.type === 'file') {
        // The composer attaches images; a reply contains files that the
        // browser received inline.
        return message.role === 'user'
          ? !isAttachedImagePart(part)
          : !isInlineFilePart(part);
      }

      if (part.type === 'reasoning-file') return !isInlineFilePart(part);

      return false;
    }),
  );

  if (hasOtherFile) {
    throw new Error('Only text and images that the user attached are allowed.');
  }

  return messages;
}

/**
 * Refuses to download files on the server. The prompts only contain inline
 * files, so a download request means that a file URL slipped through. The chat
 * route passes this as `experimental_download`, so that no code path loads a
 * file from the network for a client.
 */
export const refuseDownloads: Experimental_DownloadFunction =
  async requests => {
    if (requests.length > 0) {
      throw new Error('The playground does not download files.');
    }

    return [];
  };
