import type {
  AssistantModelMessage,
  ModelMessage,
  SystemModelMessage,
  ToolModelMessage,
  UserModelMessage,
} from '@ai-sdk/provider-utils';
import { providerMetadataSchema } from '../types/provider-metadata';
import { z, type ZodType } from '../util/classic-zod';
import {
  customPartSchema,
  filePartSchema,
  imagePartSchema,
  reasoningFilePartSchema,
  reasoningPartSchema,
  textPartSchema,
  toolApprovalRequestSchema,
  toolCallPartSchema,
  toolApprovalResponseSchema,
  toolResultPartSchema,
} from './content-part';

export const systemModelMessageSchema: ZodType<SystemModelMessage> =
  /* @__PURE__ */ (() =>
    z.object({
      role: z.literal('system'),
      content: z.string(),
      providerOptions: providerMetadataSchema.optional(),
      summary: z.boolean().optional(),
    }))();

export const userModelMessageSchema: ZodType<UserModelMessage> =
  /* @__PURE__ */ (() =>
    z.object({
      role: z.literal('user'),
      content: z.union([
        z.string(),
        z.array(z.union([textPartSchema, imagePartSchema, filePartSchema])),
      ]),
      providerOptions: providerMetadataSchema.optional(),
      summary: z.boolean().optional(),
    }))();

export const assistantModelMessageSchema: ZodType<AssistantModelMessage> =
  /* @__PURE__ */ (() =>
    z.object({
      role: z.literal('assistant'),
      content: z.union([
        z.string(),
        z.array(
          z.union([
            textPartSchema,
            customPartSchema,
            filePartSchema,
            reasoningPartSchema,
            reasoningFilePartSchema,
            toolCallPartSchema,
            toolResultPartSchema,
            toolApprovalRequestSchema,
          ]),
        ),
      ]),
      providerOptions: providerMetadataSchema.optional(),
      summary: z.boolean().optional(),
    }))();

export const toolModelMessageSchema: ZodType<ToolModelMessage> =
  /* @__PURE__ */ (() =>
    z.object({
      role: z.literal('tool'),
      content: z.array(
        z.union([toolResultPartSchema, toolApprovalResponseSchema]),
      ),
      providerOptions: providerMetadataSchema.optional(),
      summary: z.boolean().optional(),
    }))();

export const modelMessageSchema: ZodType<ModelMessage> = /* @__PURE__ */ (() =>
  z.union([
    systemModelMessageSchema,
    userModelMessageSchema,
    assistantModelMessageSchema,
    toolModelMessageSchema,
  ]))();
