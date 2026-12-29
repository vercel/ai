import type { DynamicToolUIPart } from 'ai';

export default function DynamicToolView({
  invocation,
}: {
  invocation: DynamicToolUIPart;
}) {
  switch (invocation.state) {
    case 'input-streaming':
    case 'input-available':
    case 'approval-requested':
    case 'approval-responded':
      return (
        <div className="mb-2 text-gray-500">
          <div className="bg-gray-600 rounded-xl border border-gray-900 shadow-lg">
            <pre className="overflow-x-auto p-4 text-sm text-gray-100 whitespace-pre-wrap">
              <div className="pb-2 font-semibold">
                Tool call &quot;{invocation.toolName}&quot;
                {invocation.providerExecuted ? ' (provider-executed)' : ''}
              </div>
              {JSON.stringify(invocation.input, null, 2)}
            </pre>
          </div>
          {invocation.state === 'approval-requested' && (
            <div className="mt-1 ml-4 text-sm text-amber-600">
              Waiting for approval.
            </div>
          )}
          {invocation.state === 'approval-responded' && (
            <div className="mt-1 ml-4 text-sm">
              {invocation.approval.approved === false
                ? 'Denied. Waiting for the turn to continue.'
                : 'Approved. Waiting for the tool to run.'}
            </div>
          )}
        </div>
      );
    case 'output-available': {
      const isPreliminary = invocation.preliminary ?? false;
      return (
        <div className="text-gray-500">
          <div className="mb-2 bg-gray-600 rounded-xl border border-gray-900 shadow-lg">
            <pre className="overflow-x-auto p-4 text-sm text-gray-100 whitespace-pre-wrap">
              <div className="pb-2 font-semibold">
                {isPreliminary ? 'Executing' : 'Executed'} tool &quot;
                {invocation.toolName}&quot;
                {invocation.providerExecuted ? ' (provider-executed)' : ''}
              </div>
              {JSON.stringify(invocation.input, null, 2)}
              <div className="pt-2 pb-2 font-semibold">Output:</div>
              {JSON.stringify(invocation.output, null, 2)}
            </pre>
          </div>
        </div>
      );
    }
    case 'output-denied':
      return (
        <div className="mb-2 text-sm text-red-500">
          Tool {invocation.toolName} with input{' '}
          {JSON.stringify(invocation.input)} execution denied
          {invocation.approval.reason ? `: ${invocation.approval.reason}` : '.'}
        </div>
      );
    case 'output-error':
      return (
        <div className="mb-2 text-sm text-red-500">
          Error: {invocation.errorText}
        </div>
      );
  }
}
