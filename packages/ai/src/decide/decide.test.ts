import {
  APICallError,
  InvalidResponseDataError,
  Experimental_DecisionRefusalError as DecisionRefusalError,
  Experimental_DecisionUnsupportedQuestionTypeError as DecisionUnsupportedQuestionTypeError,
  type Experimental_DecisionModelV4Result as DecisionModelV4Result,
  type Experimental_DecisionModelV4Question as DecisionQuestion,
} from '@ai-sdk/provider';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvalidArgumentError } from '../error/invalid-argument-error';
import { UnsupportedModelVersionError } from '../error/unsupported-model-version-error';
import type { Telemetry } from '../telemetry/telemetry';
import { DecisionMockModelV4 } from '../test/decision-mock-model-v4';
import { createDownload, experimental_decide as decide } from '../index';
import { VERSION } from '../version';
import type { DecisionStatePart } from './decision-state';

const questions = {
  topic: {
    type: 'choice',
    instructions: 'Team?',
    criteria: { billing: null, support: { includes: ['help'] } },
  },
  severity: {
    type: 'score',
    instructions: ['Severity?'],
    criteria: ['Low', 'Medium', 'High'],
  },
  refund: {
    type: 'boolean',
    instructions: 'Refund?',
    criteria: { true: 'Money back', false: null },
  },
} as const;

const answers: DecisionModelV4Result['answers'] = {
  refund: { type: 'boolean', probability: 0.92 },
  severity: {
    type: 'score',
    score: 1.6,
    probabilities: { 0: 0, 1: 0.4, 2: 0.6 },
  },
  topic: {
    type: 'choice',
    choice: 'billing',
    probabilities: { billing: 0.9, support: 0.1 },
  },
};

