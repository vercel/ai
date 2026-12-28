'use client';

import ToolSpinner from './tool-spinner';

type FileToolPart = {
  type?:
    | 'tool-read'
    | 'tool-write'
    | 'tool-edit'
    | 'tool-Read'
    | 'tool-Write'
    | 'tool-Edit';
  state: string;
  input?: {
    filePath?: string;
    file_path?: string;
    path?: string;
  };
  errorText?: string;
  approval?: {
    approved?: boolean;
    reason?: string;
  };
};

const LABELS = {
  'tool-read': 'Read',
  'tool-write': 'Write',
  'tool-edit': 'Edit',
  'tool-Read': 'Read',
  'tool-Write': 'Write',
  'tool-Edit': 'Edit',
} as const;

export default function HarnessFileToolView({
  label,
  invocation,
}: {
  label?: string;
  invocation: FileToolPart;
}) {
  const filePath =
    invocation.input?.filePath ??
    invocation.input?.file_path ??
    invocation.input?.path;
  const running =
    invocation.state === 'input-streaming' ||
    invocation.state === 'input-available';

  if (!filePath && running) {
    return null;
  }

  const displayLabel =
    label ?? (invocation.type ? LABELS[invocation.type] : 'File');

  return (
    <div className="relative mb-2 text-sm text-gray-500">
      {running && <ToolSpinner />}
      <div>
        <strong>{displayLabel}</strong>(<code>{filePath}</code>)
      </div>
      {invocation.state === 'output-error' && invocation.errorText && (
        <div className="mt-1 ml-4 text-sm text-red-500">
          Error: {invocation.errorText}
        </div>
      )}
      {invocation.state === 'approval-requested' && (
        <div className="mt-1 ml-4 text-sm text-amber-600">
          Waiting for approval.
        </div>
      )}
      {invocation.state === 'approval-responded' && (
        <div className="mt-1 ml-4 text-sm">
          {invocation.approval?.approved === false
            ? 'Denied. Waiting for the turn to continue.'
            : 'Approved. Waiting for the tool to run.'}
        </div>
      )}
      {invocation.state === 'output-denied' && (
        <div className="mt-1 ml-4 text-sm text-red-500">
          Denied
          {invocation.approval?.reason
            ? `: ${invocation.approval.reason}`
            : '.'}
        </div>
      )}
    </div>
  );
}
