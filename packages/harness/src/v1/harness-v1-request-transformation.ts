import type {
  Experimental_SandboxNetworkPolicy,
  Experimental_SandboxPortEndpoint,
  Experimental_SandboxRequestTransformation,
} from '@ai-sdk/provider-utils';

export type HarnessV1PortEndpoint = Experimental_SandboxPortEndpoint;
export type HarnessV1NetworkPolicy = Experimental_SandboxNetworkPolicy;
export type HarnessV1RequestTransformation =
  Experimental_SandboxRequestTransformation;

export type HarnessV1RequestTransformationSources<AuthenticationMode> = {
  env: Record<string, string>;
  sandboxEnv: Record<string, string>;
  auth: AuthenticationMode;
};