function setup(result: DecisionModelV4Result = { answers, warnings: [] }) {
  const doDecide = vi
    .fn<DecisionMockModelV4['doDecide']>()
    .mockResolvedValue(result);
  return { doDecide, model: new DecisionMockModelV4({ doDecide }) };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it('decides answers to mixed questions in one call and preserves distributions and metadata', async () => {
  const warning = { type: 'other', message: 'Provider note' } as const;
  const timestamp = new Date('2026-09-16T12:00:00Z');
  const providerMetadata = { test: { confidence: 0.8 } };
  const logger = vi.fn();
  vi.stubGlobal('AI_SDK_LOG_WARNINGS', logger);
  const { model, doDecide } = setup({
    answers,
    warnings: [warning],
    usage: { inputTokens: 30, outputTokens: 4 },
    providerMetadata,
    response: {
      id: 'response',
      timestamp,
      modelId: 'actual-model',
      headers: { 'x-request-id': 'request' },
      body: { raw: true },
    },
  });
  const abortSignal = new AbortController().signal;
  const state = { message: 'refund', history: ['hello'] };
  const result = await decide({
    model,
    state,
    questions,
    abortSignal,
    headers: { custom: 'value' },
    providerOptions: { test: { option: true } },
  });
  expect(doDecide).toHaveBeenCalledTimes(1);
  expect(doDecide).toHaveBeenCalledWith({
    state: [{ type: 'json', value: state }],
    questions,
    abortSignal,
    headers: { custom: 'value', 'user-agent': expect.stringContaining('ai/') },
    providerOptions: { test: { option: true } },
  });
  expect(result.answers).toEqual(answers);
  expect(result.usage).toEqual({
    inputTokens: 30,
    outputTokens: 4,
    totalTokens: 34,
  });
  expect(result.providerMetadata).toEqual(providerMetadata);
  expect(result.response).toEqual({
    id: 'response',
    timestamp,
    modelId: 'actual-model',
    headers: { 'x-request-id': 'request' },
    body: { raw: true },
  });
  expect(result.warnings).toEqual([warning]);
  expect(logger).toHaveBeenCalledWith({
    warnings: [warning],
    provider: model.provider,
    model: model.modelId,
  });
});

it('reports usage, response, and providerMetadata when a decision model refuses', async () => {
  const usage = { inputTokens: 42, outputTokens: 7 };
  const response = { id: 'resp-refusal', modelId: 'actual-model' };
  const providerMetadata = { test: { refused: true } };
  let callEndEvent: unknown;

  const { model } = setup({
    answers: { ...answers, topic: { type: 'refusal' } },
    usage,
    response,
    providerMetadata,
    warnings: [],
  });

  let caughtError: unknown;
  try {
    await decide({
      model,
      state: 'state',
      questions,
      telemetry: {
        integrations: {
          experimental_onDecisionModelCallEnd: event => {
            callEndEvent = event;
          },
        },
      },
    });
  } catch (error) {
    caughtError = error;
  }

  expect(DecisionRefusalError.isInstance(caughtError)).toBe(true);
  if (DecisionRefusalError.isInstance(caughtError)) {
    expect(caughtError.usage).toEqual(usage);
    expect(caughtError.response).toEqual(response);
    expect(caughtError.providerMetadata).toEqual(providerMetadata);
  }
  expect(callEndEvent).toMatchObject({
    usage,
    response,
    providerMetadata,
  });
});

it('allows choice and score without distributions, with unknown usage left unknown', async () => {
  const result = await decide({
    ...setup({
      answers: {
        topic: { type: 'choice', choice: 'support' },
        severity: { type: 'score', score: 1.4 },
        refund: answers.refund,
      },
      warnings: [],
    }),
    state: '',
    questions,
  });
  expect(result.answers.topic.probabilities).toBeUndefined();
  expect(result.answers.severity.probabilities).toBeUndefined();
  expect(result.usage).toEqual({
    inputTokens: undefined,
    outputTokens: undefined,
    totalTokens: undefined,
  });
  expect(result.response).toEqual({
    timestamp: expect.any(Date),
    modelId: 'mock-model-id',
  });
});

it('rejects unsupported types before deciding any answer', async () => {
  const { model, doDecide } = setup();
  const limitedModel = new DecisionMockModelV4({
    ...model,
    supportedQuestionTypes: ['choice', 'score'],
  });
  await expect(
    decide({ model: limitedModel, state: 'refund', questions }),
  ).rejects.toMatchObject({
    name: 'AI_DecisionUnsupportedQuestionTypeError',
    questionId: 'refund',
    questionType: 'boolean',
    provider: model.provider,
    modelId: model.modelId,
  });
  await expect(
    decide({ model: limitedModel, state: 'refund', questions }),
  ).rejects.toBeInstanceOf(DecisionUnsupportedQuestionTypeError);
  expect(doDecide).not.toHaveBeenCalled();
});

it.each([['topic'], ['severity'], ['refund'], ['topic', 'refund']])(
  'rejects refused questions with a refusal error without retrying (%s)',
  async (...refused) => {
    const { model, doDecide } = setup({
      answers: {
        ...answers,
        ...Object.fromEntries(refused.map(id => [id, { type: 'refusal' }])),
      },
      warnings: [],
    });
    const error = await decide({ model, state: '', questions }).catch(
      (caught: unknown) => caught,
    );

    expect(DecisionRefusalError.isInstance(error)).toBe(true);
    expect(error).toMatchObject({
      questionIds: refused,
      provider: model.provider,
      modelId: model.modelId,
    });
    expect(doDecide).toHaveBeenCalledTimes(1);
  },
);

it('rejects an unsupported model version', async () => {
  const { model, doDecide } = setup();
  Object.assign(model, { specificationVersion: 'v99' });
  await expect(
    decide({ model, state: 'text', questions }),
  ).rejects.toBeInstanceOf(UnsupportedModelVersionError);
  expect(doDecide).not.toHaveBeenCalled();
});

describe('input validation', () => {
  it.each([{}, { instructions: undefined }, { instructions: null }])(
    'accepts criteria-only questions with %j and forwards them unchanged',
    async instructionFields => {
      const { model, doDecide } = setup();
      const criteriaOnly = {
        topic: {
          type: 'choice',
          criteria: questions.topic.criteria,
          ...instructionFields,
        },
        severity: {
          type: 'score',
          criteria: questions.severity.criteria,
          ...instructionFields,
        },
        refund: {
          type: 'boolean',
          criteria: questions.refund.criteria,
          ...instructionFields,
        },
      } as const;
      const result = await decide({
        model,
        state: 'text',
        questions: criteriaOnly,
      });
      expect(result.answers).toEqual(answers);
      expect(doDecide.mock.calls[0][0].questions).toBe(criteriaOnly);
    },
  );

  it.each([
    { true: ['Refund requested'] },
    { false: { intent: 'Status inquiry' } },
  ])('accepts a single Boolean criterion: %j', async criteria => {
    const { model } = setup({
      answers: { refund: answers.refund },
      warnings: [],
    });
    await expect(
      decide({
        model,
        state: 'text',
        questions: { refund: { type: 'boolean', criteria } },
      }),
    ).resolves.toBeDefined();
  });

  it.each([{}, { instructions: undefined }, { instructions: null }])(
    'rejects Boolean questions without instructions or a described criterion: %j',
    async instructionFields => {
      const { model, doDecide } = setup();
      for (const criteria of [
        undefined,
        null,
        {},
        { true: null },
        { false: null },
        { true: null, false: null },
      ]) {
        await expect(
          decide({
            model,
            state: 'text',
            questions: {
              refund: { type: 'boolean', ...instructionFields, criteria },
            },
          }),
        ).rejects.toBeInstanceOf(InvalidArgumentError);
      }
      expect(doDecide).not.toHaveBeenCalled();
    },
  );

  it('forwards null Boolean criteria with instructions', async () => {
    const { model, doDecide } = setup({
      answers: { refund: answers.refund },
      warnings: [],
    });
    const questions = {
      refund: {
        type: 'boolean',
        instructions: 'Refund?',
        criteria: null,
      },
    } as const;
    const result = await decide({ model, state: 'text', questions });
    expect(doDecide.mock.calls[0][0].questions).toBe(questions);
    expect(result.answers).toEqual({ refund: answers.refund });
  });

  const cyclic: Record<string, unknown> = {};
  cyclic.self = cyclic;
  it.each([
    { value: NaN },
    { value: Infinity },
    cyclic,
    { value: new Array(2) },
    [{ type: 'json', value: { bad: NaN } }],
    [{ type: 'json', value: cyclic }],
  ])('rejects non-serializable JSON state %s before I/O', async state => {
    const { model, doDecide } = setup();
    await expect(
      decide({ model, state: state as never, questions }),
    ).rejects.toBeInstanceOf(InvalidArgumentError);
    expect(doDecide).not.toHaveBeenCalled();
  });

  const outOfOrder: DecisionStatePart[] = [];
  outOfOrder[2] = { type: 'text', text: 'third' };
  const deleted: DecisionStatePart[] = [
    { type: 'text', text: 'first' },
    { type: 'json', value: {} },
  ];
  delete deleted[0];
  it.each([new Array(2), outOfOrder, deleted].map(state => [state]))(
    'rejects state parts with array holes %j before I/O',
    async state => {
      const { model, doDecide } = setup();
      await expect(
        decide({ model, state: state as never, questions }),
      ).rejects.toBeInstanceOf(InvalidArgumentError);
      expect(doDecide).not.toHaveBeenCalled();
    },
  );

  it('allows repeated JSON references without treating them as cycles', async () => {
    const shared = { text: 'hello' };
    await expect(
      decide({
        ...setup(),
        state: [{ type: 'json', value: [shared, shared] }],
        questions,
      }),
    ).resolves.toBeDefined();
  });

  it.each([
    {},
    [],
    { test: { type: 'boolean', instructions: null } },
    { test: { type: 'boolean', criteria: { yes: 'Yes' } } },
    {
      test: { type: 'boolean', instructions: 'test', criteria: { yes: 'yes' } },
    },
    {
      test: { type: 'choice', instructions: { n: NaN }, criteria: { a: null } },
    },
    {
      test: {
        type: 'choice',
        instructions: 'test',
        criteria: { a: [Infinity] },
      },
    },
    { test: { type: 'choice', instructions: 'test', criteria: {} } },
    { test: { type: 'score', instructions: 'test', criteria: [] } },
  ])('rejects invalid questions %s before I/O', async invalidQuestions => {
    const { model, doDecide } = setup();
    await expect(
      decide({ model, state: 'text', questions: invalidQuestions as never }),
    ).rejects.toBeInstanceOf(InvalidArgumentError);
    expect(doDecide).not.toHaveBeenCalled();
  });
});

describe('response validation', () => {
  it('accepts native rounded scores without rewriting probabilities or scores', async () => {
    const roundedAnswers = {
      ...answers,
      severity: {
        type: 'score' as const,
        score: 0.97,
        probabilities: { 0: 0.13, 1: 0.76, 2: 0.11 },
      },
    };
    const rounding = { probabilityDecimals: 2, scoreDecimals: 2 };
    const result = await decide({
      ...setup({ answers: roundedAnswers, rounding, warnings: [] }),
      state: 'text',
      questions,
    });
    expect(result.answers).toEqual(roundedAnswers);
    expect(result.rounding).toEqual(rounding);
    await expect(
      decide({
        ...setup({ answers: roundedAnswers, warnings: [] }),
        state: 'text',
        questions,
      }),
    ).rejects.toBeInstanceOf(InvalidResponseDataError);
  });

  it('accepts a rounded distribution sum but rejects errors beyond declared precision', async () => {
    const roundedAnswers = {
      ...answers,
      severity: {
        type: 'score' as const,
        score: 1,
        probabilities: { 0: 0.33, 1: 0.33, 2: 0.33 },
      },
    };
    const rounding = { probabilityDecimals: 2, scoreDecimals: 2 };
    await expect(
      decide({
        ...setup({ answers: roundedAnswers, rounding, warnings: [] }),
        state: 'text',
        questions,
      }),
    ).resolves.toBeDefined();
    await expect(
      decide({
        ...setup({
          answers: {
            ...roundedAnswers,
            severity: { ...roundedAnswers.severity, score: 1.5 },
          },
          rounding,
          warnings: [],
        }),
        state: 'text',
        questions,
      }),
    ).rejects.toBeInstanceOf(InvalidResponseDataError);
  });

  it('accepts a selected choice within the declared probability rounding', async () => {
    const choiceQuestions = {
      ...questions,
      topic: {
        ...questions.topic,
        criteria: { billing: null, support: null, other: null },
      },
    } as const;
    const roundedAnswers = {
      ...answers,
      topic: {
        type: 'choice' as const,
        choice: 'support',
        probabilities: { billing: 0.44, support: 0.43, other: 0.13 },
      },
    };

    await expect(
      decide({
        ...setup({
          answers: roundedAnswers,
          rounding: { probabilityDecimals: 2 },
          warnings: [],
        }),
        state: 'text',
        questions: choiceQuestions,
      }),
    ).resolves.toMatchObject({ answers: roundedAnswers });
  });

  it.each([-1, 16, NaN, 1.5])(
    'rejects invalid rounding precision %s',
    async probabilityDecimals => {
      await expect(
        decide({
          ...setup({
            answers,
            warnings: [],
            rounding: { probabilityDecimals },
          }),
          state: 'text',
          questions,
        }),
      ).rejects.toBeInstanceOf(InvalidResponseDataError);
    },
  );

  it.each([
    null,
    [],
    {},
    { ...answers, extra: answers.refund },
    { ...answers, topic: { type: 'score', score: 1 } },
    { ...answers, topic: { type: 'choice', choice: 'other' } },
    { ...answers, topic: { type: 'choice', choice: 'toString' } },
    {
      ...answers,
      topic: {
        type: 'choice',
        choice: 'billing',
        probabilities: { billing: 1 },
      },
    },
    {
      ...answers,
      topic: {
        type: 'choice',
        choice: 'billing',
        probabilities: { billing: 0.1, support: 0.9 },
      },
    },
    { ...answers, severity: { type: 'score', score: 3 } },
    { ...answers, severity: { type: 'score', score: NaN } },
    {
      ...answers,
      severity: {
        type: 'score',
        score: 1,
        probabilities: { 0: 0, 1: 0, 2: 1 },
      },
    },
    {
      ...answers,
      severity: {
        type: 'score',
        score: 1,
        probabilities: { 0: 0.2, 1: 0.2, 2: 0.2 },
      },
    },
    {
      ...answers,
      severity: {
        type: 'score',
        score: 1,
        probabilities: { 0: -0.1, 1: 1.1, 2: 0 },
      },
    },
    {
      ...answers,
      severity: {
        type: 'score',
        score: 1,
        probabilities: { 0: NaN, 1: 1, 2: 0 },
      },
    },
    { ...answers, refund: { type: 'boolean' } },
    { ...answers, refund: { type: 'boolean', probability: null } },
    { ...answers, refund: { type: 'boolean', probability: Infinity } },
    { ...answers, refund: { type: 'boolean', probability: 1.1 } },
  ])('rejects malformed answers %s without retrying', async invalidAnswers => {
    const { model, doDecide } = setup({
      answers: invalidAnswers as never,
      warnings: [],
    });
    await expect(
      decide({ model, state: 'text', questions }),
    ).rejects.toBeInstanceOf(InvalidResponseDataError);
    expect(doDecide).toHaveBeenCalledTimes(1);
  });

  it('accepts rounding within tolerance without modifying the distribution', async () => {
    const probabilities = { 0: 0.3333333, 1: 0.3333333, 2: 0.3333333 };
    const result = await decide({
      ...setup({
        answers: {
          ...answers,
          severity: { type: 'score', score: 1, probabilities },
        },
        warnings: [],
      }),
      state: 'text',
      questions,
    });
    expect(result.answers.severity.probabilities).toEqual(probabilities);
  });

  it('handles question and option keys that match object prototype properties', async () => {
    const specialQuestions = Object.fromEntries([
      [
        '__proto__',
        {
          type: 'choice',
          instructions: 'Which?',
          criteria: Object.fromEntries([
            ['__proto__', null],
            ['constructor', null],
          ]),
        },
      ],
    ]) as Record<string, DecisionQuestion>;
    const specialAnswers = Object.fromEntries([
      ['__proto__', { type: 'choice', choice: '__proto__' }],
    ]) as DecisionModelV4Result['answers'];
    const result = await decide({
      ...setup({ answers: specialAnswers, warnings: [] }),
      state: 'text',
      questions: specialQuestions,
    });
    expect(Object.keys(result.answers)).toEqual(['__proto__']);
  });
});

it('retries transient errors with the configured retry limit', async () => {
  const { model, doDecide } = setup();
  const experimental_onDecisionModelCallStart = vi.fn();
  const experimental_onDecisionModelCallEnd = vi.fn();
  doDecide.mockRejectedValueOnce(
    new APICallError({
      message: 'Rate limited',
      url: 'https://example.com',
      requestBodyValues: {},
      statusCode: 429,
      responseHeaders: { 'retry-after-ms': '0' },
    }),
  );
  await expect(
    decide({
      model,
      state: 'text',
      questions,
      maxRetries: 1,
      telemetry: {
        integrations: {
          experimental_onDecisionModelCallStart,
          experimental_onDecisionModelCallEnd,
        },
      },
    }),
  ).resolves.toBeDefined();
  expect(doDecide).toHaveBeenCalledTimes(2);
  expect(experimental_onDecisionModelCallStart).toHaveBeenCalledOnce();
  expect(experimental_onDecisionModelCallEnd).toHaveBeenCalledOnce();
});

it('honors maxRetries: 0', async () => {
  const { model, doDecide } = setup();
  const error = new APICallError({
    message: 'Overloaded',
    url: 'https://example.com',
    requestBodyValues: {},
    statusCode: 529,
  });
  doDecide.mockRejectedValue(error);
  await expect(
    decide({ model, state: 'text', questions, maxRetries: 0 }),
  ).rejects.toBe(error);
  expect(doDecide).toHaveBeenCalledTimes(1);
});

it('does not call the provider when already aborted', async () => {
  const { model, doDecide } = setup();
  const controller = new AbortController();
  const reason = new Error('Cancelled');
  controller.abort(reason);
  await expect(
    decide({
      model,
      state: 'text',
      questions,
      abortSignal: controller.signal,
    }),
  ).rejects.toBe(reason);
  expect(doDecide).not.toHaveBeenCalled();
});

it('does not return a result after cancellation during a call', async () => {
  const { model, doDecide } = setup();
  const controller = new AbortController();
  const reason = new Error('Cancelled');
  doDecide.mockImplementation(async () => {
    controller.abort(reason);
    return { answers, warnings: [] };
  });
  await expect(
    decide({
      model,
      state: 'text',
      questions,
      abortSignal: controller.signal,
    }),
  ).rejects.toBe(reason);
});

describe('telemetry', () => {
  it('emits operation and model-call lifecycle events', async () => {
    const onStart = vi.fn();
    const onEnd = vi.fn();
    const experimental_onDecideStart = vi.fn();
    const experimental_onDecisionModelCallStart = vi.fn();
    const experimental_onDecisionModelCallEnd = vi.fn();
    const experimental_onDecideEnd = vi.fn();
    const decideOnStart = vi.fn();
    const decideOnEnd = vi.fn();
    const integration: Telemetry = {
      onStart,
      onEnd,
      experimental_onDecideStart,
      experimental_onDecisionModelCallStart,
      experimental_onDecisionModelCallEnd,
      experimental_onDecideEnd,
    };
    const state = { message: 'refund' };

    await decide({
      ...setup({
        answers,
        warnings: [],
        usage: { inputTokens: 30, outputTokens: 4 },
      }),
      state,
      questions,
      telemetry: {
        integrations: integration,
        functionId: 'decide-test',
        recordInputs: false,
        recordOutputs: true,
      },
      runtimeContext: { requestId: 'request-1', secret: 'hidden' },
      onStart: decideOnStart,
      onEnd: decideOnEnd,
      _internal: { generateCallId: () => 'test-call-id' },
    });

    expect(onStart).not.toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();

    expect(experimental_onDecideStart).toHaveBeenCalledWith(
      expect.objectContaining({
        callId: 'test-call-id',
        operationId: 'ai.decide',
        provider: 'mock-provider',
        modelId: 'mock-model-id',
        state: {},
        questions: {},
        runtimeContext: {},
        maxRetries: 2,
        recordInputs: false,
        recordOutputs: true,
        functionId: 'decide-test',
      }),
    );
    expect(experimental_onDecisionModelCallStart).toHaveBeenCalledWith(
      expect.objectContaining({
        callId: 'test-call-id',
        operationId: 'ai.decide.doDecide',
        state: [],
        questions: {},
      }),
    );
    expect(experimental_onDecisionModelCallEnd).toHaveBeenCalledWith(
      expect.objectContaining({
        callId: 'test-call-id',
        operationId: 'ai.decide.doDecide',
        answers,
        usage: { inputTokens: 30, outputTokens: 4 },
      }),
    );
    expect(experimental_onDecideEnd).toHaveBeenCalledWith(
      expect.objectContaining({
        callId: 'test-call-id',
        operationId: 'ai.decide',
        answers,
        usage: { inputTokens: 30, outputTokens: 4, totalTokens: 34 },
        runtimeContext: {},
      }),
    );
    expect(decideOnStart).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: 'ai.decide',
        state,
        questions,
        runtimeContext: { requestId: 'request-1', secret: 'hidden' },
      }),
    );
    expect(decideOnEnd).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: 'ai.decide',
        state,
        questions,
        runtimeContext: { requestId: 'request-1', secret: 'hidden' },
      }),
    );
  });

  it('includes only selected runtime context fields', async () => {
    const experimental_onDecideStart = vi.fn();

    await decide({
      ...setup(),
      state: 'text',
      questions,
      telemetry: {
        integrations: { experimental_onDecideStart },
        includeRuntimeContext: { requestId: true },
      },
      runtimeContext: { requestId: 'request-1', secret: 'hidden' },
    });

    expect(experimental_onDecideStart).toHaveBeenCalledWith(
      expect.objectContaining({ runtimeContext: { requestId: 'request-1' } }),
    );
  });

  it('emits an error event when decision fails', async () => {
    const error = new Error('decision failed');
    const onError = vi.fn();
    const { model } = setup();
    model.doDecide = vi.fn().mockRejectedValue(error);

    await expect(
      decide({
        model,
        state: 'text',
        questions,
        maxRetries: 0,
        telemetry: { integrations: { onError } },
        _internal: { generateCallId: () => 'test-call-id' },
      }),
    ).rejects.toBe(error);

    expect(onError).toHaveBeenCalledWith({
      aiVersion: VERSION,
      callId: 'test-call-id',
      error,
    });
  });
});

