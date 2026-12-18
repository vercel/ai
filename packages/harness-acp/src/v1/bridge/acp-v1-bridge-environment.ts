import { z } from 'zod/v4';
import type {
  ACPAuthentication,
  ACPHostToolMCPTransport,
  ACPProfileValue,
  ACPSerializableValue,
  ACPV1Settings,
} from '../acp-v1-settings';

export const ACP_BRIDGE_CONFIGURATION_ENV = 'AI_SDK_ACP_BRIDGE_CONFIGURATION';

const serializableValueSchema: z.ZodType<ACPSerializableValue> = z.json();

const profileValueSchema: z.ZodType<ACPProfileValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.object({
      $source: z.enum([
        'gateway-api-key',
        'gateway-base-url',
        'gateway-authorization',
        'client-app',
        'client-app-name',
        'client-app-version',
      ]),
      prefix: z.string().optional(),
      suffix: z.string().optional(),
      ensureSuffix: z.string().optional(),
    }),
    z.array(profileValueSchema),
    z.record(z.string(), profileValueSchema),
  ]),
);

const hostToolMcpTransportSchema: z.ZodType<ACPHostToolMCPTransport> = z.enum([
  'stdio',
  'http',
]);

const serializableRecordSchema = z.record(z.string(), serializableValueSchema);
const profileRecordSchema = z.record(z.string(), profileValueSchema);

const authenticationSchema: z.ZodType<ACPAuthentication> = z.object({
  methodId: z.string(),
  meta: serializableRecordSchema.optional(),
  clientCapabilities: serializableRecordSchema.optional(),
});

const providerAuthenticationSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('direct') }),
  z.object({
    type: z.literal('ai-gateway'),
    env: profileRecordSchema,
  }),
]);

export type ACPResolvedProviderAuthentication = z.infer<
  typeof providerAuthenticationSchema
>;

/**
 * Launch command of the ACP agent inside the sandbox. `home` is set for
 * agents acquired with an install command, which run with a private `HOME`
 * below the harness bootstrap directory.
 */
export type ACPAgentLaunch = {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly home?: string;
};

const agentLaunchSchema: z.ZodType<ACPAgentLaunch> = z.object({
  command: z.string(),
  args: z.array(z.string()),
  home: z.string().optional(),
});

export type ACPBridgeConfiguration = {
  readonly agent: ACPAgentLaunch;
  readonly authentication?: ACPAuthentication;
  readonly providerAuthentication?: ACPResolvedProviderAuthentication;
  readonly providerEnvironment?: Readonly<Record<string, string>>;
  readonly sessionMeta?: Readonly<Record<string, ACPSerializableValue>>;
  readonly clientCapabilities?: Readonly<Record<string, ACPSerializableValue>>;
  readonly bridgeClientCapabilities?: Readonly<
    Record<string, ACPSerializableValue>
  >;
  readonly askUserQuestionsRequestMethod?: string;
  readonly customExtensionMethods?: ReadonlyArray<string>;
  readonly hostToolMcpTransport?: ACPHostToolMCPTransport;
  readonly nonTextContentTypes?: ACPV1Settings['nonTextContentTypes'];
  readonly writeProtectedPaths?: ACPV1Settings['writeProtectedPaths'];
};

const bridgeConfigurationSchema: z.ZodType<ACPBridgeConfiguration> = z.object({
  agent: agentLaunchSchema,
  authentication: authenticationSchema.optional(),
  providerAuthentication: providerAuthenticationSchema.optional(),
  providerEnvironment: z.record(z.string(), z.string()).optional(),
  sessionMeta: serializableRecordSchema.optional(),
  clientCapabilities: serializableRecordSchema.optional(),
  bridgeClientCapabilities: serializableRecordSchema.optional(),
  askUserQuestionsRequestMethod: z.string().optional(),
  customExtensionMethods: z.array(z.string()).optional(),
  hostToolMcpTransport: hostToolMcpTransportSchema.optional(),
  nonTextContentTypes: z.array(z.literal('image')).optional(),
  writeProtectedPaths: z.array(z.string()).optional(),
});

export function createACPBridgeEnvironment({
  agent,
  authentication,
  providerAuthentication,
  providerEnvironment,
  sessionMeta,
  clientCapabilities,
  bridgeClientCapabilities,
  askUserQuestionsRequestMethod,
  customExtensionMethods,
  hostToolMcpTransport,
  nonTextContentTypes,
  writeProtectedPaths,
}: ACPBridgeConfiguration): Record<string, string> {
  return {
    [ACP_BRIDGE_CONFIGURATION_ENV]: JSON.stringify({
      agent,
      ...(authentication == null ? {} : { authentication }),
      ...(providerAuthentication == null ? {} : { providerAuthentication }),
      ...(providerEnvironment == null ? {} : { providerEnvironment }),
      ...(sessionMeta == null ? {} : { sessionMeta }),
      ...(clientCapabilities == null ? {} : { clientCapabilities }),
      ...(bridgeClientCapabilities == null ? {} : { bridgeClientCapabilities }),
      ...(askUserQuestionsRequestMethod == null
        ? {}
        : { askUserQuestionsRequestMethod }),
      ...(customExtensionMethods == null ? {} : { customExtensionMethods }),
      ...(hostToolMcpTransport == null ? {} : { hostToolMcpTransport }),
      ...(nonTextContentTypes == null ? {} : { nonTextContentTypes }),
      ...(writeProtectedPaths == null ? {} : { writeProtectedPaths }),
    }),
  };
}

export async function readACPBridgeEnvironment({
  env,
}: {
  env: Readonly<Record<string, string | undefined>>;
}): Promise<ACPBridgeConfiguration> {
  try {
    const result = bridgeConfigurationSchema.safeParse(
      JSON.parse(env[ACP_BRIDGE_CONFIGURATION_ENV] ?? ''),
    );
    if (result.success) return result.data;
  } catch {}
  throw new Error('ACP bridge configuration environment is invalid.');
}
