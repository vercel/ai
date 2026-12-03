import { createWebFetchTool } from './web-fetch-tool';

export { createWebFetchTool } from './web-fetch-tool';

// deprecated aliases
// note: declared here (instead of export aliases) so that the `@deprecated`
// tags are preserved in the bundled type declarations

/**
 * @deprecated Use `createWebFetchTool` instead.
 */
export const experimental_createWebFetchTool = createWebFetchTool;