it('preserves ordered state parts and normalizes file shorthands', async () => {
  const { model, doDecide } = setup();
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  await decide({
    model,
    questions,
    state: [
      { type: 'text', text: '' },
      { type: 'json', value: [1, null, { label: 'package' }] },
      {
        type: 'file',
        mediaType: 'image',
        data: bytes.buffer,
        filename: 'package.png',
      },
      {
        type: 'file',
        mediaType: 'image',
        data: new URL('data:image/png;base64,iVBORw=='),
      },
      { type: 'text', text: 'Inspect both images.' },
    ],
  });
  expect(doDecide.mock.calls[0][0].state).toEqual([
    { type: 'text', text: '' },
    { type: 'json', value: [1, null, { label: 'package' }] },
    {
      type: 'file',
      mediaType: 'image/png',
      data: { type: 'data', data: bytes },
      filename: 'package.png',
    },
    {
      type: 'file',
      mediaType: 'image/png',
      data: { type: 'data', data: 'iVBORw==' },
    },
    { type: 'text', text: 'Inspect both images.' },
  ]);
});

it('treats an empty array as an empty list of state parts', async () => {
  const { model, doDecide } = setup();
  await decide({ model, questions, state: [] });
  expect(doDecide.mock.calls[0][0].state).toEqual([]);
});

