import type {
  Experimental_SandboxNetworkPolicy,
  Experimental_SandboxPortEndpoint,
  Experimental_SandboxRequestTransformation,
} from '@ai-sdk/provider-utils';

/**
 * Resolved endpoint for a port exposed by a sandbox.
 */
export type HarnessV2PortEndpoint = Experimental_SandboxPortEndpoint;

/**
 * Outbound network access policy applied to a sandbox.
 */
export type HarnessV2NetworkPolicy = Experimental_SandboxNetworkPolicy;

/**
 * Outbound HTTP request criteria matched by a request transformation.
 */
export type HarnessV2RequestTransformationMatch =
  Experimental_SandboxRequestTransformation['match'];

/**
 * String matcher used by request transformation rules.
 */
export type HarnessV2RequestTransformationMatcher = NonNullable<
  HarnessV2RequestTransformationMatch['path']
>;

/**
 * Header or query parameter matcher used by request transformation rules.
 */
export type HarnessV2RequestTransformationHeaderMatcher = NonNullable<
  HarnessV2RequestTransformationMatch['headers']
>[number];

/**
 * Mutation applied to a matched outbound HTTP request.
 */
export type HarnessV2RequestTransformationTransform =
  Experimental_SandboxRequestTransformation['transform'];

/**
 * Request transformation rule applied outside the sandbox to matching
 * outbound HTTP requests.
 */
export type HarnessV2RequestTransformation =
  Experimental_SandboxRequestTransformation;
