import { createGoogle } from '@ai-sdk/google';
import { parseJSON } from '@ai-sdk/provider-utils';
import { wrapLanguageModel, type LanguageModel } from 'ai';

export type Status =
  | 'supported'
  | 'accepted'
  | 'sdk-interference'
  | 'inconclusive'
  | 'review-required'
  | 'blocked'
  | 'manual'
  | 'unsupported';

export type Trace = {
  request: unknown;
  response: unknown;
  status?: number;
  error?: string;
};
export type Observation = { status: Status; reason?: string };
export type Catalog = Record<string, Record<string, unknown>>;

export function at(value: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) => {
    if (node == null || typeof node !== 'object') return undefined;
    return (node as Record<string, unknown>)[key];
  }, value);
}

/** Arrays and condition/description objects are single catalog cells. */
export function fields(value: unknown, prefix = ''): Record<string, unknown> {
  if (
    value == null ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    'condition' in value ||
    'description' in value
  ) {
    return { [prefix]: value };
  }
  return Object.assign(
    {},
    ...Object.entries(value).map(([key, child]) =>
      fields(child, prefix ? `${prefix}.${key}` : key),
    ),
  );
}

export function findValues(value: unknown, key: string): unknown[] {
  if (value == null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([name, child]) => [
    ...(name === key ? [child] : []),
    ...findValues(child, key),
  ]);
}

export class PrerequisiteError extends Error {}

function groundingEvidence(value: unknown): unknown {
  const chunks = findValues(value, 'groundingChunks').flat();
  const urls = findValues(value, 'retrievedUrl');
  const statuses = findValues(value, 'urlRetrievalStatus');
  return chunks.length || urls.length || statuses.length
    ? { chunks, urls, statuses }
    : undefined;
}

export class Context {
  readonly traces: Trace[] = [];
  readonly warnings: string[] = [];
  readonly requestChecks: { name: string; passed: boolean }[] = [];
  readonly behaviorChecks: { name: string; passed: boolean }[] = [];
  readonly model: LanguageModel;
  private lastCallStart = 0;
  private readonly generateRanges: { start: number; end: number }[] = [];

  constructor(
    readonly modelId: string,
    readonly expected: unknown,
    transport: typeof fetch = globalThis.fetch,
  ) {
    const provider = createGoogle({
      fetch: async (url, init) => {
        const trace: Trace = {
          request:
            typeof init?.body === 'string'
              ? await parseJSON({ text: init.body })
              : '[non-JSON request body]',
          response: null,
        };
        this.traces.push(trace);
        const response = await transport(url, init);
        trace.status = response.status;
        if (!response.ok) {
          const text = await response.clone().text();
          trace.error = text;
          trace.response = { providerError: text };
        } else if (
          response.headers.get('content-type')?.includes('text/event-stream') &&
          response.body
        ) {
          const decoder = new TextDecoder();
          let pending = '';
          let text = '';
          let reasoning = '';
          const toolCalls: unknown[] = [];
          const toolResults: unknown[] = [];
          const files: unknown[] = [];
          const receive = async (line: string) => {
            if (!line.startsWith('data:')) return;
            const data = line.slice(5).trim();
            if (!data || data === '[DONE]') return;
            const body = await parseJSON({ text: data });
            for (const part of findValues(body, 'parts').flat()) {
              const delta = at(part, 'text');
              if (typeof delta === 'string') {
                if (at(part, 'thought') === true) reasoning += delta;
                else text += delta;
              }
              const call = at(part, 'functionCall');
              if (call) toolCalls.push(call);
              const code = at(part, 'executableCode');
              if (code) toolCalls.push({ code_execution: code });
              const result = at(part, 'codeExecutionResult');
              if (result) toolResults.push({ code_execution: result });
              const file = at(part, 'inlineData');
              if (file) files.push(file);
            }
            trace.response = { text, reasoning, toolCalls, toolResults, files };
          };
          return new Response(
            response.body.pipeThrough(
              new TransformStream({
                async transform(chunk, controller) {
                  pending += decoder.decode(chunk, { stream: true });
                  const lines = pending.split('\n');
                  pending = lines.pop() ?? '';
                  for (const line of lines) await receive(line);
                  controller.enqueue(chunk);
                },
                async flush() {
                  pending += decoder.decode();
                  if (pending.trim()) await receive(pending);
                },
              }),
            ),
            {
              status: response.status,
              statusText: response.statusText,
              headers: response.headers,
            },
          );
        } else if (
          !response.headers.get('content-type')?.includes('text/event-stream')
        ) {
          // Retain only model output, not transport/usage metadata. This also
          // records automatic continuation requests below the SDK middleware.
          const body = await parseJSON({ text: await response.clone().text() });
          trace.response = {
            content: findValues(body, 'parts').flat(),
          };
        }
        return response;
      },
    });
    this.model = wrapLanguageModel({
      model: provider(modelId),
      middleware: {
        specificationVersion: 'v4',
        wrapGenerate: async ({ doGenerate }) => {
          this.lastCallStart = this.traces.length;
          const result = await doGenerate();
          this.generateRanges.push({
            start: this.lastCallStart,
            end: this.traces.length,
          });
          this.warnings.push(...result.warnings.map(w => JSON.stringify(w)));
          const last = this.traces.at(-1);
          if (last && this.traces.length === this.lastCallStart + 1)
            last.response = { content: result.content };
          return result;
        },
        wrapStream: async ({ doStream }) => {
          const result = await doStream();
          return {
            ...result,
            stream: result.stream.pipeThrough(
              new TransformStream({
                transform: (part, controller) => {
                  if (part.type === 'stream-start') {
                    this.warnings.push(
                      ...part.warnings.map(w => JSON.stringify(w)),
                    );
                  }
                  controller.enqueue(part);
                },
              }),
            ),
          };
        },
      },
    });
  }

