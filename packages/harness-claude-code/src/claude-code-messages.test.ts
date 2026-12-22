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
        messages: [{ role: 'user', content: 'hello' }],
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
            role: 'user',
            content: '/not-a-command',
            providerOptions: {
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
      messages: [
        { role: 'user', content: 'first' },
        { role: 'user', content: 'second' },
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

  test('splits adjacent messages whose claudeCode flags differ', () => {
    const result = createClaudeCodeUserMessages({
      messages: [
        { role: 'user', content: 'human message' },
        {
          role: 'user',
          content: 'Reviewer agent: looks good.',
          providerOptions: {
            claudeCode: { isSynthetic: true, clientComposed: true },
          },
        },
        {
          role: 'user',
          content: 'second synthetic notice',
          providerOptions: {
            claudeCode: { isSynthetic: true, clientComposed: true },
          },
        },
        {
          role: 'user',
          content: 'synthetic only',
          providerOptions: {
            claudeCode: { isSynthetic: true },
          },
        },
        { role: 'user', content: 'follow-up human message' },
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

  test('ignores false flag values and unrelated providerOptions', () => {
    const result = createClaudeCodeUserMessages({
      messages: [
        {
          role: 'user',
          content: 'first',
          providerOptions: {
            claudeCode: { isSynthetic: false, clientComposed: false },
            other: { isSynthetic: true },
          },
        },
        { role: 'user', content: 'second' },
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
          role: 'user',
          content: [
            { type: 'text', text: 'Describe this image' },
            {
              type: 'file',
              mediaType: 'image/png',
              data: {
                type: 'url',
                url: new URL('https://example.com/photo.png'),
              },
            },
            {
              type: 'file',
              mediaType: 'image/png',
              data: {
                type: 'url',
                url: new URL('data:image/png;base64,iVBORw=='),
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
