'use client';

import type { ChatAddToolApproveResponseFunction } from 'ai';
import ToolApprovalControls, {
  type ToolApproval,
} from './tool-approval-controls';
import ToolSpinner from './tool-spinner';

type FileToolPart = {
  type:
    | 'tool-read'
    | 'tool-write'
    | 'tool-edit'
    | 'tool-Read'
    | 'tool-Write'
    | 'tool-Edit';
  state: string;
  input?: {
    file_path?: string;
    path?: string;
  };
  approval?: ToolApproval;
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
  invocation,
  addToolApprovalResponse,
}: {
  invocation: FileToolPart;
  addToolApprovalResponse?: ChatAddToolApproveResponseFunction;
}) {
  const filePath = invocation.input?.file_path ?? invocation.input?.path;
  if (!filePath) {
    return null;
  }

  const label = LABELS[invocation.type];
  const running =
    invocation.state === 'input-streaming' ||
    invocation.state === 'input-available';

  return (
    <div className="relative mb-2 text-sm text-gray-500">
      {running && <ToolSpinner />}
      <div>
        <strong>{label}</strong>(<code>{filePath}</code>)
      </div>
      <ToolApprovalControls
        state={invocation.state}
        approval={invocation.approval}
        addToolApprovalResponse={addToolApprovalResponse}
      />
    </div>
  );
}