  get body(): unknown {
    return this.traces.at(-1)?.request;
  }

  wire(path: string): unknown {
    return at(this.body, path);
  }

  request(name: string, passed: boolean): void {
    this.requestChecks.push({ name, passed });
  }

  behavior(name: string, passed: boolean): void {
    this.behaviorChecks.push({ name, passed });
  }

  /** Preserve public tool executions as well as provider output. */
  capture(result: {
    text: string;
    content: unknown;
    toolCalls: unknown;
    toolResults: unknown;
    reasoningText?: string;
    sources?: unknown;
    providerMetadata?: unknown;
    steps?: readonly {
      text: string;
      content: unknown;
      toolCalls: unknown;
      toolResults: unknown;
      reasoningText?: string;
      sources?: unknown;
      providerMetadata?: unknown;
    }[];
  }): void {
    if (result.steps?.length) {
      const ranges = this.generateRanges.slice(-result.steps.length);
      result.steps.forEach((step, index) => {
        const range = ranges[index];
        if (!range || range.end !== range.start + 1) return;
        this.traces[range.start].response = {
          text: step.text,
          reasoning: step.reasoningText,
          content: step.content,
          toolCalls: step.toolCalls,
          toolResults: step.toolResults,
          sources: step.sources,
          grounding: groundingEvidence(step.providerMetadata),
        };
      });
      return;
    }
    const last = this.traces.at(-1);
    if (last && this.traces.length === this.lastCallStart + 1) {
      last.response = {
        text: result.text,
        reasoning: result.reasoningText,
        content: result.content,
        toolCalls: result.toolCalls,
        toolResults: result.toolResults,
        sources: result.sources,
        grounding: groundingEvidence(result.providerMetadata),
      };
    }
  }
}

export function decide(c: Context, error?: unknown): Observation {
  const failedRequest = c.requestChecks.filter(check => !check.passed);
  const failedBehavior = c.behaviorChecks.filter(check => !check.passed);
  // An earlier retry rejection is evidence, but must not override a later
  // successful request with passing checks.
  const lastTrace = c.traces.at(-1);
  const httpError =
    lastTrace && (lastTrace.status ?? 0) >= 400 ? lastTrace : undefined;
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (
    error instanceof PrerequisiteError ||
    (error instanceof Error &&
      /LoadAPIKeyError|LoadSettingError/.test(error.name))
  ) {
    return { status: 'blocked', reason: message };
  }
  if (httpError) {
    const reason = `HTTP ${httpError.status}: ${httpError.error ?? message}`;
    if (
      [401, 403, 404, 408, 409, 429].includes(httpError.status!) ||
      httpError.status! >= 500 ||
      /RESOURCE_EXHAUSTED|QUOTA_EXCEEDED|exceeded.*quota|quota.*exceeded|API_KEY_INVALID|API key not valid|SERVICE_DISABLED|billing.*(?:required|disabled)|user location is not supported/i.test(
        httpError.error ?? '',
      )
    ) {
      return { status: 'blocked', reason };
    }
    // Deliberately conservative: ambiguous "unsupported" errors remain review
    // items. No model/capability verdict is inferred from generic HTTP 400s.
    return { status: 'review-required', reason };
  }
  if (
    c.warnings.length ||
    failedRequest.length ||
    (error instanceof Error &&
      /UnsupportedFunctionalityError|ToolChoiceViolationError/.test(error.name))
  ) {
    return {
      status: 'sdk-interference',
      reason: [
        ...c.warnings,
        ...failedRequest.map(check => `Request check failed: ${check.name}`),
        message,
      ]
        .filter(Boolean)
        .join('; '),
    };
  }
  if (error || failedBehavior.length) {
    return {
      status: 'inconclusive',
      reason: message || failedBehavior.map(check => check.name).join('; '),
    };
  }
  if (!c.traces.length || !c.requestChecks.length) {
    return {
      status: 'inconclusive',
      reason: 'No recorded request or explicit request checks.',
    };
  }
  if (!c.behaviorChecks.length) {
    return {
      status: 'accepted',
      reason: 'Wire encoding verified; effect is not independently observable.',
    };
  }
  return { status: 'supported' };
}
