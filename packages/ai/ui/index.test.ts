import { describe, expect, it } from 'vitest';
import * as aiUi from './index';

describe('ai/ui subpath', () => {
  it('exports client UI primitives and helpers', () => {
    expect(typeof aiUi.AbstractChat).toBe('function');
    expect(typeof aiUi.DefaultChatTransport).toBe('function');
    expect(typeof aiUi.HttpChatTransport).toBe('function');
    expect(typeof aiUi.TextStreamChatTransport).toBe('function');
    expect(typeof aiUi.WebSocketChatTransport).toBe('function');
    expect(typeof aiUi.safeValidateWebSocketChatTransportRequest).toBe(
      'function',
    );
    expect(typeof aiUi.callCompletionApi).toBe('function');
    expect(typeof aiUi.convertFileListToFileUIParts).toBe('function');
    expect(typeof aiUi.isToolUIPart).toBe('function');
    expect(typeof aiUi.isStaticToolUIPart).toBe('function');
    expect(typeof aiUi.isDynamicToolUIPart).toBe('function');
    expect(typeof aiUi.getToolName).toBe('function');
    expect(typeof aiUi.getStaticToolName).toBe('function');
    expect(typeof aiUi.getToolOrDynamicToolName).toBe('function');
    expect(typeof aiUi.isTextUIPart).toBe('function');
    expect(typeof aiUi.isFileUIPart).toBe('function');
    expect(typeof aiUi.isDataUIPart).toBe('function');
    expect(typeof aiUi.isReasoningUIPart).toBe('function');
    expect(typeof aiUi.isReasoningFileUIPart).toBe('function');
    expect(typeof aiUi.isCustomContentUIPart).toBe('function');
    expect(typeof aiUi.isToolOutputErrorUIPart).toBe('function');
    expect(typeof aiUi.lastAssistantMessageIsCompleteWithToolCalls).toBe(
      'function',
    );
    expect(
      typeof aiUi.lastAssistantMessageIsCompleteWithApprovalResponses,
    ).toBe('function');
    expect(typeof aiUi.validateUIMessages).toBe('function');
    expect(typeof aiUi.safeValidateUIMessages).toBe('function');
    expect(typeof aiUi.readUIMessageStream).toBe('function');
    expect(aiUi.uiMessageChunkSchema).toBeDefined();
    expect(aiUi.UI_MESSAGE_STREAM_HEADERS).toBeDefined();
    expect(typeof aiUi.UIMessageStreamError).toBe('function');
    expect(typeof aiUi.InvalidArgumentError).toBe('function');
    expect(typeof aiUi.isDeepEqualData).toBe('function');
    expect(typeof aiUi.parsePartialJson).toBe('function');
    expect(typeof aiUi.generateId).toBe('function');
    expect(typeof aiUi.createIdGenerator).toBe('function');
  });

  it('does not export server-only generation or gateway APIs', () => {
    const exportsRecord = aiUi as Record<string, unknown>;
    expect(exportsRecord.generateText).toBeUndefined();
    expect(exportsRecord.streamText).toBeUndefined();
    expect(exportsRecord.gateway).toBeUndefined();
    expect(exportsRecord.createGateway).toBeUndefined();
    expect(exportsRecord.convertToModelMessages).toBeUndefined();
    expect(exportsRecord.DirectChatTransport).toBeUndefined();
  });

  it('evaluates UI message guards cleanly', () => {
    const part = {
      type: 'tool-weather' as const,
      toolCallId: 'call_1',
      state: 'input-available' as const,
      input: { city: 'San Francisco' },
    };

    expect(aiUi.isToolUIPart(part)).toBe(true);
    expect(aiUi.getToolName(part)).toBe('weather');
  });
});
