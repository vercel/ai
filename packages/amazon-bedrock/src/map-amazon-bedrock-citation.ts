import type {
  JSONObject,
  LanguageModelV4Citation,
  LanguageModelV4FilePart,
  LanguageModelV4Prompt,
  LanguageModelV4Source,
  SharedV4ProviderOptions,
} from '@ai-sdk/provider';
import {
  getTopLevelMediaType,
  isFullMediaType,
  resolveFullMediaType,
} from '@ai-sdk/provider-utils';
import { z } from 'zod/v4';

export type AmazonBedrockCitationDocument = {
  title: string;
  filename?: string;
  mediaType: string;
};

const amazonBedrockDocumentLocationSchema = z.object({
  documentIndex: z.number().nullish(),
  start: z.number().nullish(),
  end: z.number().nullish(),
});

const amazonBedrockCitationSchema = z.object({
  title: z.string().nullish(),
  sourceContent: z
    .array(
      z.object({
        text: z.string().nullish(),
      }),
    )
    .nullish(),
  location: z
    .object({
      documentChar: amazonBedrockDocumentLocationSchema.nullish(),
      documentPage: amazonBedrockDocumentLocationSchema.nullish(),
      documentChunk: amazonBedrockDocumentLocationSchema.nullish(),
    })
    .nullish(),
});

type FileLike = {
  mediaType: string;
  filename?: string;
  data: LanguageModelV4FilePart['data'];
  providerOptions?: SharedV4ProviderOptions;
};

/**
 * Documents in the order Bedrock assigns `documentIndex`: user file parts
 * and tool-result files that are sent as documents with citations enabled,
 * skipping images, video, and documents without citations.
 */
export function extractAmazonBedrockCitationDocuments(
  prompt: LanguageModelV4Prompt,
): Array<AmazonBedrockCitationDocument> {
  const documents: Array<AmazonBedrockCitationDocument> = [];

  for (const message of prompt) {
    if (message.role === 'user') {
      for (const part of message.content) {
        if (part.type === 'file') {
          collectDocument(documents, part);
        }
      }
      continue;
    }

    if (message.role !== 'assistant' && message.role !== 'tool') {
      continue;
    }

    for (const part of message.content) {
      if (part.type !== 'tool-result' || part.output.type !== 'content') {
        continue;
      }

      for (const contentPart of part.output.value) {
        if (contentPart.type === 'file') {
          collectDocument(documents, contentPart);
        }
      }
    }
  }

  return documents;
}

export function mapAmazonBedrockDocumentCitation({
  citation,
  documents,
  generateId,
}: {
  citation: unknown;
  documents: ReadonlyArray<AmazonBedrockCitationDocument>;
  generateId: () => string;
}):
  | {
      citation: LanguageModelV4Citation;
      source: LanguageModelV4Source;
    }
  | undefined {
  const parsed = amazonBedrockCitationSchema.safeParse(citation);
  if (!parsed.success) {
    return undefined;
  }

  const location = parsed.data.location;
  let kind: 'char' | 'page' | 'chunk' | undefined;
  let documentIndex: number | null | undefined;
  let start: number | null | undefined;
  let end: number | null | undefined;

  if (location?.documentChar != null) {
    kind = 'char';
    documentIndex = location.documentChar.documentIndex;
    start = location.documentChar.start;
    end = location.documentChar.end;
  } else if (location?.documentPage != null) {
    kind = 'page';
    documentIndex = location.documentPage.documentIndex;
    start = location.documentPage.start;
    end = location.documentPage.end;
  } else if (location?.documentChunk != null) {
    kind = 'chunk';
    documentIndex = location.documentChunk.documentIndex;
    start = location.documentChunk.start;
    end = location.documentChunk.end;
  }

  if (kind == null) {
    return undefined;
  }

  const citedTexts = (parsed.data.sourceContent ?? []).flatMap(part =>
    part.text == null || part.text.length === 0 ? [] : [part.text],
  );
  const citedText = citedTexts.length > 0 ? citedTexts.join('') : undefined;
  const index = documentIndex ?? undefined;
  const document = index != null ? documents[index] : undefined;
  const citationTitle =
    parsed.data.title != null && parsed.data.title.length > 0
      ? parsed.data.title
      : undefined;
  const title = citationTitle ?? document?.title ?? `Document ${index ?? 0}`;

  const metadata: JSONObject = {};
  if (citedText != null) {
    metadata.citedText = citedText;
  }
  if (documentIndex != null) {
    metadata.documentIndex = documentIndex;
  }
  if (kind === 'char') {
    if (start != null) {
      metadata.startCharIndex = start;
    }
    if (end != null) {
      metadata.endCharIndex = end;
    }
  } else if (kind === 'page') {
    if (start != null) {
      metadata.startPageNumber = start;
    }
    if (end != null) {
      metadata.endPageNumber = end;
    }
  } else {
    if (start != null) {
      metadata.startChunkIndex = start;
    }
    if (end != null) {
      metadata.endChunkIndex = end;
    }
  }

  const providerMetadata = {
    amazonBedrock: metadata,
    bedrock: metadata,
  };
  const citationSource: LanguageModelV4Source = {
    type: 'source',
    sourceType: 'document',
    id: String(index ?? 0),
    mediaType: document?.mediaType ?? 'text/plain',
    title,
    ...(document?.filename != null ? { filename: document.filename } : {}),
    providerMetadata,
  };

  return {
    citation: {
      source: citationSource,
      ...(citedText != null ? { citedText } : {}),
    },
    source: {
      ...citationSource,
      id: generateId(),
    },
  };
}

function collectDocument(
  documents: Array<AmazonBedrockCitationDocument>,
  part: FileLike,
) {
  if (!isBedrockDocumentPart(part) || !hasCitationsEnabled(part)) {
    return;
  }

  const mediaType = documentMediaType(part) ?? 'text/plain';
  documents.push({
    title: part.filename ?? 'Untitled Document',
    mediaType,
    ...(part.filename != null ? { filename: part.filename } : {}),
  });
}

// Bedrock leaves documents without citations out of `documentIndex`.
function hasCitationsEnabled({ providerOptions }: FileLike): boolean {
  const { citations } = (providerOptions?.amazonBedrock ??
    providerOptions?.bedrock ??
    {}) as { citations?: { enabled?: boolean } };
  return citations?.enabled === true;
}

function isBedrockDocumentPart(part: FileLike): boolean {
  if (part.data.type === 'text') {
    return true;
  }

  if (part.data.type !== 'data') {
    return false;
  }

  const mediaType = documentMediaType(part);
  if (mediaType == null) {
    return false;
  }

  const topLevel = getTopLevelMediaType(mediaType);
  return topLevel !== 'image' && topLevel !== 'video';
}

function documentMediaType(part: FileLike): string | undefined {
  if (isFullMediaType(part.mediaType)) {
    return part.mediaType;
  }

  if (part.data.type === 'text') {
    return 'text/plain';
  }

  if (part.data.type !== 'data') {
    return undefined;
  }

  try {
    return resolveFullMediaType({
      part: {
        type: 'file',
        mediaType: part.mediaType,
        data: part.data,
        ...(part.filename != null ? { filename: part.filename } : {}),
      },
    });
  } catch {
    return undefined;
  }
}
