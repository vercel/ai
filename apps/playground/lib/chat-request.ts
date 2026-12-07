import { type Experimental_DownloadFunction, validateUIMessages } from 'ai';
import type { ChatMessage } from './chat';
import { isAttachedImagePart, isInlineFilePart } from './images';

/**
 * The part types that the app itself creates. Text, reasoning, and data parts
 * come from model replies, `step-start` marks a step, and `source-*` and
 * `custom` parts carry no files. The other part types (tool parts and steering
 * messages) can hold a file URL that the AI SDK downloads on the server, and
 * the app creates none of them.
 */
const allowedPartTypes = new Set([
  'text',
  'reasoning',
  'file',
  'reasoning-file',
  'source-url',
  'source-document',
  'custom',
  'step-start',
]);

/**
 * Whether a part can have come from the app. The composer attaches images and
 * replies contain files, both inline as data URLs, so a conversation never
 * contains a file URL.
 */
function isAllowedPart(
  role: ChatMessage['role'],
  part: { type: string },
): boolean {
  if (part.type.startsWith('data-')) return true;
  if (!allowedPartTypes.has(part.type)) return false;

  if (part.type === 'file') {
    // The composer attaches images; a reply contains files that the browser
    // received inline.
    return role === 'user' ? isAttachedImagePart(part) : isInlineFilePart(part);
  }

  if (part.type === 'reasoning-file') return isInlineFilePart(part);

  return true;
}

/**
 * Parses the messages of a chat request.
 *
 * The browser sends the whole conversation with every request, so its parts
 * are not trusted. Only what the app itself sends is accepted: text, reasoning,
 * and files that the app inlined as data URLs. A file URL would make the AI SDK
 * download it on this server, so the chat route must never see one.
 *
 * @throws when the messages are not UI messages or contain a part that the app
 * could not have sent.
 */
export async function parseChatMessages(
  value: unknown,
): Promise<ChatMessage[]> {
  const messages = await validateUIMessages<ChatMessage>({ messages: value });

  const hasUnexpectedPart = messages.some(message =>
    message.parts.some(part => !isAllowedPart(message.role, part)),
  );

  if (hasUnexpectedPart) {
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
