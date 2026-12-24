import type {
  LanguageModelV4Prompt,
  SharedV4ProviderOptions,
} from '@ai-sdk/provider';
import { describe, expect, it } from 'vitest';
import {
  extractAmazonBedrockCitationDocuments,
  mapAmazonBedrockDocumentCitation,
} from './map-amazon-bedrock-citation';

const cited: SharedV4ProviderOptions = {
  bedrock: { citations: { enabled: true } },
};
const citedAmazonBedrock: SharedV4ProviderOptions = {
  amazonBedrock: { citations: { enabled: true } },
};

function textFile(
  filename: string,
  providerOptions?: SharedV4ProviderOptions,
  mediaType = 'text/plain',
) {
  return {
    type: 'file' as const,
    mediaType,
    filename,
    data: { type: 'text' as const, text: filename + ' contents' },
    ...(providerOptions != null ? { providerOptions } : {}),
  };
}

function pdfFile(filename: string, providerOptions?: SharedV4ProviderOptions) {
  return {
    type: 'file' as const,
    mediaType: 'application/pdf',
    filename,
    data: { type: 'data' as const, data: 'AAECAw==' },
    ...(providerOptions != null ? { providerOptions } : {}),
  };
}

describe('extractAmazonBedrockCitationDocuments', () => {
  it('should skip an uncited text document sent before a cited pdf', () => {
    const prompt: LanguageModelV4Prompt = [
      { role: 'user', content: [textFile('shipping.txt')] },
      {
        role: 'user',
        content: [
          pdfFile('report.pdf', cited),
          { type: 'text', text: 'Summarize the report.' },
        ],
      },
    ];

    expect(extractAmazonBedrockCitationDocuments(prompt)).toEqual([
      {
        title: 'report.pdf',
        filename: 'report.pdf',
        mediaType: 'application/pdf',
      },
    ]);
  });

  it('should skip an uncited csv document sent before a cited pdf', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [
          {
            type: 'file',
            mediaType: 'text/csv',
            filename: 'orders.csv',
            data: { type: 'data', data: 'YSxiCjEsMgo=' },
          },
          pdfFile('report.pdf', cited),
        ],
      },
    ];

    expect(
      extractAmazonBedrockCitationDocuments(prompt).map(
        document => document.filename,
      ),
    ).toEqual(['report.pdf']);
  });

  it('should skip documents with citations explicitly disabled', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [
          textFile('notes.txt', { bedrock: { citations: { enabled: false } } }),
          pdfFile('draft.pdf', {
            amazonBedrock: { citations: { enabled: false } },
          }),
          pdfFile('report.pdf', cited),
        ],
      },
    ];

    expect(
      extractAmazonBedrockCitationDocuments(prompt).map(
        document => document.filename,
      ),
    ).toEqual(['report.pdf']);
  });

  it('should count documents cited through either provider options key', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [
          textFile('policy.txt', cited),
          pdfFile('report.pdf', citedAmazonBedrock),
        ],
      },
    ];

    expect(
      extractAmazonBedrockCitationDocuments(prompt).map(
        document => document.filename,
      ),
    ).toEqual(['policy.txt', 'report.pdf']);
  });

  it('should prefer amazonBedrock options over bedrock options', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [
          pdfFile('report.pdf', {
            amazonBedrock: { citations: { enabled: false } },
            bedrock: { citations: { enabled: true } },
          }),
          pdfFile('appendix.pdf', {
            amazonBedrock: {},
            bedrock: { citations: { enabled: true } },
          }),
          pdfFile('summary.pdf', citedAmazonBedrock),
        ],
      },
    ];

    expect(
      extractAmazonBedrockCitationDocuments(prompt).map(
        document => document.filename,
      ),
    ).toEqual(['summary.pdf']);
  });

  it('should skip images and video even when citations are enabled', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'user',
        content: [
          {
            type: 'file',
            mediaType: 'image/png',
            data: { type: 'data', data: 'AAECAw==' },
            providerOptions: cited,
          },
          pdfFile('report.pdf', cited),
        ],
      },
    ];

    expect(
      extractAmazonBedrockCitationDocuments(prompt).map(
        document => document.filename,
      ),
    ).toEqual(['report.pdf']);
  });

  it('should skip uncited tool result documents and count cited ones', () => {
    const prompt: LanguageModelV4Prompt = [
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-call',
            toolCallId: 'call-1',
            toolName: 'read-file',
            input: {},
          },
        ],
      },
      {
        role: 'tool',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-1',
            toolName: 'read-file',
            output: {
              type: 'content',
              value: [
                pdfFile('draft.pdf'),
                pdfFile('invoice.pdf', cited),
                pdfFile('receipt.pdf', citedAmazonBedrock),
                pdfFile('archive.pdf', {
                  bedrock: { citations: { enabled: false } },
                }),
              ],
            },
          },
        ],
      },
      {
        role: 'assistant',
        content: [
          {
            type: 'tool-result',
            toolCallId: 'call-2',
            toolName: 'read-file',
            output: {
              type: 'content',
              value: [textFile('shipping.txt'), pdfFile('report.pdf', cited)],
            },
          },
        ],
      },
    ];

    expect(
      extractAmazonBedrockCitationDocuments(prompt).map(
        document => document.filename,
      ),
    ).toEqual(['invoice.pdf', 'receipt.pdf', 'report.pdf']);
  });

  it('should map documentIndex 0 to the cited pdf after an uncited document', () => {
    const prompt: LanguageModelV4Prompt = [
      { role: 'user', content: [textFile('shipping.txt')] },
      { role: 'user', content: [pdfFile('report.pdf', cited)] },
    ];

    const mapped = mapAmazonBedrockDocumentCitation({
      citation: {
        title: 'report',
        sourceContent: [{ text: 'Revenue increased by 25%.' }],
        location: { documentPage: { documentIndex: 0, start: 5, end: 6 } },
      },
      documents: extractAmazonBedrockCitationDocuments(prompt),
      generateId: () => 'test-id',
    });

    expect(mapped?.source).toMatchObject({
      title: 'report',
      filename: 'report.pdf',
      mediaType: 'application/pdf',
    });
  });
});
