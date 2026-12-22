import { describe, expect, test } from 'vitest';
import { createClaudeCodeUserMessages } from './claude-code-messages';

describe('createClaudeCodeUserMessages', () => {
  function sequentialUuids(): () => string {
    let index = 0;
    return () => `u${++index}`;
  }

  test('omits optional flags by default', () => {
    expect(
      createClaudeCodeUserMessages({
        messages: [{ content: 'hello' }],
        createUuid: sequentialUuids(),
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "message": {
            "content": "hello",
            "role": "user",
          },
          "parent_tool_use_id": null,
          "type": "user",
          "uuid": "u1",
        },
      ]
    `);
  });

  test('sets priority, isSynthetic, and client_composed when enabled', () => {
    expect(
      createClaudeCodeUserMessages({
        messages: [
          {
            content: '/not-a-command',
            harnessOptions: {
              claudeCode: { isSynthetic: true, clientComposed: true },
            },
          },
        ],
        createUuid: sequentialUuids(),
        steer: true,
      }),
    ).toMatchInlineSnapshot(`
      [
        {
          "client_composed": true,
          "isSynthetic": true,
          "message": {
            "content": "/not-a-command",
            "role": "user",
          },
          "parent_tool_use_id": null,
          "priority": "next",
          "type": "user",
          "uuid": "u1",
        },
      ]
    `);
  });

  test('merges consecutive regular messages into one SDK user message', () => {
    const result = createClaudeCodeUserMessages({
      messages: [{ content: 'first' }, { content: 'second' }],
      createUuid: sequentialUuids(),
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "message": {
            "content": "first

      second",
            "role": "user",
          },
          "parent_tool_use_id": null,
          "type": "user",
          "uuid": "u1",
        },
      ]
    `);
  });

  test('splits adjacent messages whose claudeCode flags differ', () => {
    const result = createClaudeCodeUserMessages({
      messages: [
        { content: 'human message' },
        {
          content: 'Reviewer agent: looks good.',
          harnessOptions: {
            claudeCode: { isSynthetic: true, clientComposed: true },
          },
        },
        {
          content: 'second synthetic notice',
          harnessOptions: {
            claudeCode: { isSynthetic: true, clientComposed: true },
          },
        },
        {
          content: 'synthetic only',
          harnessOptions: {
            claudeCode: { isSynthetic: true },
          },
        },
        { content: 'follow-up human message' },
      ],
      createUuid: sequentialUuids(),
      steer: true,
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "message": {
            "content": "human message",
            "role": "user",
          },
          "parent_tool_use_id": null,
          "priority": "next",
          "type": "user",
          "uuid": "u1",
        },
        {
          "client_composed": true,
          "isSynthetic": true,
          "message": {
            "content": "Reviewer agent: looks good.

      second synthetic notice",
            "role": "user",
          },
          "parent_tool_use_id": null,
          "priority": "next",
          "type": "user",
          "uuid": "u2",
        },
        {
          "isSynthetic": true,
          "message": {
            "content": "synthetic only",
            "role": "user",
          },
          "parent_tool_use_id": null,
          "priority": "next",
          "type": "user",
          "uuid": "u3",
        },
        {
          "message": {
            "content": "follow-up human message",
            "role": "user",
          },
          "parent_tool_use_id": null,
          "priority": "next",
          "type": "user",
          "uuid": "u4",
        },
      ]
    `);
  });

  test('ignores false flag values and unrelated harnessOptions', () => {
    const result = createClaudeCodeUserMessages({
      messages: [
        {
          content: 'first',
          harnessOptions: {
            claudeCode: { isSynthetic: false, clientComposed: false },
            other: { isSynthetic: true },
          },
        },
        { content: 'second' },
      ],
      createUuid: sequentialUuids(),
    });

    expect(result).toMatchInlineSnapshot(`
      [
        {
          "message": {
            "content": "first

      second",
            "role": "user",
          },
          "parent_tool_use_id": null,
          "type": "user",
          "uuid": "u1",
        },
      ]
    `);
  });

  test('maps remote image URLs to Anthropic URL image blocks in prompts and steers', () => {
    const result = createClaudeCodeUserMessages({
      messages: [
        {
          content: [
            { type: 'text', text: 'Describe this image' },
            {
              type: 'file',
              mediaType: 'image/png',
              data: {
                type: 'url',
                url: 'https://example.com/photo.png',
              },
            },
            {
              type: 'file',
              mediaType: 'image/png',
              data: {
                type: 'data',
                data: 'iVBORw==',
              },
            },
          ],
        },
      ],
      createUuid: sequentialUuids(),
      steer: true,
    });

    expect(result).toEqual([
      {
        type: 'user',
        message: {
          role: 'user',
          content: [
            { type: 'text', text: 'Describe this image' },
            {
              type: 'image',
              source: {
                type: 'url',
                url: 'https://example.com/photo.png',
              },
            },
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/png',
                data: 'iVBORw==',
              },
            },
          ],
        },
        parent_tool_use_id: null,
        priority: 'next',
        uuid: 'u1',
      },
    ]);
  });
});
