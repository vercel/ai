import type { UserModelMessage } from '@ai-sdk/provider-utils';
import { describe, expectTypeOf, it } from 'vitest';
import { ToolLoopAgent } from '../compat/tool-loop-agent';
import {
  experimental_createSteering as createSteering,
  type Experimental_SteeringNotDeliveredReason as SteeringNotDeliveredReason,
  type Experimental_SteeringOutcome as SteeringOutcome,
  type StepResult,
} from '@ai-sdk/core';
import { MockLanguageModelV4 } from '@ai-sdk/core/test';
import { generateText } from '../compat/generate-text';
import { streamText } from '../compat/stream-text';

describe('steering types', () => {
  it('should accept text and user messages', () => {
    const steering = createSteering();

    expectTypeOf(steering.steer('hello')).toEqualTypeOf<
      Promise<SteeringOutcome>
    >();
    steering.steer({ role: 'user', content: 'hello' }, { id: 'steer-1' });
    steering.steer('stop', { interrupt: true });
    // @ts-expect-error interrupt is a boolean
    steering.steer('stop', { interrupt: 'yes' });
    // @ts-expect-error queued messages wait for the task and cannot interrupt
    steering.queue('later', { interrupt: true });

    // @ts-expect-error only user messages can be sent
    steering.steer({ role: 'assistant', content: 'hello' });
  });

  it('should accept text and user messages in the queue', () => {
    const steering = createSteering();

    expectTypeOf(steering.queue('hello')).toEqualTypeOf<
      Promise<SteeringOutcome>
    >();
    steering.queue({ role: 'user', content: 'hello' }, { id: 'queued-1' });

    // @ts-expect-error only user messages can be queued
    steering.queue({ role: 'assistant', content: 'hello' });
  });

  it('should narrow the outcome by type', async () => {
    const outcome = await createSteering().steer('hello');

    if (outcome.type === 'delivered') {
      expectTypeOf(outcome.stepNumber).toEqualTypeOf<number>();
    } else {
      expectTypeOf(outcome.reason).toEqualTypeOf<SteeringNotDeliveredReason>();
    }

    expectTypeOf(outcome.message).toEqualTypeOf<UserModelMessage>();
  });

  it('should expose steering messages on step results', () => {
    expectTypeOf<
      StepResult<{}>['experimental_steeringMessages']
    >().toEqualTypeOf<Array<UserModelMessage> | undefined>();
  });

  it('should pass steering messages to prepareStep', () => {
    generateText({
      model: new MockLanguageModelV4(),
      prompt: 'hello',
      prepareStep: ({ experimental_steeringMessages }) => {
        expectTypeOf(experimental_steeringMessages).toEqualTypeOf<
          Array<UserModelMessage> | undefined
        >();
      },
    });
  });

  it('should accept a steering object in generateText, streamText and agents', () => {
    const steering = createSteering();
    const model = new MockLanguageModelV4();

    generateText({ model, prompt: 'hello', experimental_steering: steering });
    streamText({ model, prompt: 'hello', experimental_steering: steering });

    const agent = new ToolLoopAgent({ model });
    agent.generate({ prompt: 'hello', experimental_steering: steering });
    agent.stream({ prompt: 'hello', experimental_steering: steering });
  });
});
