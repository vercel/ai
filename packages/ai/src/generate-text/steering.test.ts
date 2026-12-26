import { describe, expect, it, vi } from 'vitest';
import { createSteering, startSteeringRun } from './steering';

describe('createSteering', () => {
  it('should deliver messages sent before the run starts in order', async () => {
    const steering = createSteering();

    const first = steering.steer('first', { id: 'steer-1' });
    const second = steering.steer(
      { role: 'user', content: [{ type: 'text', text: 'second' }] },
      { id: 'steer-2' },
    );

    const run = startSteeringRun(steering)!;

    expect(run.hasPendingMessages()).toBe(true);
    const taken = run.takeMessages();
    expect(taken).toMatchInlineSnapshot(`
      [
        {
          "content": "first",
          "role": "user",
        },
        {
          "content": [
            {
              "text": "second",
              "type": "text",
            },
          ],
          "role": "user",
        },
      ]
    `);
    expect(run.hasPendingMessages()).toBe(false);

    expect(
      run.resolveTakenMessages({ stepNumber: 0, sentMessages: taken }),
    ).toEqual([
      { id: 'steer-1', message: taken[0] },
      { id: 'steer-2', message: taken[1] },
    ]);
    expect(await Promise.all([first, second])).toMatchInlineSnapshot(`
      [
        {
          "id": "steer-1",
          "message": {
            "content": "first",
            "role": "user",
          },
          "stepNumber": 0,
          "type": "delivered",
        },
        {
          "id": "steer-2",
          "message": {
            "content": [
              {
                "text": "second",
                "type": "text",
              },
            ],
            "role": "user",
          },
          "stepNumber": 0,
          "type": "delivered",
        },
      ]
    `);
  });

  it('should not deliver messages that are not sent to the model', async () => {
    const steering = createSteering();
    const kept = steering.steer('kept', { id: 'steer-1' });
    const removed = steering.steer('removed', { id: 'steer-2' });

    const run = startSteeringRun(steering)!;
    const [keptMessage] = run.takeMessages();

    expect(
      run.resolveTakenMessages({ stepNumber: 1, sentMessages: [keptMessage] }),
    ).toEqual([{ id: 'steer-1', message: keptMessage }]);
    expect(await kept).toMatchObject({ type: 'delivered', stepNumber: 1 });
    expect(await removed).toMatchInlineSnapshot(`
      {
        "id": "steer-2",
        "message": {
          "content": "removed",
          "role": "user",
        },
        "reason": "removed-by-prepare-step",
        "type": "not-delivered",
      }
    `);
  });

  it('should deliver messages that are sent as new objects with the same content', async () => {
    const steering = createSteering();
    const outcome = steering.steer('hello');

    const run = startSteeringRun(steering)!;
    const [message] = run.takeMessages();

    run.resolveTakenMessages({
      stepNumber: 0,
      sentMessages: [
        {
          ...message,
          providerOptions: {
            anthropic: { cacheControl: { type: 'ephemeral' } },
          },
        },
      ],
    });

    expect(await outcome).toMatchObject({ type: 'delivered', stepNumber: 0 });
  });

  it('should deliver messages whose text content is sent as a text part', async () => {
    const steering = createSteering();
    const outcome = steering.steer('hello');

    const run = startSteeringRun(steering)!;
    run.takeMessages();
    run.resolveTakenMessages({
      stepNumber: 0,
      sentMessages: [
        { role: 'user', content: [{ type: 'text', text: 'hello' }] },
      ],
    });

    expect(await outcome).toMatchObject({ type: 'delivered', stepNumber: 0 });
  });

  it('should deliver messages whose parts are sent as text content', async () => {
    const steering = createSteering();
    const outcome = steering.steer({
      role: 'user',
      content: [{ type: 'text', text: 'hello' }],
    });

    const run = startSteeringRun(steering)!;
    run.takeMessages();
    run.resolveTakenMessages({
      stepNumber: 0,
      sentMessages: [{ role: 'user', content: 'hello' }],
    });

    expect(await outcome).toMatchObject({ type: 'delivered', stepNumber: 0 });
  });

  it('should deliver messages whose parts are sent with provider options', async () => {
    const steering = createSteering();
    const outcome = steering.steer('hello');

    const run = startSteeringRun(steering)!;
    run.takeMessages();
    run.resolveTakenMessages({
      stepNumber: 0,
      sentMessages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'hello',
              providerOptions: {
                anthropic: { cacheControl: { type: 'ephemeral' } },
              },
            },
          ],
        },
      ],
    });

    expect(await outcome).toMatchObject({ type: 'delivered', stepNumber: 0 });
  });

  it('should not deliver messages whose text prepareStep changed', async () => {
    const steering = createSteering();
    const outcome = steering.steer('hello');

    const run = startSteeringRun(steering)!;
    run.takeMessages();
    run.resolveTakenMessages({
      stepNumber: 0,
      sentMessages: [{ role: 'user', content: '[12:00] hello' }],
    });

    expect(await outcome).toMatchObject({
      type: 'not-delivered',
      reason: 'removed-by-prepare-step',
    });
  });

  it('should not deliver pending messages when the run ends', async () => {
    const steering = createSteering();
    const run = startSteeringRun(steering)!;

    const outcome = steering.steer('too late', { id: 'steer-1' });
    run.end('stop-condition');

    expect(await outcome).toMatchInlineSnapshot(`
      {
        "id": "steer-1",
        "message": {
          "content": "too late",
          "role": "user",
        },
        "reason": "stop-condition",
        "type": "not-delivered",
      }
    `);
  });

  it('should not deliver taken messages when the run ends before they are sent', async () => {
    const steering = createSteering();
    const outcome = steering.steer('taken');

    const run = startSteeringRun(steering)!;
    run.takeMessages();
    run.end('error');

    expect(await outcome).toMatchObject({
      type: 'not-delivered',
      reason: 'error',
    });
  });

  it('should not deliver messages sent after the run ended', async () => {
    const steering = createSteering();
    startSteeringRun(steering)!.end('finished');

    expect(await steering.steer('after the run', { id: 'steer-1' }))
      .toMatchInlineSnapshot(`
      {
        "id": "steer-1",
        "message": {
          "content": "after the run",
          "role": "user",
        },
        "reason": "finished",
        "type": "not-delivered",
      }
    `);
  });

  it.each([
    'finished',
    'stop-condition',
    'waiting-for-tool-results',
    'aborted',
    'error',
  ] as const)(
    'should report why the run ended for messages sent after a run that ended with %s',
    async reason => {
      const steering = createSteering();
      startSteeringRun(steering)!.end(reason);

      expect(await steering.steer('steered after the run')).toMatchObject({
        type: 'not-delivered',
        reason,
      });
      expect(await steering.queue('queued after the run')).toMatchObject({
        type: 'not-delivered',
        reason,
      });
    },
  );

  it('should return the first outcome for a repeated id', async () => {
    const steering = createSteering();

    const first = steering.steer('first', { id: 'steer-1' });
    const repeated = steering.steer('retry', { id: 'steer-1' });

    expect(repeated).toBe(first);

    const run = startSteeringRun(steering)!;
    const taken = run.takeMessages();
    expect(taken).toHaveLength(1);

    run.resolveTakenMessages({ stepNumber: 1, sentMessages: taken });
    expect(await repeated).toMatchObject({
      type: 'delivered',
      stepNumber: 1,
      message: { content: 'first' },
    });
  });

  it('should generate ids when no id is provided', async () => {
    const steering = createSteering();

    const outcome = steering.steer('hello');
    const run = startSteeringRun(steering)!;
    run.resolveTakenMessages({
      stepNumber: 0,
      sentMessages: run.takeMessages(),
    });

    expect((await outcome).id).toMatch(/^steer-/);
  });

  it('should hold queued messages until they are promoted', async () => {
    const steering = createSteering();
    const run = startSteeringRun(steering)!;

    void steering.queue('first', { id: 'queued-1' });
    void steering.queue('second', { id: 'queued-2' });

    expect(run.hasPendingMessages()).toBe(false);
    expect(run.takeMessages()).toEqual([]);

    expect(run.promoteQueuedMessage()).toBe(true);
    expect(run.takeMessages()).toEqual([{ role: 'user', content: 'first' }]);
  });

  it('should return false when no message is queued', () => {
    const run = startSteeringRun(createSteering())!;

    expect(run.promoteQueuedMessage()).toBe(false);
  });

  it('should not deliver queued messages when the run ends', async () => {
    const steering = createSteering();
    const run = startSteeringRun(steering)!;

    const outcome = steering.queue('too late', { id: 'queued-1' });
    run.end('stop-condition');

    expect(await outcome).toMatchObject({
      type: 'not-delivered',
      id: 'queued-1',
      reason: 'stop-condition',
    });
  });

  it('should share ids between steered and queued messages', () => {
    const steering = createSteering();

    const steered = steering.steer('first', { id: 'message-1' });

    expect(steering.queue('retry', { id: 'message-1' })).toBe(steered);
  });

  it('should throw when the steering object is used by two runs at once', () => {
    const steering = createSteering();
    startSteeringRun(steering);

    expect(() => startSteeringRun(steering)).toThrowErrorMatchingInlineSnapshot(
      `[AI_InvalidArgumentError: Invalid argument for parameter experimental_steering: The steering object was already used by a generation. Create a new one with experimental_createSteering() for each call.]`,
    );
  });

  it('should throw when the steering object is reused after its run ended', () => {
    const steering = createSteering();
    startSteeringRun(steering)!.end('finished');

    expect(() => startSteeringRun(steering)).toThrow(
      'Create a new one with experimental_createSteering() for each call.',
    );
  });

  it('should throw for steering objects that were not created with createSteering', () => {
    expect(() =>
      startSteeringRun({
        steer: async () => undefined as never,
        queue: async () => undefined as never,
        interrupt: () => false,
        remove: () => false,
      }),
    ).toThrowErrorMatchingInlineSnapshot(
      `[AI_InvalidArgumentError: Invalid argument for parameter experimental_steering: The steering object must be created with experimental_createSteering().]`,
    );
  });

  it('should return undefined without a steering object', () => {
    expect(startSteeringRun(undefined)).toBeUndefined();
  });

  describe('watchInterrupt', () => {
    it('should call the watcher when an interrupting message arrives', () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      const onInterrupt = vi.fn();

      run.watchInterrupt(onInterrupt);
      void steering.steer('stop', { interrupt: true });

      expect(onInterrupt).toHaveBeenCalledTimes(1);
      expect(run.hasPendingMessages()).toBe(true);
    });

    it('should not call the watcher for a steer without interrupt or a queued message', () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      const onInterrupt = vi.fn();

      run.watchInterrupt(onInterrupt);
      void steering.steer('later');
      void steering.queue('after the task', { id: 'queued' });

      expect(onInterrupt).not.toHaveBeenCalled();
    });

    it('should call a new watcher right away for an interrupt that arrived while nothing watched', () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      const onInterrupt = vi.fn();

      void steering.steer('stop', { interrupt: true });
      run.watchInterrupt(onInterrupt);

      expect(onInterrupt).toHaveBeenCalledTimes(1);
    });

    it('should forget a waiting interrupt once its message is taken at a step boundary', () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      const onInterrupt = vi.fn();

      void steering.steer('stop', { interrupt: true });
      run.takeMessages();
      run.watchInterrupt(onInterrupt);

      expect(onInterrupt).not.toHaveBeenCalled();
    });

    it('should not call a watcher that stopped watching', () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      const onInterrupt = vi.fn();

      const stopWatching = run.watchInterrupt(onInterrupt);
      stopWatching();
      void steering.steer('stop', { interrupt: true });

      expect(onInterrupt).not.toHaveBeenCalled();
    });

    it('should call each watcher at most once', () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      const onInterrupt = vi.fn();

      run.watchInterrupt(onInterrupt);
      void steering.steer('stop', { interrupt: true });
      void steering.steer('stop again', { interrupt: true });

      expect(onInterrupt).toHaveBeenCalledTimes(1);
    });

    it('should not interrupt for a message sent again with the same id', () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      void steering.steer('stop', { id: 'steer-1' });
      const onInterrupt = vi.fn();

      run.watchInterrupt(onInterrupt);
      void steering.steer('stop', { id: 'steer-1', interrupt: true });

      expect(onInterrupt).not.toHaveBeenCalled();
    });

    it('should not interrupt after the run ended', async () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      const onInterrupt = vi.fn();

      run.watchInterrupt(onInterrupt);
      run.end('finished');
      const outcome = await steering.steer('stop', { interrupt: true });

      expect(onInterrupt).not.toHaveBeenCalled();
      expect(outcome).toMatchObject({
        type: 'not-delivered',
        reason: 'finished',
      });
    });

    it('should interrupt for a waiting message with interrupt', () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      void steering.steer('stop', { id: 'steer-1' });
      const onInterrupt = vi.fn();

      run.watchInterrupt(onInterrupt);

      expect(steering.interrupt('steer-1')).toBe(true);
      expect(onInterrupt).toHaveBeenCalledTimes(1);
      expect(run.hasPendingMessages()).toBe(true);
    });

    it('should not interrupt for a message that is not waiting', async () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      const delivered = steering.steer('delivered', { id: 'steer-1' });
      void steering.queue('after the task', { id: 'queued' });
      const taken = run.takeMessages();
      run.resolveTakenMessages({ stepNumber: 0, sentMessages: taken });
      await delivered;
      const onInterrupt = vi.fn();

      run.watchInterrupt(onInterrupt);

      expect(steering.interrupt('steer-1')).toBe(false);
      expect(steering.interrupt('queued')).toBe(false);
      expect(steering.interrupt('unknown')).toBe(false);
      expect(onInterrupt).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('should remove a waiting steered message', async () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      const removed = steering.steer('removed', { id: 'steer-1' });
      const kept = steering.steer('kept', { id: 'steer-2' });

      expect(steering.remove('steer-1')).toBe(true);

      const taken = run.takeMessages();
      expect(taken).toEqual([{ role: 'user', content: 'kept' }]);
      run.resolveTakenMessages({ stepNumber: 0, sentMessages: taken });

      expect(await removed).toEqual({
        type: 'not-delivered',
        id: 'steer-1',
        message: { role: 'user', content: 'removed' },
        reason: 'removed',
      });
      expect(await kept).toMatchObject({ type: 'delivered', id: 'steer-2' });
    });

    it('should remove a queued message', async () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      const removed = steering.queue('removed', { id: 'queued' });

      expect(steering.remove('queued')).toBe(true);
      expect(run.promoteQueuedMessage()).toBe(false);
      expect(await removed).toMatchObject({
        type: 'not-delivered',
        reason: 'removed',
      });
    });

    it('should not remove a message that was taken or delivered', async () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      const taken = steering.steer('taken', { id: 'steer-1' });
      const messages = run.takeMessages();

      expect(steering.remove('steer-1')).toBe(false);

      run.resolveTakenMessages({ stepNumber: 0, sentMessages: messages });

      expect(steering.remove('steer-1')).toBe(false);
      expect(await taken).toMatchObject({ type: 'delivered' });
    });

    it('should not deliver a message that was removed before it was sent', async () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      const onInterrupt = vi.fn();
      run.watchInterrupt(onInterrupt);

      expect(steering.remove('steer-1')).toBe(true);

      const outcome = steering.steer('late', {
        id: 'steer-1',
        interrupt: true,
      });

      expect(run.hasPendingMessages()).toBe(false);
      expect(onInterrupt).not.toHaveBeenCalled();
      expect(await outcome).toEqual({
        type: 'not-delivered',
        id: 'steer-1',
        message: { role: 'user', content: 'late' },
        reason: 'removed',
      });
      expect(
        await steering.steer('late again', { id: 'steer-1' }),
      ).toMatchObject({ type: 'not-delivered', reason: 'removed' });
    });

    it('should not queue a message that was removed before it was queued', async () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;

      steering.remove('queued');

      expect(await steering.queue('late', { id: 'queued' })).toMatchObject({
        type: 'not-delivered',
        reason: 'removed',
      });
      expect(run.promoteQueuedMessage()).toBe(false);
    });

    it('should not remove anything after the run ended', async () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      run.end('finished');

      expect(steering.remove('steer-1')).toBe(false);
      expect(await steering.steer('late', { id: 'steer-1' })).toMatchObject({
        type: 'not-delivered',
        reason: 'finished',
      });
    });

    it('should return the first outcome when a removed message is sent again with its id', async () => {
      const steering = createSteering();
      startSteeringRun(steering);
      void steering.steer('removed', { id: 'steer-1' });
      steering.remove('steer-1');

      expect(await steering.steer('removed', { id: 'steer-1' })).toMatchObject({
        type: 'not-delivered',
        reason: 'removed',
      });
    });

    it('should drop a waiting interrupt when its message is removed', () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      const onInterrupt = vi.fn();

      void steering.steer('stop', { id: 'steer-1', interrupt: true });
      steering.remove('steer-1');
      run.watchInterrupt(onInterrupt);

      expect(onInterrupt).not.toHaveBeenCalled();
      expect(run.hasPendingMessages()).toBe(false);
    });

    it('should keep a waiting interrupt when another message is still waiting', () => {
      const steering = createSteering();
      const run = startSteeringRun(steering)!;
      const onInterrupt = vi.fn();

      void steering.steer('stop', { id: 'steer-1', interrupt: true });
      void steering.steer('kept', { id: 'steer-2' });
      steering.remove('steer-1');
      run.watchInterrupt(onInterrupt);

      expect(onInterrupt).toHaveBeenCalledTimes(1);
    });
  });
});
