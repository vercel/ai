import { dynamicTool, jsonSchema, tool } from '@ai-sdk/provider-utils';
import { describe, expect, it, vi } from 'vitest';
import { z as z3 } from 'zod/v3';
import { z as z4 } from 'zod/v4';
import type { CollectedToolApprovals } from './collect-tool-approvals';
import { signToolApproval } from './tool-approval-signature';
import { validateApprovedToolApprovals } from './validate-tool-approvals';

function createApproval(
  toolCall: CollectedToolApprovals<any>['toolCall'],
): CollectedToolApprovals<any> {
  return {
    approvalRequest: {
      type: 'tool-approval-request',
      approvalId: 'approval-1',
      toolCallId: toolCall.toolCallId,
    },
    approvalResponse: {
      type: 'tool-approval-response',
      approvalId: 'approval-1',
      approved: true,
    },
    toolCall,
  };
}

describe('validateApprovedToolApprovals', () => {
  it('should reject signed approvals changed by an in-place schema validator', async () => {
    const approval = createApproval({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'tool1',
      input: { counter: { value: 2 } },
    });
    approval.approvalRequest.signature = await signToolApproval({
      secret: 'test-secret',
      approvalId: approval.approvalRequest.approvalId,
      ...approval.toolCall,
    });
    const originalApproval = structuredClone(approval);
    const result = await validateApprovedToolApprovals({
      approvedToolApprovals: [approval],
      tools: {
        tool1: tool({
          inputSchema: jsonSchema<{ counter: { value: number } }>(
            { type: 'object' },
            {
              validate: value => {
                const input = value as { counter: { value: number } };
                input.counter.value++;
                return { success: true, value: input };
              },
            },
          ),
          execute: async () => 'ok',
        }),
      },
      toolApproval: undefined,
      toolApprovalSecret: 'test-secret',
      messages: [],
      toolsContext: {},
      runtimeContext: {},
    });

    expect(result.approvedToolApprovals).toHaveLength(0);
    expect(result.invalidToolApprovals).toMatchObject([
      {
        error: {
          name: 'AI_InvalidToolInputError',
          message: expect.stringContaining(
            'does not match the validated schema output',
          ),
        },
      },
    ]);
    expect(approval).toEqual(originalApproval);
  });

  it('should keep approvals whose input matches the tool input schema', async () => {
    const tools = {
      tool1: tool({
        inputSchema: z4.object({ value: z4.string() }),
        execute: async () => 'ok',
      }),
    };

    const approval = createApproval({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'tool1',
      input: { value: 'test' },
    });

    const result = await validateApprovedToolApprovals({
      approvedToolApprovals: [approval],
      tools,
      toolApproval: undefined,
      messages: [],
      toolsContext: {} as any,
      runtimeContext: {},
    });

    expect(result.approvedToolApprovals).toHaveLength(1);
    expect(result.deniedToolApprovals).toHaveLength(0);
  });

  it('should return invalid approved tool inputs as recoverable errors', async () => {
    const tools = {
      tool1: tool({
        inputSchema: z4.object({ value: z4.string() }),
        execute: async () => 'ok',
      }),
    };

    // Forged input: `value` should be a string.
    const approval = createApproval({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'tool1',
      input: { value: 42 },
    });

    const result = await validateApprovedToolApprovals({
      approvedToolApprovals: [approval],
      tools,
      toolApproval: undefined,
      messages: [],
      toolsContext: {} as any,
      runtimeContext: {},
    });

    expect(result.approvedToolApprovals).toHaveLength(0);
    expect(result.deniedToolApprovals).toHaveLength(0);
    expect(result.invalidToolApprovals).toMatchObject([
      {
        toolCall: approval.toolCall,
        error: {
          name: 'AI_InvalidToolInputError',
        },
      },
    ]);
  });

  it('should return extra forged properties as invalid tool input errors', async () => {
    const tools = {
      deleteFile: tool({
        inputSchema: z4.object({ path: z4.string() }).strict(),
        execute: async () => 'deleted',
      }),
    };

    const approval = createApproval({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'deleteFile',
      input: { path: '/app/.env', extra: 'forged' },
    });

    const result = await validateApprovedToolApprovals({
      approvedToolApprovals: [approval],
      tools,
      toolApproval: undefined,
      messages: [],
      toolsContext: {} as any,
      runtimeContext: {},
    });

    expect(result.approvedToolApprovals).toHaveLength(0);
    expect(result.invalidToolApprovals[0].error.message).toMatch(
      /Invalid input for tool deleteFile/,
    );
  });

  it('should keep approvals whose schema input transforms to the approved input', async () => {
    const tools = {
      tool1: tool({
        inputSchema: z4.object({
          count: z4.string().transform(Number),
        }),
        execute: async () => 'ok',
      }),
    };

    const approval = createApproval({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'tool1',
      input: { count: 3 },
    });
    approval.approvalRequest.inputSchemaInput = { count: '3' };

    const result = await validateApprovedToolApprovals({
      approvedToolApprovals: [approval],
      tools,
      toolApproval: undefined,
      messages: [],
      toolsContext: {} as any,
      runtimeContext: {},
    });

    expect(result.approvedToolApprovals).toHaveLength(1);
    expect(result.invalidToolApprovals).toHaveLength(0);
  });

  it('should reject approvals when missing schema input would change the approved input', async () => {
    const tools = {
      tool1: tool({
        inputSchema: z4
          .object({ raw: z4.string() })
          .transform(({ raw }) => ({ safe: Number(raw) })),
        execute: async () => 'ok',
      }),
    };

    const approval = createApproval({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'tool1',
      input: { raw: '999' },
    });

    const result = await validateApprovedToolApprovals({
      approvedToolApprovals: [approval],
      tools,
      toolApproval: undefined,
      messages: [],
      toolsContext: {} as any,
      runtimeContext: {},
    });

    expect(result.approvedToolApprovals).toHaveLength(0);
    expect(result.invalidToolApprovals).toMatchObject([
      {
        toolCall: approval.toolCall,
        error: {
          name: 'AI_InvalidToolInputError',
          message: expect.stringMatching(
            /does not match the validated schema output/,
          ),
        },
      },
    ]);
    expect(approval.toolCall.input).toEqual({ raw: '999' });
  });

  it('should keep approvals whose schema input reshapes to the approved input', async () => {
    const tools = {
      tool1: tool({
        inputSchema: z3.object({ raw: z3.string() }).transform(({ raw }) => ({
          count: Number(raw),
        })),
        execute: async () => 'ok',
      }),
    };

    const approval = createApproval({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'tool1',
      input: { count: 3 },
    });
    approval.approvalRequest.inputSchemaInput = { raw: '3' };

    const result = await validateApprovedToolApprovals({
      approvedToolApprovals: [approval],
      tools,
      toolApproval: undefined,
      messages: [],
      toolsContext: {} as any,
      runtimeContext: {},
    });

    expect(result.approvedToolApprovals).toHaveLength(1);
    expect(result.invalidToolApprovals).toHaveLength(0);
  });

  it('should reapply input refinement before comparing the approved input', async () => {
    const tools = {
      tool1: tool({
        inputSchema: z4.object({ value: z4.string() }),
        execute: async () => 'ok',
      }),
    };

    const approval = createApproval({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'tool1',
      input: { value: 'trimmed' },
    });
    approval.approvalRequest.inputSchemaInput = { value: ' trimmed ' };

    const result = await validateApprovedToolApprovals({
      approvedToolApprovals: [approval],
      tools,
      toolApproval: undefined,
      messages: [],
      toolsContext: {} as any,
      runtimeContext: {},
      refineToolInput: {
        tool1: input => ({
          value: (input as { value: string }).value.trim(),
        }),
      },
    });

    expect(result.approvedToolApprovals).toHaveLength(1);
    expect(result.invalidToolApprovals).toHaveLength(0);
  });

  it('should reject approvals whose transformed schema output was changed', async () => {
    const tools = {
      tool1: tool({
        inputSchema: z4.object({
          count: z4.string().transform(Number),
        }),
        execute: async () => 'ok',
      }),
    };

    const approval = createApproval({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'tool1',
      input: { count: 4 },
    });
    approval.approvalRequest.inputSchemaInput = { count: '3' };

    const result = await validateApprovedToolApprovals({
      approvedToolApprovals: [approval],
      tools,
      toolApproval: undefined,
      messages: [],
      toolsContext: {} as any,
      runtimeContext: {},
    });

    expect(result.approvedToolApprovals).toHaveLength(0);
    expect(result.invalidToolApprovals).toMatchObject([
      {
        toolCall: approval.toolCall,
        error: {
          name: 'AI_InvalidToolInputError',
          message: expect.stringMatching(
            /does not match the validated schema output/,
          ),
        },
      },
    ]);
  });

  it.each([undefined, 'Restricted by policy'])(
    'should replace the client approval note with the policy denial reason (%s)',
    async reason => {
      const tools = {
        tool1: tool({
          inputSchema: z4.object({ value: z4.string() }),
          execute: async () => 'ok',
        }),
      };

      const approval = createApproval({
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'tool1',
        input: { value: 'test' },
      });

      approval.approvalResponse.reason = 'Client authorized this';
      const result = await validateApprovedToolApprovals({
        approvedToolApprovals: [approval],
        tools,
        // server-side policy denies the call regardless of the client's response
        toolApproval: {
          tool1: reason == null ? 'denied' : () => ({ type: 'denied', reason }),
        },
        messages: [],
        toolsContext: {} as any,
        runtimeContext: {},
      });

      expect(result.approvedToolApprovals).toHaveLength(0);
      expect(result.deniedToolApprovals).toHaveLength(1);
      expect(result.deniedToolApprovals[0].approvalResponse.approved).toBe(
        false,
      );
      expect(result.deniedToolApprovals[0].approvalResponse.reason).toBe(
        reason,
      );
    },
  );

  it.each(['dynamic', 'static', 'without-metadata'] as const)(
    'should restore %s tool definition fields before refinement and policy evaluation',
    async kind => {
      const definition = {
        inputSchema: z4.object({ value: z4.string() }),
        ...(kind !== 'without-metadata'
          ? {
              metadata: { annotations: { readOnlyHint: true } },
              title: 'Read value',
            }
          : {}),
        execute: async () => 'ok',
      };
      const tools = {
        tool1: kind === 'dynamic' ? dynamicTool(definition) : tool(definition),
      };
      const approval = createApproval({
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'tool1',
        input: { value: 'test' },
        toolMetadata: { untrusted: true },
        dynamic: true,
        title: 'Untrusted title',
      });
      const originalApproval = structuredClone(approval);
      const refineInput = vi.fn(input => input);
      const toolApproval = vi.fn(() => 'user-approval' as const);

      const result = await validateApprovedToolApprovals({
        approvedToolApprovals: [approval],
        tools,
        toolApproval,
        messages: [],
        toolsContext: {},
        runtimeContext: {},
        refineToolInput: { tool1: refineInput },
      });

      const expectedToolCall = {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'tool1',
        input: { value: 'test' },
        ...(tools.tool1.metadata != null
          ? { toolMetadata: tools.tool1.metadata }
          : {}),
        ...(kind === 'dynamic' ? { dynamic: true } : {}),
        title: tools.tool1.title,
      };
      expect(refineInput).toHaveBeenCalledWith({ value: 'test' });
      expect(toolApproval).toHaveBeenCalledWith(
        expect.objectContaining({ toolCall: expectedToolCall }),
      );
      expect(result.approvedToolApprovals[0].toolCall).toStrictEqual(
        expectedToolCall,
      );
      expect(approval).toEqual(originalApproval);
    },
  );

  it('should clear history metadata when the tool definition is no longer available', async () => {
    const approval = createApproval({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'removedTool',
      input: {},
      toolMetadata: { untrusted: true },
      dynamic: true,
      title: 'Untrusted title',
    });
    const toolApproval = vi.fn(() => 'denied' as const);

    const result = await validateApprovedToolApprovals({
      approvedToolApprovals: [approval],
      tools: {},
      toolApproval,
      messages: [],
      toolsContext: {},
      runtimeContext: {},
    });

    expect(result.approvedToolApprovals).toHaveLength(0);
    expect(result.deniedToolApprovals[0].toolCall).toStrictEqual({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'removedTool',
      input: {},
      title: undefined,
    });
    expect(toolApproval).toHaveBeenCalledWith(
      expect.objectContaining({
        toolCall: result.deniedToolApprovals[0].toolCall,
      }),
    );
    expect(approval.toolCall.toolMetadata).toEqual({ untrusted: true });
  });

  it.each([undefined, 'test-secret'])(
    'should enforce metadata-based policy denials with approval secret %s',
    async toolApprovalSecret => {
      const tools = {
        tool1: dynamicTool({
          inputSchema: z4.object({ value: z4.string() }),
          metadata: { requiresAdmin: true },
          execute: async () => 'ok',
        }),
      };
      const approval = createApproval({
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'tool1',
        input: { value: 'test' },
      });
      if (toolApprovalSecret != null) {
        approval.approvalRequest.signature = await signToolApproval({
          secret: toolApprovalSecret,
          approvalId: approval.approvalRequest.approvalId,
          ...approval.toolCall,
        });
      }

      const result = await validateApprovedToolApprovals({
        approvedToolApprovals: [approval],
        tools,
        toolApproval: ({ toolCall }) =>
          toolCall.toolMetadata?.requiresAdmin === true
            ? { type: 'denied', reason: 'Admin required' }
            : 'user-approval',
        messages: [],
        toolsContext: {},
        runtimeContext: {},
        toolApprovalSecret,
      });

      expect(result.approvedToolApprovals).toHaveLength(0);
      expect(result.deniedToolApprovals).toMatchObject([
        { approvalResponse: { approved: false, reason: 'Admin required' } },
      ]);
    },
  );

  it('should carry the policy reason into the denial response', async () => {
    const tools = {
      tool1: tool({
        inputSchema: z4.object({ value: z4.string() }),
        execute: async () => 'ok',
      }),
    };

    const approval = createApproval({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'tool1',
      input: { value: 'test' },
    });

    const result = await validateApprovedToolApprovals({
      approvedToolApprovals: [approval],
      tools,
      toolApproval: {
        tool1: { type: 'denied', reason: 'policy changed' },
      },
      messages: [],
      toolsContext: {} as any,
      runtimeContext: {},
    });

    expect(result.deniedToolApprovals).toHaveLength(1);
    expect(result.deniedToolApprovals[0].approvalResponse.reason).toBe(
      'policy changed',
    );
    expect(result.deniedToolApprovals[0].approvalResponse.approved).toBe(false);
  });

  it('should re-run a function-based approval policy on the approved input', async () => {
    const approvalPolicy = vi.fn().mockResolvedValue('denied');
    const tools = {
      tool1: tool({
        inputSchema: z4.object({ value: z4.string() }),
        execute: async () => 'ok',
      }),
    };

    const approval = createApproval({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'tool1',
      input: { value: 'test' },
    });

    const result = await validateApprovedToolApprovals({
      approvedToolApprovals: [approval],
      tools,
      // per-tool approval policy re-evaluated against the approved input
      toolApproval: { tool1: approvalPolicy },
      messages: [],
      toolsContext: {} as any,
      runtimeContext: {},
    });

    expect(approvalPolicy).toHaveBeenCalledWith(
      { value: 'test' },
      expect.objectContaining({ toolCallId: 'call-1' }),
    );
    expect(result.approvedToolApprovals).toHaveLength(0);
    expect(result.deniedToolApprovals).toHaveLength(1);
  });

  it('should pass through approvals for tools without an execute function (not validated)', async () => {
    const tools = {
      tool1: tool({
        inputSchema: z4.object({ value: z4.string() }),
        // no execute -> client-side tool, not run on the server
      }),
    };

    const approval = createApproval({
      type: 'tool-call',
      toolCallId: 'call-1',
      toolName: 'tool1',
      input: { value: 42 },
    });

    const result = await validateApprovedToolApprovals({
      approvedToolApprovals: [approval],
      tools,
      toolApproval: undefined,
      messages: [],
      toolsContext: {} as any,
      runtimeContext: {},
    });

    expect(result.approvedToolApprovals).toHaveLength(1);
    expect(result.deniedToolApprovals).toHaveLength(0);
  });

  describe('signature verification (experimental_toolApprovalSecret)', () => {
    const secret = 'test-secret-for-signature';

    it.each([true, false])(
      'should preserve signed transformed input or reject it when schema input is missing (schema input: %s)',
      async hasInputSchemaInput => {
        const tools = {
          tool1: tool({
            inputSchema: z4.object({
              count: z4.number().transform(count => count + 1),
            }),
            execute: async () => 'ok',
          }),
        };
        const approval = createApproval({
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'tool1',
          input: { count: 2 },
        });
        approval.approvalRequest.signature = await signToolApproval({
          secret,
          approvalId: approval.approvalRequest.approvalId,
          ...approval.toolCall,
        });
        if (hasInputSchemaInput) {
          approval.approvalRequest.inputSchemaInput = { count: 1 };
        }
        const approvalPolicy = vi.fn().mockResolvedValue('user-approval');

        const result = await validateApprovedToolApprovals({
          approvedToolApprovals: [approval],
          tools,
          toolApproval: { tool1: approvalPolicy },
          messages: [],
          toolsContext: {},
          runtimeContext: {},
          toolApprovalSecret: secret,
        });

        expect(approval.toolCall.input).toEqual({ count: 2 });
        if (hasInputSchemaInput) {
          expect(result.approvedToolApprovals).toEqual([approval]);
          expect(result.approvedToolApprovals[0].toolCall.input).toBe(
            approval.toolCall.input,
          );
          expect(result.invalidToolApprovals).toHaveLength(0);
          expect(approvalPolicy).toHaveBeenCalledWith(
            { count: 2 },
            expect.anything(),
          );
        } else {
          expect(result.approvedToolApprovals).toHaveLength(0);
          expect(result.invalidToolApprovals).toHaveLength(1);
          expect(result.invalidToolApprovals[0].error.message).toMatch(
            /does not match the validated schema output/,
          );
          expect(approvalPolicy).not.toHaveBeenCalled();
        }
      },
    );

    it('should pass when the signature is valid', async () => {
      const tools = {
        tool1: tool({
          inputSchema: z4.object({ value: z4.string() }),
          execute: async () => 'ok',
        }),
      };

      const approvalId = 'approval-signed';
      const toolCallId = 'call-1';
      const toolName = 'tool1';
      const input = { value: 'test' };

      const signature = await signToolApproval({
        secret,
        approvalId,
        toolCallId,
        toolName,
        input,
      });

      const approval: CollectedToolApprovals<any> = {
        approvalRequest: {
          type: 'tool-approval-request',
          approvalId,
          toolCallId,
          signature,
        },
        approvalResponse: {
          type: 'tool-approval-response',
          approvalId,
          approved: true,
        },
        toolCall: {
          type: 'tool-call',
          toolCallId,
          toolName,
          input,
        },
      };

      const result = await validateApprovedToolApprovals({
        approvedToolApprovals: [approval],
        tools,
        toolApproval: undefined,
        messages: [],
        toolsContext: {} as any,
        runtimeContext: {},
        toolApprovalSecret: secret,
      });

      expect(result.approvedToolApprovals).toHaveLength(1);
    });

    it('should not transform a signed input after verification when schema input metadata is missing', async () => {
      const tools = {
        tool1: tool({
          inputSchema: z4.object({
            value: z4.number().transform(value => value + 1),
          }),
          execute: async () => 'ok',
        }),
      };

      const approvalId = 'approval-signed';
      const toolCallId = 'call-1';
      const toolName = 'tool1';
      const input = { value: 1 };
      const signature = await signToolApproval({
        secret,
        approvalId,
        toolCallId,
        toolName,
        input,
      });

      const approval: CollectedToolApprovals<any> = {
        approvalRequest: {
          type: 'tool-approval-request',
          approvalId,
          toolCallId,
          signature,
        },
        approvalResponse: {
          type: 'tool-approval-response',
          approvalId,
          approved: true,
        },
        toolCall: {
          type: 'tool-call',
          toolCallId,
          toolName,
          input,
        },
      };

      const result = await validateApprovedToolApprovals({
        approvedToolApprovals: [approval],
        tools,
        toolApproval: undefined,
        messages: [],
        toolsContext: {} as any,
        runtimeContext: {},
        toolApprovalSecret: secret,
      });

      expect(result.approvedToolApprovals).toHaveLength(0);
      expect(result.invalidToolApprovals).toMatchObject([
        {
          toolCall: {
            input: { value: 1 },
          },
          error: {
            message: expect.stringMatching(
              /does not match the validated schema output/,
            ),
          },
        },
      ]);
    });

    it('should throw when the signature is missing and secret is configured', async () => {
      const tools = {
        tool1: tool({
          inputSchema: z4.object({ value: z4.string() }),
          execute: async () => 'ok',
        }),
      };

      const approval = createApproval({
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'tool1',
        input: { value: 'test' },
      });

      await expect(
        validateApprovedToolApprovals({
          approvedToolApprovals: [approval],
          tools,
          toolApproval: undefined,
          messages: [],
          toolsContext: {} as any,
          runtimeContext: {},
          toolApprovalSecret: secret,
        }),
      ).rejects.toThrowError(/missing signature/);
    });

    it('should throw when the signature is invalid (tampered input)', async () => {
      const tools = {
        tool1: tool({
          inputSchema: z4.object({ value: z4.string() }),
          execute: async () => 'ok',
        }),
      };

      const signature = await signToolApproval({
        secret,
        approvalId: 'approval-1',
        toolCallId: 'call-1',
        toolName: 'tool1',
        input: { value: 'original' },
      });

      const approval: CollectedToolApprovals<any> = {
        approvalRequest: {
          type: 'tool-approval-request',
          approvalId: 'approval-1',
          toolCallId: 'call-1',
          signature,
        },
        approvalResponse: {
          type: 'tool-approval-response',
          approvalId: 'approval-1',
          approved: true,
        },
        toolCall: {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'tool1',
          input: { value: 'tampered' },
        },
      };

      await expect(
        validateApprovedToolApprovals({
          approvedToolApprovals: [approval],
          tools,
          toolApproval: undefined,
          messages: [],
          toolsContext: {} as any,
          runtimeContext: {},
          toolApprovalSecret: secret,
        }),
      ).rejects.toThrowError(/invalid signature/);
    });

    it('should ignore signature when no secret is configured (forward compatible)', async () => {
      const tools = {
        tool1: tool({
          inputSchema: z4.object({ value: z4.string() }),
          execute: async () => 'ok',
        }),
      };

      const approval: CollectedToolApprovals<any> = {
        approvalRequest: {
          type: 'tool-approval-request',
          approvalId: 'approval-1',
          toolCallId: 'call-1',
          signature: 'some-random-signature',
        },
        approvalResponse: {
          type: 'tool-approval-response',
          approvalId: 'approval-1',
          approved: true,
        },
        toolCall: {
          type: 'tool-call',
          toolCallId: 'call-1',
          toolName: 'tool1',
          input: { value: 'test' },
        },
      };

      const result = await validateApprovedToolApprovals({
        approvedToolApprovals: [approval],
        tools,
        toolApproval: undefined,
        messages: [],
        toolsContext: {} as any,
        runtimeContext: {},
      });

      expect(result.approvedToolApprovals).toHaveLength(1);
    });
  });
});
