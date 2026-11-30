import { afterEach, describe, expect, it, vi } from 'vitest';
import { start } from 'workflow/api';
import { getWorld } from 'workflow/runtime';
import { agentLongConversationE2e } from './test/agent-e2e-workflows.js';

/** Text that the runtime's compression cannot shrink much. */
function incompressibleText(length: number): string {
  let state = 0x2545f491;
  let text = '';
  while (text.length < length) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    text += state.toString(36);
  }
  return text.slice(0, length);
}

/** Stored bytes of the input and the result of each model step of a run, in order. */
async function modelStepPayloadSizes(runId: string) {
  const world = await getWorld();
  const { data } = await world.events.list({
    runId,
    pagination: { limit: 1000 },
    resolveData: 'all',
  });
  const sizes: Array<{ input: number; result: number }> = [];
  for (const event of data) {
    const eventData = (event as { eventData?: Record<string, Uint8Array> })
      .eventData;
    if (eventData == null) continue;
    if (!String(eventData.stepName).endsWith('doStreamStep')) continue;
    if (event.eventType === 'step_started') {
      sizes.push({ input: eventData.input.byteLength, result: 0 });
    } else if (event.eventType === 'step_completed') {
      sizes[sizes.length - 1].result = eventData.result.byteLength;
    }
  }
  return sizes;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('stored size of the conversation in model steps', () => {
  it('stores the conversation once, then what each model step adds', async () => {
    const toolSteps = 5;
    const history = incompressibleText(40_000);
    const run = await start(agentLongConversationE2e, [toolSteps, history]);

    await expect(run.returnValue).resolves.toMatchObject({
      stepCount: toolSteps + 1,
      lastMessage: {
        role: 'assistant',
        content: [{ type: 'text', text: 'All done!' }],
      },
    });

    const sizes = await modelStepPayloadSizes(run.runId);
    expect(sizes).toHaveLength(toolSteps + 1);

    const [first, ...later] = sizes;
    // The first model step holds the conversation in its input, and returns
    // it once, as the version that later prompts are changes of.
    expect(first.input).toBeGreaterThan(history.length / 2);
    for (const step of later) {
      expect(step.input).toBeLessThan(first.input / 10);
      expect(step.result).toBeLessThan(first.input / 10);
    }
  });

  it('stores the conversation as before on a runtime that does not store frozen values', async () => {
    // The QuickJS workflow VM does not read stored changes, so the runtime
    // passes the frozen prompt to the step as ordinary data.
    vi.stubEnv('WORKFLOW_VM', 'quickjs');
    const toolSteps = 3;
    const history = incompressibleText(40_000);
    const run = await start(agentLongConversationE2e, [toolSteps, history]);

    await expect(run.returnValue).resolves.toMatchObject({
      stepCount: toolSteps + 1,
    });

    const sizes = await modelStepPayloadSizes(run.runId);
    expect(sizes).toHaveLength(toolSteps + 1);
    for (const step of sizes) {
      expect(step.input).toBeGreaterThan(history.length / 2);
      // No model step returns the conversation.
      expect(step.result).toBeLessThan(history.length / 10);
    }
  });
});
