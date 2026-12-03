import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'tsdown';

import { tsdownBaseConfig } from '@vercel/ai-tsdown-config';

const packageVersion = JSON.stringify(
  (await import('./package.json', { with: { type: 'json' } })).default.version,
);

const browserCompatPath = fileURLToPath(
  new URL('./src/pi-coding-agent-compat.browser.ts', import.meta.url),
);
const browserMcpPath = fileURLToPath(
  new URL('./src/pi-mcp.browser.ts', import.meta.url),
);

export default defineConfig([
  mergeConfig(tsdownBaseConfig, {
    define: {
      __PACKAGE_VERSION__: packageVersion,
    },
  }),
  mergeConfig(tsdownBaseConfig, {
    entry: {
      'index.browser': 'src/index.ts',
    },
    dts: false,
    clean: false,
    define: {
      __PACKAGE_VERSION__: packageVersion,
    },
    alias: {
      './pi-coding-agent-compat.node': browserCompatPath,
      './pi-mcp': browserMcpPath,
    },
  }),
]);
