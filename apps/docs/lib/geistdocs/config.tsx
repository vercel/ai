import { defineConfig } from '@vercel/geistdocs/config';
import {
  content,
  Logo,
  nav,
  siteId,
  title,
  translations,
  versions,
} from '@/geistdocs';
import { isSiteUrlConfigured, siteUrl } from './site-url';

export const config = defineConfig({
  title,
  defaultLanguage: 'en',
  logo: <Logo />,
  nav,
  content,
  versions,
  translations,
  siteId,
  siteUrl: isSiteUrlConfigured ? siteUrl.toString() : undefined,
  github: { owner: 'vercel', repo: 'ai' },
  navbarActiveProduct: 'ai-sdk',
  agent: {
    product: {
      name: 'AI SDK',
      description:
        'The TypeScript AI library for text generation, streaming, schema-validated structured outputs, typed tool loops, agents, embeddings, and media in any JS runtime, with optional UI hooks.',
      category: 'Developer tools',
      audience: [
        'TypeScript and JavaScript developers',
        'Backend and full-stack engineers',
      ],
      useCases: [
        'Generate and stream text from any LLM in Node.js, backend APIs, CLIs, and web apps',
        'Extract type-safe structured data validated with Zod, Valibot, or JSON Schema',
        'Build multi-step tool-calling agents with ToolLoopAgent and MCP',
        'Work with embeddings, reranking, images, speech, transcription, video, and realtime audio',
        'Add optional streaming UI hooks for React, Next.js, Vue, Svelte, and Angular',
      ],
    },
  },
  ai: {
    enabled: true,
    suggestions: [
      'How do I stream text with streamText?',
      'How do I define tools and build an agent with ToolLoopAgent?',
      'How do I generate structured output with Output.object?',
      'How do I test AI calls without network requests using ai/test?',
    ],
  },
  // No edit-source action yet. Upstream content still uses `NN-` filename
  // prefixes, so page paths here don't match source paths. Enable once the
  // content codemod lands on `main`.
  pageActions: {
    editSource: false,
  },
  // Feedback uses the package default (enabled): the widget posts to the
  // Geistdocs platform, which files GitHub issues labeled with `siteId`.
});
