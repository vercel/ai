import { describe, expect, test } from 'vitest';
import { CodexStreamParts } from './codex-stream-parts';

describe('CodexStreamParts', () => {
  test('streams agent messages as text', () => {
    const parts = new CodexStreamParts();

    expect([
      ...parts.textDelta({ itemId: 'msg-1', delta: 'Hello' }),
      ...parts.textDelta({ itemId: 'msg-1', delta: ' world' }),
      ...parts.itemCompleted({
        type: 'agentMessage',
        id: 'msg-1',
        text: 'Hello world',
      }),
    ]).toMatchInlineSnapshot(`
      [
        {
          "id": "msg-1",
          "type": "text-start",
        },
        {
          "delta": "Hello",
          "id": "msg-1",
          "type": "text-delta",
        },
        {
          "delta": " world",
          "id": "msg-1",
          "type": "text-delta",
        },
        {
          "id": "msg-1",
          "type": "text-end",
        },
      ]
    `);
  });

  test('emits the content of items that did not stream on completion', () => {
    const parts = new CodexStreamParts();

    expect([
      ...parts.itemCompleted({
        type: 'agentMessage',
        id: 'msg-1',
        text: 'Done.',
      }),
      ...parts.itemCompleted({
        type: 'reasoning',
        id: 'rs-1',
        summary: ['First.', 'Second.'],
      }),
    ]).toMatchInlineSnapshot(`
      [
        {
          "id": "msg-1",
          "type": "text-start",
        },
        {
          "delta": "Done.",
          "id": "msg-1",
          "type": "text-delta",
        },
        {
          "id": "msg-1",
          "type": "text-end",
        },
        {
          "id": "rs-1",
          "type": "reasoning-start",
        },
        {
          "delta": "First.

      Second.",
          "id": "rs-1",
          "type": "reasoning-delta",
        },
        {
          "id": "rs-1",
          "type": "reasoning-end",
        },
      ]
    `);
  });

  test('separates reasoning summary parts with blank lines', () => {
    const parts = new CodexStreamParts();

    expect([
      ...parts.reasoningDelta({
        itemId: 'rs-1',
        delta: 'Plan',
        summaryIndex: 0,
      }),
      ...parts.reasoningDelta({
        itemId: 'rs-1',
        delta: ' it.',
        summaryIndex: 0,
      }),
      ...parts.reasoningDelta({
        itemId: 'rs-1',
        delta: 'Do it.',
        summaryIndex: 1,
      }),
      ...parts.itemCompleted({
        type: 'reasoning',
        id: 'rs-1',
        summary: ['Plan it.', 'Do it.'],
      }),
    ]).toMatchInlineSnapshot(`
      [
        {
          "id": "rs-1",
          "type": "reasoning-start",
        },
        {
          "delta": "Plan",
          "id": "rs-1",
          "type": "reasoning-delta",
        },
        {
          "delta": " it.",
          "id": "rs-1",
          "type": "reasoning-delta",
        },
        {
          "delta": "

      Do it.",
          "id": "rs-1",
          "type": "reasoning-delta",
        },
        {
          "id": "rs-1",
          "type": "reasoning-end",
        },
      ]
    `);
  });

  test('emits nothing for empty items and closes open blocks', () => {
    const parts = new CodexStreamParts();

    expect([
      ...parts.textDelta({ itemId: 'msg-1', delta: '' }),
      ...parts.itemCompleted({ type: 'reasoning', id: 'rs-1', summary: [] }),
      ...parts.textDelta({ itemId: 'msg-2', delta: 'Partial' }),
      ...parts.close(),
      ...parts.close(),
    ]).toMatchInlineSnapshot(`
      [
        {
          "id": "msg-2",
          "type": "text-start",
        },
        {
          "delta": "Partial",
          "id": "msg-2",
          "type": "text-delta",
        },
        {
          "id": "msg-2",
          "type": "text-end",
        },
      ]
    `);
  });
});