it('downloads image URLs and sends their bytes to the decision model', async () => {
  const { model, doDecide } = setup();
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
    new Response(bytes, {
      headers: { 'content-type': 'image/png' },
    }),
  );
  const globalFetch = vi.fn();
  vi.stubGlobal('fetch', globalFetch);
  await decide({
    model,
    questions,
    experimental_download: createDownload({ fetch }),
    state: [
      {
        type: 'file',
        mediaType: 'image',
        data: new URL('https://example.com/package.png'),
      },
    ],
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(globalFetch).not.toHaveBeenCalled();
  expect(doDecide.mock.calls[0][0].state).toEqual([
    {
      type: 'file',
      mediaType: 'image/png',
      data: { type: 'data', data: bytes },
    },
  ]);
});

it('stops before provider I/O when an image download fails', async () => {
  const { model, doDecide } = setup();
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response(null, { status: 404 })),
  );
  await expect(
    decide({
      model,
      questions,
      experimental_download: createDownload(),
      state: [
        {
          type: 'file',
          mediaType: 'image/png',
          data: new URL('https://example.com/missing.png'),
        },
      ],
    }),
  ).rejects.toMatchObject({ name: 'AI_DownloadError', statusCode: 404 });
  expect(doDecide).not.toHaveBeenCalled();
});

