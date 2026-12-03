import { mistral } from '@ai-sdk/mistral';
import { isStepCount, streamText, tool } from 'ai';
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

  const result = streamText({
    model: mistral('mistral-medium-latest'),
    prompt:
      'Please read the PDF document using the tool provided and summarize what it says about embedding models.',
    tools: {
      readPDFDocument,
    },
    stopWhen: isStepCount(4),
  });

  for await (const part of result.stream) {
    switch (part.type) {
      case 'text-delta':
        process.stdout.write(part.text);
        break;
      case 'tool-call':
        process.stdout.write(
          `Tool call: ${part.toolName}(${JSON.stringify(part.input)})\n`,
        );
        break;
      case 'tool-result':
        if (!part.dynamic) {
          process.stdout.write(
            `Tool result: ${part.toolName} (${part.output.description})\n`,
          );
        }
        break;
      case 'finish-step':
        process.stdout.write('\n');
        process.stdout.write(`Finish step: ${part.finishReason}\n`);
        break;
      case 'finish':
        process.stdout.write('\n');
        process.stdout.write(`Finish reason: ${part.finishReason}\n`);
        break;
      case 'error':
        process.stderr.write(`Error: ${part.error}\n`);
        break;
    }
  }
});
