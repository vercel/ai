import { UnsupportedFunctionalityError } from '@ai-sdk/provider';
import type { Experimental_Sandbox as Sandbox } from '@ai-sdk/provider-utils';
import { HarnessCapabilityUnsupportedError } from '../errors/harness-capability-unsupported-error';
import type { HarnessV1PortEndpoint } from '../v1';

/**
 * Default TCP port bridge-backed harnesses listen on inside the sandbox when
 * no explicit `port` setting is configured.
 */
export const DEFAULT_BRIDGE_PORT = 4319;

// TODO: Remove in the next major version.
/**
 * Warns that a passed `mintBridgeToken` setting is ignored. Sandbox bridge
 * authentication uses an adapter-generated Ed25519 key pair instead of a
 * shared token.
 */
export function warnMintBridgeTokenIgnored({
  harnessId,
  mintBridgeToken,
}: {
  harnessId: string;
  mintBridgeToken: unknown;
}): void {
  if (mintBridgeToken == null) return;
  console.warn(
    `The ${harnessId} harness ignores the deprecated \`mintBridgeToken\` setting. Sandbox bridge authentication now uses an adapter-generated key pair.`,
  );
}

/**
 * Resolves the port the bridge listens on inside the sandbox: the explicit
 * `port` setting if present, otherwise {@link DEFAULT_BRIDGE_PORT}.
 */
export function resolveBridgePort({
  portOverride,
}: {
  portOverride: number | undefined;
}): number {
  return portOverride ?? DEFAULT_BRIDGE_PORT;
}

/**
 * Converts an HTTP(S) port endpoint URL to its matching WebSocket scheme
 * (`http:` -> `ws:`, `https:` -> `wss:`), leaving `ws:`/`wss:` unchanged.
 */
function toWebSocketEndpointUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  if (url.protocol === 'http:') {
    url.protocol = 'ws:';
  } else if (url.protocol === 'https:') {
    url.protocol = 'wss:';
  }
  return url.toString();
}

/**
 * Resolves the host-reachable WebSocket endpoint for a bridge port.
 *
 * A `portEndpoint` setting takes precedence and is used as-is regardless of
 * `port`, so it must point at the port the bridge actually listens on.
 */
export async function resolveBridgeEndpoint({
  sandbox,
  port,
  portEndpointOverride,
  abortSignal,
}: {
  sandbox: Sandbox;
  port: number;
  portEndpointOverride: HarnessV1PortEndpoint | undefined;
  abortSignal?: AbortSignal;
}): Promise<HarnessV1PortEndpoint> {
  if (portEndpointOverride != null) {
    return portEndpointOverride;
  }

  try {
    const endpoint = await sandbox.getPortEndpoint({ port, abortSignal });
    return {
      ...endpoint,
      url: toWebSocketEndpointUrl(endpoint.url),
    };
  } catch (error) {
    if (UnsupportedFunctionalityError.isInstance(error)) {
      throw new HarnessCapabilityUnsupportedError({
        message:
          error.message ||
          `The sandbox does not support exposing port ${port}. Configure the harness \`portEndpoint\` setting or use a port-capable sandbox.`,
        cause: error,
      });
    }
    throw error;
  }
}
