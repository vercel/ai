import { openai } from '@ai-sdk/openai';
import { ToolLoopAgent } from 'ai';
import {
  sandboxReadTextFileTool,
  sandboxWriteTextFileTool,
} from '../../tools/sandbox-file-tool';
import { sandboxShellTool } from '../../tools/sandbox-shell-tool';

export const sandboxAgent = new ToolLoopAgent({
  model: openai('gpt-6-astra'),
  instructions:
    'You are a helpful assistant that can run shell commands and read/write text files.',
  tools: {
    shell: sandboxShellTool(),
    readTextFile: sandboxReadTextFileTool(),
    writeTextFile: sandboxWriteTextFileTool(),
  },
});
