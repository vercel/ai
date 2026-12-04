import { mistral } from '@ai-sdk/mistral';
import { generateText, isStepCount, tool } from 'ai';
import fs from 'node:fs/promises';
import { z } from 'zod';
import { run } from '../../lib/run';

run(async () => {
  const readPDFDocument = tool({
    description: 'Read and return a PDF document',
    inputSchema: z.object({}),
    execute: async () => {
      const pdfData = await fs.readFile(
        new URL('../../../data/ai.pdf', import.meta.url),
      );

      return {
        description: 'Successfully loaded PDF document',
        pdfData: pdfData.toString('base64'),
      };
    },
    toModelOutput({ output }) {
      return {
        type: 'content',
        value: [
          {
            type: 'text',
            text: output.description,
          },
          {
            type: 'file',
            mediaType: 'application/pdf',
            filename: 'ai.pdf',
            data: { type: 'data', data: output.pdfData },
          },
        ],
      };
    },
  });

  const result = await generateText({
    model: mistral('mistral-medium-latest'),
    prompt:
      'Please read the PDF document using the tool provided and summarize what it says about embedding models.',
    tools: {
      readPDFDocument,
    },
    stopWhen: isStepCount(4),
  });

  console.log(result.text);
});