it('rejects remote file state without a download hook', async () => {
  const { model, doDecide } = setup();
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);

  await expect(
    decide({
      model,
      questions,
      state: [
        {
          type: 'file',
          mediaType: 'image/png',
          data: new URL('https://attacker.example/package.png'),
        },
      ],
    }),
  ).rejects.toMatchObject({
    name: 'AI_DownloadError',
    message: expect.stringContaining('experimental_download'),
  });
  expect(fetch).not.toHaveBeenCalled();
  expect(doDecide).not.toHaveBeenCalled();
});

it.each([
  {
    state: 'Inspect this package.',
    expected: [{ type: 'text', text: 'Inspect this package.' }],
  },
  {
    state: { product: 'glass vase' },
    expected: [{ type: 'json', value: { product: 'glass vase' } }],
  },
  { state: [], expected: [] },
  {
    state: [
      { type: 'json', value: [1, null] },
      { type: 'text', text: 'Inspect.' },
    ],
    expected: [
      { type: 'json', value: [1, null] },
      { type: 'text', text: 'Inspect.' },
    ],
  },
] as const)(
  'normalizes public state into provider parts: $state',
  async ({ state, expected }) => {
    const { model, doDecide } = setup();
    const onStart = vi.fn();
    const onModelStart = vi.fn();
    await decide({
      model,
      questions,
      state,
      onStart,
      telemetry: {
        integrations: { experimental_onDecisionModelCallStart: onModelStart },
      },
    });
    expect(doDecide.mock.calls[0][0].state).toEqual(expected);
    expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ state }));
    expect(onModelStart).toHaveBeenCalledWith(
      expect.objectContaining({ state: expected }),
    );
  },
);

