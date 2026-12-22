import type { JSONObject } from '@ai-sdk/provider';

/**
 * Harness-namespaced options passed on harness inputs such as user messages
 * and tool specifications.
 */
export type HarnessV2Options = Record<string, JSONObject>;

/**
 * File data attached to a user message: either base64-encoded bytes or a URL
 * string (such as an HTTP(S) URL).
 */
export type HarnessV2FileData =
  | {
      /**
       * Base64-encoded file bytes.
       */
      readonly type: 'data';

      /**
       * Base64-encoded payload.
       */
      readonly data: string;
    }
  | {
      /**
       * URL referencing the file.
       */
      readonly type: 'url';

      /**
       * URL string pointing to the file.
       */
      readonly url: string;
    };

/**
 * Text content part of a user message.
 */
export type HarnessV2TextPart = {
  /**
   * Text content part discriminant.
   */
  readonly type: 'text';

  /**
   * Text content.
   */
  readonly text: string;
};

/**
 * File content part of a user message.
 */
export type HarnessV2FilePart = {
  /**
   * File content part discriminant.
   */
  readonly type: 'file';

  /**
   * File data as base64-encoded bytes or a URL string.
   */
  readonly data: HarnessV2FileData;

  /**
   * IANA media type of the file (e.g. `image/png`) or top-level IANA segment
   * (e.g. `image`).
   */
  readonly mediaType: string;

  /**
   * Optional filename of the file.
   */
  readonly filename?: string;
};

/**
 * Content part of a user message delivered to a harness.
 */
export type HarnessV2UserContentPart = HarnessV2TextPart | HarnessV2FilePart;

/**
 * Content of a user message: either plain text or an array of normalized
 * content parts.
 */
export type HarnessV2UserContent =
  | string
  | ReadonlyArray<HarnessV2UserContentPart>;

/**
 * User message delivered to a harness via a `prompt` or `steer` submission.
 */
export type HarnessV2UserMessage = {
  /**
   * Message content: plain text or an array of normalized content parts.
   */
  readonly content: HarnessV2UserContent;

  /**
   * Additional harness-specific options attached to this user message.
   */
  readonly harnessOptions?: HarnessV2Options;
};
