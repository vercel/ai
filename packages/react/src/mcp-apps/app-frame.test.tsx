import { MCP_APP_MIME_TYPE, type MCPAppResource } from '@ai-sdk/mcp';
import { cleanup, render } from '@testing-library/react';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { MCPAppFrame } from './app-frame';
import type { MCPAppPermission } from './sandbox';

// The `allow` attribute is set in JSX and does not depend on the bridge
// handshake. Null the iframe's contentWindow so the bridge effect no-ops:
// jsdom cannot service the child-window postMessage the bridge teardown makes.
let originalContentWindow: PropertyDescriptor | undefined;
beforeAll(() => {
  originalContentWindow = Object.getOwnPropertyDescriptor(
    HTMLIFrameElement.prototype,
    'contentWindow',
  );
  Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
    configurable: true,
    get: () => null,
  });
});
afterAll(() => {
  if (originalContentWindow != null) {
    Object.defineProperty(
      HTMLIFrameElement.prototype,
      'contentWindow',
      originalContentWindow,
    );
  }
});
afterEach(cleanup);

const app = {
  resourceUri: 'ui://test/app',
  mimeType: MCP_APP_MIME_TYPE,
} as const;

function renderFrame({
  permissions,
  allowedPermissions,
}: {
  permissions?: Record<string, unknown>;
  allowedPermissions?: MCPAppPermission[];
}) {
  const resource: MCPAppResource = {
    uri: app.resourceUri,
    mimeType: MCP_APP_MIME_TYPE,
    html: '<!doctype html>',
    meta: permissions != null ? { permissions } : undefined,
  };

  const { container } = render(
    <MCPAppFrame
      app={app}
      resource={resource}
      sandbox={{ url: 'https://proxy.example/sandbox', allowedPermissions }}
    />,
  );

  return container.querySelector('iframe')!;
}

// The outer proxy iframe must carry the `allow` attribute itself: iframe
// Permissions Policy is delegated top-down, so a feature the outer frame does
// not delegate can never reach the inner app frame the proxy creates.
describe('MCPAppFrame permission delegation', () => {
  it('delegates the intersection of server-requested and host-allowed features', () => {
    const iframe = renderFrame({
      permissions: { geolocation: {}, camera: {} },
      allowedPermissions: ['geolocation'],
    });

    expect(iframe.getAttribute('allow')).toBe('geolocation');
  });

  it('emits no allow attribute without a host allowlist (deny-by-default)', () => {
    const iframe = renderFrame({
      permissions: { geolocation: {}, camera: {} },
    });

    expect(iframe.hasAttribute('allow')).toBe(false);
  });

  it('emits no allow attribute when nothing is both requested and allowed', () => {
    const iframe = renderFrame({
      permissions: { geolocation: {} },
      allowedPermissions: ['camera'],
    });

    expect(iframe.hasAttribute('allow')).toBe(false);
  });
});

describe('MCPAppFrame sandbox proxy handshake', () => {
  it('attaches the message listener before setting iframe.src and reloads when resource.html changes', () => {
    const postMessage = vi.fn();
    const targetWindow = { postMessage } as unknown as Window;
    const originalSrcDesc = Object.getOwnPropertyDescriptor(
      HTMLIFrameElement.prototype,
      'src',
    )!;
    const srcAssignments: string[] = [];

    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      configurable: true,
      get: () => targetWindow,
    });
    Object.defineProperty(HTMLIFrameElement.prototype, 'src', {
      configurable: true,
      get() {
        return originalSrcDesc.get!.call(this);
      },
      set(value: string) {
        srcAssignments.push(value);
        originalSrcDesc.set!.call(this, value);
        // Simulate a proxy that posts sandbox-proxy-ready immediately upon navigation.
        window.dispatchEvent(
          new MessageEvent('message', {
            source: targetWindow,
            origin: 'https://proxy.example',
            data: {
              jsonrpc: '2.0',
              method: 'ui/notifications/sandbox-proxy-ready',
            },
          }),
        );
      },
    });

    try {
      const makeResource = (html: string): MCPAppResource => ({
        uri: app.resourceUri,
        mimeType: MCP_APP_MIME_TYPE,
        html,
      });

      const { rerender } = render(
        <MCPAppFrame
          app={app}
          resource={makeResource('<html>v1</html>')}
          sandbox={{ url: 'https://proxy.example/sandbox' }}
        />,
      );

      expect(srcAssignments).toEqual(['https://proxy.example/sandbox']);
      expect(postMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          jsonrpc: '2.0',
          method: 'ui/notifications/sandbox-resource-ready',
          params: expect.objectContaining({ html: '<html>v1</html>' }),
        }),
        'https://proxy.example',
      );

      postMessage.mockClear();

      rerender(
        <MCPAppFrame
          app={app}
          resource={makeResource('<html>v2</html>')}
          sandbox={{ url: 'https://proxy.example/sandbox' }}
        />,
      );

      expect(srcAssignments).toEqual([
        'https://proxy.example/sandbox',
        'https://proxy.example/sandbox',
      ]);
      expect(postMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          jsonrpc: '2.0',
          method: 'ui/notifications/sandbox-resource-ready',
          params: expect.objectContaining({ html: '<html>v2</html>' }),
        }),
        'https://proxy.example',
      );
    } finally {
      Object.defineProperty(
        HTMLIFrameElement.prototype,
        'src',
        originalSrcDesc,
      );
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
        configurable: true,
        get: () => null,
      });
    }
  });
});