it('preserves structured questions for provider calls and all lifecycle events', async () => {
  const publicQuestions = {
    topic: {
      type: 'choice',
      instructions: 'Pick a "team".\nKeep this string.',
      criteria: {
        billing: { includes: ['charges'] },
        support: ['help', { urgent: true }],
        other: null,
      },
    },
    severity: {
      type: 'score',
      instructions: { task: 'Rate severity' },
      criteria: [{ level: 'low' }, ['medium', 'high'], null],
    },
    refund: {
      type: 'boolean',
      instructions: ['Refund?', { locale: 'en' }],
      criteria: { true: { requested: true }, false: ['status only'] },
    },
    noCriteria: { type: 'boolean', instructions: 'No criteria.' },
    emptyCriteria: {
      type: 'boolean',
      instructions: 'Empty criteria.',
      criteria: {},
    },
    nullCriteria: {
      type: 'boolean',
      instructions: 'Null criteria.',
      criteria: { true: null, false: null },
    },
    falseCriteria: {
      type: 'boolean',
      instructions: 'False criteria.',
      criteria: { true: null, false: 'No refund requested' },
    },
  } as const;
  const { model, doDecide } = setup({
    answers: {
      topic: { type: 'choice', choice: 'billing' },
      severity: { type: 'score', score: 1.25 },
      refund: { type: 'boolean', probability: 0.8 },
      noCriteria: { type: 'boolean', probability: 0.5 },
      emptyCriteria: { type: 'boolean', probability: 0.5 },
      nullCriteria: { type: 'boolean', probability: 0.5 },
      falseCriteria: { type: 'boolean', probability: 0.5 },
    },
    warnings: [],
  });
  const onStart = vi.fn();
  const onEnd = vi.fn();
  const onModelStart = vi.fn();
  const onModelEnd = vi.fn();
  const originalQuestions = structuredClone(publicQuestions);
  await decide({
    model,
    state: 'package',
    questions: publicQuestions,
    onStart,
    onEnd,
    telemetry: {
      integrations: {
        experimental_onDecisionModelCallStart: onModelStart,
        experimental_onDecisionModelCallEnd: onModelEnd,
      },
    },
  });
  expect(doDecide.mock.calls[0][0].questions).toBe(publicQuestions);
  expect(onModelStart).toHaveBeenCalledWith(
    expect.objectContaining({ questions: publicQuestions }),
  );
  expect(onModelEnd).toHaveBeenCalledWith(
    expect.objectContaining({ questions: publicQuestions }),
  );
  expect(onStart).toHaveBeenCalledWith(
    expect.objectContaining({ questions: publicQuestions }),
  );
  expect(onEnd).toHaveBeenCalledWith(
    expect.objectContaining({ questions: publicQuestions }),
  );
  expect(publicQuestions).toEqual(originalQuestions);
});

