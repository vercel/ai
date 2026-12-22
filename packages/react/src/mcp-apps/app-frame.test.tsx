import { MCP_APP_MIME_TYPE, type MCPAppResource } from '@ai-sdk/mcp';
import { cleanup, render } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MCPAppFrame } from './app-frame';
import type { MCPAppPermission } from './sandbox';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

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
  beforeEach(() => {
    // The allow attribute is independent of the bridge handshake.
    vi.spyOn(
      HTMLIFrameElement.prototype,
      'contentWindow',
      'get',
    ).mockReturnValue(null);
  });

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
  const sandbox = { url: 'https://proxy.example/sandbox' };
  const resource = {
    uri: app.resourceUri,
    mimeType: MCP_APP_MIME_TYPE,
    html: '<p>first</p>',
  };
  const props = { app, sandbox, resource };

  function mockProxy() {
    const postMessage = vi.fn();
    const replace = vi.fn(() => notify('sandbox-proxy-ready'));
    const targetWindow = {
      postMessage,
      location: { replace },
    } as unknown as Window;

    function notify(method: string) {
      window.dispatchEvent(
        new MessageEvent('message', {
          source: targetWindow,
          origin: 'https://proxy.example',
          data: { jsonrpc: '2.0', method: `ui/notifications/${method}` },
        }),
      );
    }

    vi.spyOn(
      HTMLIFrameElement.prototype,
      'contentWindow',
      'get',
    ).mockReturnValue(targetWindow);
    // Simulate a proxy that announces readiness as soon as navigation begins.
    const setSrc = vi
      .spyOn(HTMLIFrameElement.prototype, 'src', 'set')
      .mockImplementation(function (this: HTMLIFrameElement, url) {
        this.setAttribute('src', url);
        notify('sandbox-proxy-ready');
      });
    return { postMessage, replace, setSrc, notify };
  }

  it('waits for hydration before navigating and answers an immediately ready proxy', () => {
    const { postMessage, notify } = mockProxy();
    const element = <MCPAppFrame {...props} input={{ id: 1 }} />;
    const container = document.body.appendChild(document.createElement('div'));
    container.innerHTML = renderToString(element);
    expect(container.querySelector('iframe')).not.toHaveAttribute('src');

    render(element, { container, hydrate: true });
    expect(container.querySelector('iframe')).toHaveAttribute(
      'src',
      sandbox.url,
    );
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'ui/notifications/sandbox-resource-ready',
        params: expect.objectContaining({ html: resource.html }),
      }),
      'https://proxy.example',
    );

    notify('initialized');
    expect(postMessage).toHaveBeenCalledTimes(2);
    expect(postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: 'ui/notifications/tool-input',
        params: { arguments: { id: 1 } },
      }),
      'https://proxy.example',
    );
  });

  it('replaces the proxy history entry when the resource HTML changes', () => {
    const { postMessage, replace, setSrc } = mockProxy();
    const { rerender } = render(<MCPAppFrame {...props} />);
    const html = '<p>second</p>';
    rerender(<MCPAppFrame {...props} resource={{ ...resource, html }} />);

    expect(setSrc).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledExactlyOnceWith(sandbox.url);
    expect(postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: 'ui/notifications/sandbox-resource-ready',
        params: expect.objectContaining({ html }),
      }),
      'https://proxy.example',
    );
  });

  it('navigates to the new proxy when the sandbox URL changes', () => {
    const { postMessage } = mockProxy();
    const { rerender, container } = render(<MCPAppFrame {...props} />);
    const url = 'https://proxy.example/other';
    rerender(<MCPAppFrame {...props} sandbox={{ url }} />);

    expect(container.querySelector('iframe')).toHaveAttribute('src', url);
    expect(postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: 'ui/notifications/sandbox-resource-ready',
      }),
      'https://proxy.example',
    );
  });

  it('keeps the app running when inline host info has the same values', () => {
    const { postMessage, replace, setSrc } = mockProxy();
    const frame = () => (
      <MCPAppFrame {...props} hostInfo={{ name: 'chat', version: '1' }} />
    );
    const { rerender } = render(frame());
    postMessage.mockClear();
    rerender(frame());

    expect(setSrc).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
    expect(postMessage).not.toHaveBeenCalled();
  });
});
