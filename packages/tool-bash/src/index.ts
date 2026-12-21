import { createBashTool } from './bash-tool';

export { createBashTool } from './bash-tool';

// deprecated aliases
// note: declared here (instead of export aliases) so that the `@deprecated`
// tags are preserved in the bundled type declarations

/**
 * @deprecated Use `createBashTool` instead.
 */
export const experimental_createBashTool = createBashTool;
