import {
  detectToolDrift,
  fingerprintTools as coreFingerprintTools,
} from '@ai-sdk/core';
import { adaptSchema } from './adapt-zod-schema';

export { detectToolDrift };

export const fingerprintTools: typeof coreFingerprintTools = tools =>
  coreFingerprintTools(
    Object.fromEntries(
      Object.keys(tools).map(name => {
        const tool = tools[name];
        const inputSchema =
          tool?.inputSchema != null
            ? adaptSchema(tool.inputSchema)
            : tool?.inputSchema;
        return [
          name,
          inputSchema === tool?.inputSchema ? tool : { ...tool, inputSchema },
        ];
      }),
    ),
  );
