import {
  convertArrayToReadableStream,
  convertReadableStreamToArray,
} from '@ai-sdk/provider-utils/test';
import { describe, expect, it } from 'vitest';
import type { TextStreamPart } from '../generate-text/stream-text-result';
import { toTextStream } from './to-text-stream';

describe('toTextStream', () => {
  it('keeps only text deltas', async () => {
    const stream = toTextStream({
      stream: convertArrayToReadableStream([
        { type: 'start' },
        { type: 'text-start', id: 't1' },
        { type: 'text-delta', id: 't1', text: 'Hello' },
        { type: 'text-delta', id: 't1', text: ', world!' },
        { type: 'text-end', id: 't1' },
      ] satisfies TextStreamPart<{}>[]),
    });

    await expect(convertReadableStreamToArray(stream)).resolves.toStrictEqual([
      'Hello',
      ', world!',
    ]);
  });

  it('skips replayed surviving text deltas after reset-step', async () => {
    const stream = toTextStream({
      stream: convertArrayToReadableStream([
        { type: 'start' },
        { type: 'start-step', request: {}, warnings: [] },
        { type: 'text-start', id: 'kept' },
        { type: 'text-delta', id: 'kept', text: 'Kept' },
        { type: 'text-end', id: 'kept' },
        { type: 'text-start', id: 'cut' },
        { type: 'text-delta', id: 'cut', text: 'Cut off' },
        { type: 'reset-step' },
        { type: 'text-start', id: 'kept' },
        { type: 'text-delta', id: 'kept', text: 'Kept' },
        { type: 'text-end', id: 'kept' },
        { type: 'text-start', id: 'retry' },
        { type: 'text-delta', id: 'retry', text: ' Retried' },
        { type: 'text-end', id: 'retry' },
      ] satisfies TextStreamPart<{}>[]),
    });

    await expect(convertReadableStreamToArray(stream)).resolves.toStrictEqual([
      'Kept',
      'Cut off',
      ' Retried',
    ]);
  });

  it('preserves fresh retry text when the retry reuses the same text part ID', async () => {
    const stream = toTextStream({
      stream: convertArrayToReadableStream([
        { type: 'start' },
        { type: 'start-step', request: {}, warnings: [] },
        { type: 'text-start', id: '0' },
        { type: 'text-delta', id: '0', text: 'Failed attempt' },
        { type: 'reset-step' },
        { type: 'text-start', id: '0' },
        { type: 'text-delta', id: '0', text: 'OK' },
        { type: 'text-end', id: '0' },
      ] satisfies TextStreamPart<{}>[]),
    });

    await expect(convertReadableStreamToArray(stream)).resolves.toStrictEqual([
      'Failed attempt',
      'OK',
    ]);
  });

  it('flushes buffered prefix when a reused-ID retry diverges after matching initial characters', async () => {
    const stream = toTextStream({
      stream: convertArrayToReadableStream([
        { type: 'start' },
        { type: 'start-step', request: {}, warnings: [] },
        { type: 'text-start', id: '0' },
        { type: 'text-delta', id: '0', text: 'Failed' },
        { type: 'reset-step' },
        { type: 'text-start', id: '0' },
        { type: 'text-delta', id: '0', text: 'F' },
        { type: 'text-delta', id: '0', text: 'ine' },
        { type: 'text-end', id: '0' },
      ] satisfies TextStreamPart<{}>[]),
    });

    await expect(convertReadableStreamToArray(stream)).resolves.toStrictEqual([
      'Failed',
      'F',
      'ine',
    ]);
  });

  it('preserves same-length fresh retry text with different content when ID is reused', async () => {
    const stream = toTextStream({
      stream: convertArrayToReadableStream([
        { type: 'start' },
        { type: 'start-step', request: {}, warnings: [] },
        { type: 'text-start', id: '0' },
        { type: 'text-delta', id: '0', text: 'Fail' },
        { type: 'reset-step' },
        { type: 'text-start', id: '0' },
        { type: 'text-delta', id: '0', text: 'Pass' },
        { type: 'text-end', id: '0' },
      ] satisfies TextStreamPart<{}>[]),
    });

    await expect(convertReadableStreamToArray(stream)).resolves.toStrictEqual([
      'Fail',
      'Pass',
    ]);
  });

  it('flushes buffered prefix on text-end when a reused-ID retry is a strict prefix of the failed text', async () => {
    const stream = toTextStream({
      stream: convertArrayToReadableStream([
        { type: 'start' },
        { type: 'start-step', request: {}, warnings: [] },
        { type: 'text-start', id: '0' },
        { type: 'text-delta', id: '0', text: 'Failed' },
        { type: 'reset-step' },
        { type: 'text-start', id: '0' },
        { type: 'text-delta', id: '0', text: 'Fail' },
        { type: 'text-end', id: '0' },
      ] satisfies TextStreamPart<{}>[]),
    });

    await expect(convertReadableStreamToArray(stream)).resolves.toStrictEqual([
      'Failed',
      'Fail',
    ]);
  });
});