const boxQuestions = {
  target: { type: 'box', instructions: 'The cat' },
} as const;
const validBox = { top: 0.25, bottom: 0.82, left: 0.44, right: 0.84 };

function boxModel(box: unknown) {
  return new DecisionMockModelV4({
    supportedQuestionTypes: ['box'],
    doDecide: async () => ({
      answers: {
        target: { type: 'box', box },
      } as DecisionModelV4Result['answers'],
      warnings: [],
    }),
  });
}

it('preserves normalized box coordinates', async () => {
  const result = await decide({
    model: boxModel(validBox),
    state: '',
    questions: boxQuestions,
  });
  expect(result.answers.target).toEqual({ type: 'box', box: validBox });
});

it.each([{}, { instructions: undefined }, { instructions: null }])(
  'forwards optional Box instructions: %j',
  async instructionFields => {
    const model = boxModel(validBox);
    const doDecide = vi.spyOn(model, 'doDecide');
    const questions = {
      target: { type: 'box', ...instructionFields },
    } as const;
    const result = await decide({ model, state: '', questions });
    expect(doDecide.mock.calls[0][0].questions).toBe(questions);
    expect(result.answers.target).toEqual({ type: 'box', box: validBox });
  },
);

it.each([
  undefined,
  null,
  [],
  {},
  { ...validBox, top: -0.1 },
  { ...validBox, bottom: 1.1 },
  { ...validBox, left: NaN },
  { ...validBox, right: Infinity },
  { ...validBox, top: '0.25' },
  { ...validBox, left: 0.9 },
  { ...validBox, bottom: 0.2 },
  { ...validBox, right: validBox.left },
  { ...validBox, bottom: validBox.top },
  { ...validBox, extra: 0 },
])('rejects malformed box coordinates: %j', async box => {
  await expect(
    decide({ model: boxModel(box), state: '', questions: boxQuestions }),
  ).rejects.toBeInstanceOf(InvalidResponseDataError);
});

