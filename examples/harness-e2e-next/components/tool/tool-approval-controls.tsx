'use client';

import type { ChatAddToolApproveResponseFunction } from 'ai';

export type ToolApproval = {
  id: string;
  approved?: boolean;
  reason?: string;
};

export default function ToolApprovalControls({
  state,
  approval,
  addToolApprovalResponse,
}: {
  state: string;
  approval?: ToolApproval;
  addToolApprovalResponse?: ChatAddToolApproveResponseFunction;
}) {
  if (state === 'approval-requested' && approval && addToolApprovalResponse) {
    return (
      <div className="flex gap-2 mt-1 ml-4">
        <button
          type="button"
          className="px-2 py-1 text-xs text-white bg-green-600 rounded"
          onClick={() =>
            addToolApprovalResponse({
              id: approval.id,
              approved: true,
            })
          }
        >
          Approve
        </button>
        <button
          type="button"
          className="px-2 py-1 text-xs text-white bg-red-600 rounded"
          onClick={() =>
            addToolApprovalResponse({
              id: approval.id,
              approved: false,
              reason: 'User denied tool execution.',
            })
          }
        >
          Deny
        </button>
      </div>
    );
  }

  if (state === 'approval-responded' && approval) {
    return (
      <div className="mt-1 ml-4 text-xs text-gray-500">
        {approval.approved
          ? 'Approved. Waiting for tool execution...'
          : `Denied${approval.reason ? `: ${approval.reason}` : ''}`}
      </div>
    );
  }

  return null;
}
