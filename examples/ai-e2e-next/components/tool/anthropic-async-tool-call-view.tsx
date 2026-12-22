import type { AnthropicAsyncToolCallingMessage } from '@/agent/anthropic/async-tool-calling-agent';
import { getToolName, type StepStartUIPart } from 'ai/ui';
import {
  CheckCircle2,
  CircleAlert,
  FlaskConical,
  Hourglass,
  LoaderCircle,
  Package,
} from 'lucide-react';

type ToolCall = Extract<
  AnthropicAsyncToolCallingMessage['parts'][number],
  { type: `tool-${string}` }
>;

const tools = {
  'tool-run_tests': {
    icon: FlaskConical,
    color: 'bg-violet-100 text-violet-700',
  },
  'tool-list_packages': { icon: Package, color: 'bg-sky-100 text-sky-700' },
  'tool-wait': { icon: Hourglass, color: 'bg-amber-100 text-amber-800' },
};

export default function AnthropicAsyncToolCallView({
  part,
  step,
  steps,
}: {
  part: ToolCall;
  step: number;
  steps: StepStartUIPart[];
}) {
  const { icon: Icon, color } = tools[part.type];
  const isAsync = steps[step - 1]?.runningToolResults?.some(
    result => result.toolCallId === part.toolCallId,
  );
  const resultStep = steps.findIndex(s =>
    s.lateToolCallIds?.includes(part.toolCallId),
  );

  return (
    <div className="rounded-lg border bg-white p-3 text-sm shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-md p-1.5 ${color}`}>
          <Icon size={16} aria-hidden />
        </span>
        <code className="font-semibold">{getToolName(part)}</code>
        {part.type === 'tool-run_tests' && part.input?.package && (
          <code className="rounded bg-violet-50 px-1.5 text-violet-800">
            {part.input.package}
          </code>
        )}
        <div role="status" className="ml-auto text-xs font-medium">
          {part.state === 'output-error' ? (
            <span className="flex items-center gap-1 text-red-700">
              <CircleAlert size={14} aria-hidden /> Error
            </span>
          ) : part.state === 'output-available' ? (
            <span className="flex items-center gap-1 text-emerald-700">
              <CheckCircle2 size={14} aria-hidden /> Completed
            </span>
          ) : (
            <span className="flex items-center gap-1 text-blue-700">
              <LoaderCircle
                size={14}
                className="motion-safe:animate-spin"
                aria-hidden
              />
              {part.type === 'tool-wait' ? 'Waiting' : 'Running'}
            </span>
          )}
        </div>
      </div>

      {part.state === 'output-available' && (
        <p className="mt-2">
          {part.type === 'tool-list_packages'
            ? part.output.join(', ')
            : part.output}
        </p>
      )}
      {part.state === 'output-error' && (
        <p className="mt-2 text-red-700">{part.errorText}</p>
      )}

      <details className="mt-2 text-xs text-gray-600">
        <summary className="cursor-pointer hover:text-gray-900">
          <code>…{part.toolCallId.slice(-8)}</code>
          {' · '}Step {step}
          {isAsync && ' · Async'}
          {resultStep >= 0 && ` · Result in step ${resultStep + 1}`}
        </summary>
        <div className="mt-2 grid gap-1 rounded bg-gray-50 p-2">
          <span>Call ID</span>
          <code className="break-all">{part.toolCallId}</code>
          <span>Input</span>
          <code className="break-all">{JSON.stringify(part.input)}</code>
        </div>
      </details>
    </div>
  );
}
