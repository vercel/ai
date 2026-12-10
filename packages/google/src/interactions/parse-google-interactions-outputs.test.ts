import { describe, expect, it } from 'vitest';
import { parseGoogleInteractionsOutputs } from './parse-google-interactions-outputs';
import type { GoogleInteractionsStep } from './google-interactions-api';

describe('parseGoogleInteractionsOutputs', () => {
  const generateId = () => 'gen-id';

  describe('thought steps', () => {
    it('emits a reasoning part with providerMetadata.google.signature when the thought step carries a signature', () => {
      const steps = [
        {
          type: 'thought',
          signature: 'thought-sig-AAA',
          summary: [{ type: 'text', text: 'I am thinking.' }],
        },
      ] as Array<GoogleInteractionsStep>;
      const { content } = parseGoogleInteractionsOutputs({
        steps,
        generateId,
      });
      expect(content).toMatchInlineSnapshot(`
        [
          {
            "providerMetadata": {
              "google": {
                "signature": "thought-sig-AAA",
              },
            },
            "text": "I am thinking.",
            "type": "reasoning",
          },
        ]
      `);
    });

    it('stamps providerMetadata.google.interactionId on every output part when interactionId is provided', () => {
      const steps = [
        {
          type: 'thought',
          signature: 'thought-sig',
          summary: [{ type: 'text', text: 'planning...' }],
        },
        {
          type: 'model_output',
          content: [{ type: 'text', text: 'answer' }],
        },
        {
          type: 'function_call',
          id: 'call_x',
          name: 'getWeather',
          arguments: { loc: 'NYC' },
          signature: 'fn-sig',
        },
      ] as Array<GoogleInteractionsStep>;
      const { content, hasFunctionCall } = parseGoogleInteractionsOutputs({
        steps,
        generateId,
        interactionId: 'v1_test-interaction',
      });
      expect(hasFunctionCall).toBe(true);
      expect(content).toMatchInlineSnapshot(`
        [
          {
            "providerMetadata": {
              "google": {
                "interactionId": "v1_test-interaction",
                "signature": "thought-sig",
              },
            },
            "text": "planning...",
            "type": "reasoning",
          },
          {
            "providerMetadata": {
              "google": {
                "interactionId": "v1_test-interaction",
              },
            },
            "text": "answer",
            "type": "text",
          },
          {
            "input": "{"loc":"NYC"}",
            "providerMetadata": {
              "google": {
                "interactionId": "v1_test-interaction",
                "signature": "fn-sig",
              },
            },
            "toolCallId": "call_x",
            "toolName": "getWeather",
            "type": "tool-call",
          },
        ]
      `);
    });

    it('omits providerMetadata when no signature and no interactionId are present', () => {
      const steps = [
        {
          type: 'model_output',
          content: [{ type: 'text', text: 'hello' }],
        },
      ] as Array<GoogleInteractionsStep>;
      const { content } = parseGoogleInteractionsOutputs({
        steps,
        generateId,
      });
      expect(content).toEqual([{ type: 'text', text: 'hello' }]);
    });

    it('skips user_input steps (server echo of client input)', () => {
      const steps = [
        {
          type: 'user_input',
          content: [{ type: 'text', text: 'hi' }],
        },
        {
          type: 'model_output',
          content: [{ type: 'text', text: 'hello' }],
        },
      ] as Array<GoogleInteractionsStep>;
      const { content } = parseGoogleInteractionsOutputs({
        steps,
        generateId,
      });
      expect(content).toEqual([{ type: 'text', text: 'hello' }]);
    });
  });

  describe('function_call steps', () => {
    it('captures function_call.signature into providerMetadata.google.signature', () => {
      const steps = [
        {
          type: 'function_call',
          id: 'call_abc',
          name: 'doThing',
          arguments: {},
          signature: 'fn-sig-BBB',
        },
      ] as Array<GoogleInteractionsStep>;
      const { content } = parseGoogleInteractionsOutputs({
        steps,
        generateId,
      });
      expect(content[0]).toMatchObject({
        type: 'tool-call',
        toolCallId: 'call_abc',
        toolName: 'doThing',
        providerMetadata: {
          google: { signature: 'fn-sig-BBB' },
        },
      });
    });
  });

  describe('built-in tool steps', () => {
    it('generates an ID when a built-in tool call ID is empty', () => {
      const { content } = parseGoogleInteractionsOutputs({
        steps: [
          {
            type: 'google_search_call',
            id: '',
            arguments: { query: 'weather' },
          },
        ] as Array<GoogleInteractionsStep>,
        generateId,
      });

      expect(content[0]).toMatchObject({
        type: 'tool-call',
        toolCallId: 'gen-id',
        toolName: 'google_search',
        providerExecuted: true,
      });
    });

    it('preserves signature, interactionId, searchType, serverName, and isError on built-in tool steps', () => {
      const { content } = parseGoogleInteractionsOutputs({
        steps: [
          {
            type: 'google_search_call',
            id: 'search-1',
            search_type: 'web_search',
            signature: 'search-call-sig',
            arguments: { queries: ['zod latest'] },
          },
          {
            type: 'google_search_result',
            call_id: 'search-1',
            signature: 'search-result-sig',
            result: [{ url: 'https://zod.dev', title: 'Zod' }],
          },
          {
            type: 'mcp_server_tool_call',
            id: 'mcp-1',
            name: 'lookup_ticket',
            server_name: 'tickets',
            signature: 'mcp-call-sig',
            arguments: { id: 'T-1' },
          },
          {
            type: 'mcp_server_tool_result',
            call_id: 'mcp-1',
            name: 'lookup_ticket',
            server_name: 'tickets',
            signature: 'mcp-result-sig',
            is_error: true,
            result: { error: 'not found' },
          },
        ] as Array<GoogleInteractionsStep>,
        generateId,
        interactionId: 'interaction-1',
      });

      expect(content.filter(part => part.type !== 'source')).toEqual([
        {
          type: 'tool-call',
          toolCallId: 'search-1',
          toolName: 'google_search',
          input: '{"queries":["zod latest"]}',
          providerExecuted: true,
          providerMetadata: {
            google: {
              signature: 'search-call-sig',
              interactionId: 'interaction-1',
              searchType: 'web_search',
            },
          },
        },
        {
          type: 'tool-result',
          toolCallId: 'search-1',
          toolName: 'google_search',
          result: [{ url: 'https://zod.dev', title: 'Zod' }],
          providerMetadata: {
            google: {
              signature: 'search-result-sig',
              interactionId: 'interaction-1',
            },
          },
        },
        {
          type: 'tool-call',
          toolCallId: 'mcp-1',
          toolName: 'lookup_ticket',
          input: '{"id":"T-1"}',
          providerExecuted: true,
          providerMetadata: {
            google: {
              signature: 'mcp-call-sig',
              interactionId: 'interaction-1',
              serverName: 'tickets',
            },
          },
        },
        {
          type: 'tool-result',
          toolCallId: 'mcp-1',
          toolName: 'lookup_ticket',
          result: { error: 'not found' },
          isError: true,
          providerMetadata: {
            google: {
              signature: 'mcp-result-sig',
              interactionId: 'interaction-1',
              serverName: 'tickets',
            },
          },
        },
      ]);
    });

    it('omits empty signatures on built-in tool steps', () => {
      const { content } = parseGoogleInteractionsOutputs({
        steps: [
          {
            type: 'google_search_call',
            id: 'search-1',
            signature: '',
            arguments: { queries: ['weather'] },
          },
          {
            type: 'google_search_result',
            call_id: 'search-1',
            signature: '',
            result: [],
          },
        ] as Array<GoogleInteractionsStep>,
        generateId,
      });

      expect(content).toEqual([
        {
          type: 'tool-call',
          toolCallId: 'search-1',
          toolName: 'google_search',
          input: '{"queries":["weather"]}',
          providerExecuted: true,
        },
        {
          type: 'tool-result',
          toolCallId: 'search-1',
          toolName: 'google_search',
          result: [],
        },
      ]);
    });
  });

  describe('agentic video processing steps', () => {
    it('emits custom parts with IDs and signatures', () => {
      const { content } = parseGoogleInteractionsOutputs({
        steps: [
          {
            type: 'processing_call',
            id: 'processing-1',
            signature: 'call-signature',
          },
          {
            type: 'processing_result',
            call_id: 'processing-1',
            signature: 'result-signature',
          },
        ],
        generateId,
        interactionId: 'interaction-1',
      });

      expect(content).toEqual([
        {
          type: 'custom',
          kind: 'google.processing_call',
          providerMetadata: {
            google: {
              signature: 'call-signature',
              interactionId: 'interaction-1',
              processingId: 'processing-1',
            },
          },
        },
        {
          type: 'custom',
          kind: 'google.processing_result',
          providerMetadata: {
            google: {
              signature: 'result-signature',
              interactionId: 'interaction-1',
              processingCallId: 'processing-1',
            },
          },
        },
      ]);
    });
  });

  describe('image content in model_output steps', () => {
    it('emits a file content part with mediaType + base64 data when an image block carries inline data', () => {
      const steps = [
        {
          type: 'model_output',
          content: [
            {
              type: 'image',
              mime_type: 'image/png',
              data: 'aGVsbG8td29ybGQ=',
            },
          ],
        },
      ] as Array<GoogleInteractionsStep>;
      const { content } = parseGoogleInteractionsOutputs({
        steps,
        generateId,
        interactionId: 'v1_image-out',
      });
      expect(content).toMatchInlineSnapshot(`
        [
          {
            "data": {
              "data": "aGVsbG8td29ybGQ=",
              "type": "data",
            },
            "mediaType": "image/png",
            "providerMetadata": {
              "google": {
                "interactionId": "v1_image-out",
              },
            },
            "type": "file",
          },
        ]
      `);
    });

    it('emits a file content part with a URL data variant when an image block carries a uri', () => {
      const steps = [
        {
          type: 'model_output',
          content: [
            {
              type: 'image',
              mime_type: 'image/jpeg',
              uri: 'https://example.test/img.jpg',
            },
          ],
        },
      ] as Array<GoogleInteractionsStep>;
      const { content } = parseGoogleInteractionsOutputs({
        steps,
        generateId,
      });
      expect(content[0]).toMatchObject({
        type: 'file',
        mediaType: 'image/jpeg',
        data: { type: 'url' },
      });
      expect((content[0] as { data: { url: URL } }).data.url.toString()).toBe(
        'https://example.test/img.jpg',
      );
    });

    it('skips an image block with neither data nor uri', () => {
      const steps = [
        {
          type: 'model_output',
          content: [{ type: 'image', mime_type: 'image/png' }],
        },
      ] as Array<GoogleInteractionsStep>;
      const { content } = parseGoogleInteractionsOutputs({
        steps,
        generateId,
      });
      expect(content).toEqual([]);
    });
  });

  describe('video content in model_output steps', () => {
    it('emits a file content part with mediaType + base64 data when a video block carries inline data', () => {
      const steps = [
        {
          type: 'model_output',
          content: [
            {
              type: 'video',
              mime_type: 'video/mp4',
              data: 'AAAAIGZ0eXBpc29t',
            },
          ],
        },
      ] as Array<GoogleInteractionsStep>;
      const { content } = parseGoogleInteractionsOutputs({
        steps,
        generateId,
        interactionId: 'v1_video-out',
      });
      expect(content).toMatchInlineSnapshot(`
        [
          {
            "data": {
              "data": "AAAAIGZ0eXBpc29t",
              "type": "data",
            },
            "mediaType": "video/mp4",
            "providerMetadata": {
              "google": {
                "interactionId": "v1_video-out",
              },
            },
            "type": "file",
          },
        ]
      `);
    });

    it('defaults mediaType to video/mp4 when mime_type is absent', () => {
      const steps = [
        {
          type: 'model_output',
          content: [{ type: 'video', data: 'AAAAIGZ0eXBpc29t' }],
        },
      ] as Array<GoogleInteractionsStep>;
      const { content } = parseGoogleInteractionsOutputs({
        steps,
        generateId,
      });
      expect(content[0]).toMatchObject({
        type: 'file',
        mediaType: 'video/mp4',
        data: { type: 'data', data: 'AAAAIGZ0eXBpc29t' },
      });
    });

    it('emits a file content part with a URL data variant when a video block carries a uri', () => {
      const steps = [
        {
          type: 'model_output',
          content: [
            {
              type: 'video',
              mime_type: 'video/mp4',
              uri: 'https://example.test/clip.mp4',
            },
          ],
        },
      ] as Array<GoogleInteractionsStep>;
      const { content } = parseGoogleInteractionsOutputs({
        steps,
        generateId,
      });
      expect(content[0]).toMatchObject({
        type: 'file',
        mediaType: 'video/mp4',
        data: { type: 'url' },
      });
      expect((content[0] as { data: { url: URL } }).data.url.toString()).toBe(
        'https://example.test/clip.mp4',
      );
    });

    it('skips a video block with neither data nor uri', () => {
      const steps = [
        {
          type: 'model_output',
          content: [{ type: 'video', mime_type: 'video/mp4' }],
        },
      ] as Array<GoogleInteractionsStep>;
      const { content } = parseGoogleInteractionsOutputs({
        steps,
        generateId,
      });
      expect(content).toEqual([]);
    });
  });
});