it('passes a single Score level to the provider and accepts its zero score', async () => {
  const answers = {
    severity: { type: 'score', score: 0, probabilities: { '0': 1 } },
  } as const;
  const { model, doDecide } = setup({ answers, warnings: [] });
  const questions = {
    severity: { type: 'score', criteria: ['Product unusable'] },
  } as const;
  const result = await decide({
    model,
    state: 'The product is broken.',
    questions,
  });
  expect(doDecide.mock.calls[0][0].questions).toBe(questions);
  expect(result.answers).toEqual(answers);
});

it.each<DecisionModelV4Result['answers'][string]>([
  { type: 'score', score: 1, probabilities: { '0': 1 } },
  { type: 'score', score: 0, probabilities: { '0': 0.5 } },
  { type: 'score', score: 0, probabilities: { '0': 0.5, '1': 0.5 } },
])('rejects invalid single-level Score answers: %j', async answer => {
  const { model } = setup({ answers: { severity: answer }, warnings: [] });
  await expect(
    decide({
      model,
      state: 'The product is broken.',
      questions: {
        severity: { type: 'score', criteria: ['Product unusable'] },
      },
    }),
  ).rejects.toBeInstanceOf(InvalidResponseDataError);
});

it.each([undefined, 1, 512])(
  'forwards maxOutputTokens: %s',
  async maxOutputTokens => {
    const { model, doDecide } = setup();
    await decide({ model, state: 'test', questions, maxOutputTokens });
    expect(doDecide.mock.calls[0][0].maxOutputTokens).toBe(maxOutputTokens);
  },
);

it.each([0, -1, 1.5, NaN, Infinity])(
  'rejects invalid maxOutputTokens before calling the model: %s',
  async maxOutputTokens => {
    const { model, doDecide } = setup();
    await expect(
      decide({ model, state: 'test', questions, maxOutputTokens }),
    ).rejects.toBeInstanceOf(InvalidArgumentError);
    expect(doDecide).not.toHaveBeenCalled();
  },
);

it.each([
  undefined,
  'provider-default',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const)(
  'forwards reasoning and reports it in lifecycle callbacks: %s',
  async reasoning => {
    const { model, doDecide } = setup();
    const onStart = vi.fn();
    const onEnd = vi.fn();
    await decide({
      model,
      state: 'test',
      questions,
      reasoning,
      onStart,
      onEnd,
    });
    expect(doDecide.mock.calls[0][0].reasoning).toBe(reasoning);
    expect(onStart.mock.calls[0][0].reasoning).toBe(reasoning);
    expect(onEnd.mock.calls[0][0].reasoning).toBe(reasoning);
  },
);
