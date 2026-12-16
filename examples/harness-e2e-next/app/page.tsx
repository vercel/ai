import Link from 'next/link';

const VARIANTS = [
  { slug: 'basic', label: 'Basic' },
  { slug: 'ai-sdk-coding', label: 'AI SDK Coding' },
  { slug: 'weather-approval', label: 'Weather Approval' },
  { slug: 'builtin-tool-approval', label: 'Built-in Tool Approval' },
  { slug: 'stock-price-skill', label: 'Stock Price Skill' },
  { slug: 'mcp-context7', label: 'MCP (context7)' },
  { slug: 'recipe-structured-output', label: 'Recipe Structured Output' },
] as const;

const PACKAGE_VARIANTS = [
  'basic',
  'ai-sdk-coding',
  'weather-approval',
  'builtin-tool-approval',
  'stock-price-skill',
  'mcp-context7',
  'recipe-structured-output',
] as const;

const ACP_VARIANTS = ['basic', 'ai-sdk-coding', 'weather-approval'] as const;

const HARNESSES = [
  {
    slug: 'ai-sdk',
    label: 'AI SDK',
    variants: PACKAGE_VARIANTS,
  },
  {
    slug: 'claude-code',
    label: 'Claude Code',
    variants: PACKAGE_VARIANTS,
  },
  {
    slug: 'cline',
    label: 'Cline',
    variants: PACKAGE_VARIANTS,
  },
  {
    slug: 'codex',
    label: 'Codex',
    variants: PACKAGE_VARIANTS,
  },
  {
    slug: 'deepagents',
    label: 'Deep Agents',
    variants: PACKAGE_VARIANTS,
  },
  {
    slug: 'cursor',
    label: 'Cursor',
    variants: PACKAGE_VARIANTS,
  },
  {
    slug: 'fx',
    label: 'fx',
    variants: PACKAGE_VARIANTS,
  },
  {
    slug: 'github-copilot',
    label: 'GitHub Copilot',
    variants: PACKAGE_VARIANTS,
  },
  {
    slug: 'grok-build',
    label: 'Grok Build',
    variants: PACKAGE_VARIANTS,
  },
  {
    slug: 'opencode',
    label: 'OpenCode',
    variants: PACKAGE_VARIANTS,
  },
  {
    slug: 'pi',
    label: 'Pi',
    variants: PACKAGE_VARIANTS,
  },
  {
    slug: 'acp-codex',
    label: 'ACP: Codex',
    variants: ACP_VARIANTS,
  },
  {
    slug: 'acp-grok-build',
    label: 'ACP: Grok Build',
    variants: ACP_VARIANTS,
  },
] as const;

const VARIANT_LABELS: Record<string, string> = Object.fromEntries(
  VARIANTS.map(v => [v.slug, v.label]),
);

export default function Home() {
  return (
    <main className="flex flex-col gap-4 pt-12 pb-24 mx-auto w-full max-w-5xl">
      <h1 className="text-xl font-bold">Harness examples</h1>
      <ul className="flex flex-col gap-4 pl-0 list-none">
        {HARNESSES.map(h => (
          <li key={h.slug}>
            <span className="font-semibold">{h.label}</span>
            <ul className="list-disc pl-6">
              {h.variants.map(variant => (
                <li key={variant}>
                  <Link
                    href={`/harness/${h.slug}/${variant}`}
                    className="text-blue-600 underline"
                  >
                    {VARIANT_LABELS[variant] ?? variant}
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </main>
  );
}
