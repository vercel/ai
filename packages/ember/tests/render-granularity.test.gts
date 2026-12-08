import { concat } from '@ember/helper';
import { DefaultChatTransport, type UIMessage, type UIMessageChunk } from 'ai';
import { describe, expect, test } from 'vitest';
import { Chat } from '../src/index';
import {
  createControlledStream,
  createFetch,
  render,
  uiMessageStreamResponse,
} from './helpers';

/**
 * A long conversation, then a long streamed answer.
 *
 * Each token must update only the text of the part it belongs to:
 * no other message, and no other part of the streaming message, renders again.
 */

const MESSAGES = 200;
const TOKENS = 500;

function conversation(count: number): UIMessage[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `m${index}`,
    role: index % 2 === 0 ? 'user' : 'assistant',
    parts: [{ type: 'text', text: `message ${index}`, state: 'done' }],
  }));
}

/** Counts how often each named template expression is evaluated. */
class Probes {
  counts = new Map<string, number>();
  probe = <T,>(name: string, value: T): T => {
    this.counts.set(name, (this.counts.get(name) ?? 0) + 1);
    return value;
  };
  get(name: string) {
    return this.counts.get(name) ?? 0;
  }
  reset() {
    this.counts.clear();
  }
}

type Part = UIMessage['parts'][number];
const textOf = (part: Part) =>
  part.type === 'text' || part.type === 'reasoning' ? part.text : '';

describe('streaming render granularity', () => {
  test(`${MESSAGES} messages, then ${TOKENS} streamed tokens: only the streaming text updates`, async () => {
    const { stream, write, close } = createControlledStream<UIMessageChunk>();
    const { fetch } = createFetch(() => uiMessageStreamResponse(stream));
    const chat = new Chat({
      messages: conversation(MESSAGES),
      transport: new DefaultChatTransport<UIMessage>({ api: '/api/chat', fetch }),
    });

    const probes = new Probes();
    const p = probes.probe;

    const { screen } = render(
      <template>
        <ul data-testid="list">
          {{#each chat.messages key="id" as |message|}}
            <li data-id={{message.id}} data-role={{p "row" message.role}}>
              {{#each message.parts key="@index" as |part|}}
                <span>{{p (concat "part:" message.id ":" part.type) (textOf part)}}</span>
              {{/each}}
            </li>
          {{/each}}
        </ul>
      </template>,
    );

    await expect.poll(() => probes.get('row')).toBe(MESSAGES);

    const sending = chat.sendMessage({ text: 'stream please' });
    await expect.poll(() => chat.status).toBe('submitted');

    write({ type: 'start', messageId: 'streaming' });
    write({ type: 'reasoning-start', id: 'r' });
    write({ type: 'reasoning-delta', id: 'r', delta: 'thinking' });
    write({ type: 'reasoning-end', id: 'r' });
    write({ type: 'text-start', id: 't' });
    await expect
      .poll(() => document.querySelector('[data-id="streaming"]') !== null)
      .toBe(true);
    await new Promise(resolve => setTimeout(resolve, 50));
    probes.reset();

    const list = screen.element().querySelector('[data-testid="list"]')!;
    const records: MutationRecord[] = [];
    const observer = new MutationObserver(list => records.push(...list));
    observer.observe(list, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });

    const started = performance.now();
    for (let i = 0; i < TOKENS; i++) {
      write({ type: 'text-delta', id: 't', delta: `t${i} ` });
      // let each token render, like a real stream does
      if (i % 10 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    }
    write({ type: 'text-end', id: 't' });
    write({ type: 'finish' });
    close();
    await sending;
    await new Promise(resolve => setTimeout(resolve, 50));
    const elapsed = performance.now() - started;
    observer.disconnect();

    const streaming = list.querySelector('[data-id="streaming"]')!;
    expect(streaming.textContent).toContain(`t${TOKENS - 1}`);

    const earlierTextEvaluations = Array.from({ length: MESSAGES }, (_, i) =>
      probes.get(`part:m${i}:text`),
    ).reduce((sum, n) => sum + n, 0);
    const outside = records.filter(record => {
      const node =
        record.target instanceof Element
          ? record.target
          : record.target.parentElement;
      return !(streaming.contains(node) || record.target === list);
    });

    const report = {
      rowRenders: probes.get('row'),
      earlierTextEvaluations,
      reasoningEvaluations: probes.get('part:streaming:reasoning'),
      streamingTextEvaluations: probes.get('part:streaming:text'),
      mutationsOutsideStreamingMessage: outside.length,
      domMutations: records.length,
      ms: Math.round(elapsed),
    };
    console.log('[granularity]', JSON.stringify(report));

    expect(report.rowRenders).toBe(0);
    expect(report.earlierTextEvaluations).toBe(0);
    expect(report.reasoningEvaluations).toBe(0);
    expect(report.mutationsOutsideStreamingMessage).toBe(0);
    expect(report.streamingTextEvaluations).toBeGreaterThan(0);
    expect(report.streamingTextEvaluations).toBeLessThanOrEqual(TOKENS + 2);
  });
});
