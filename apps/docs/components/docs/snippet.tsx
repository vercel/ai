import { HighlightedCode } from '@/components/resources/highlighted-code';

/**
 * Short command or import statement (legacy @vercel/geist `<Snippet>` API),
 * rendered as a Geistdocs code block. Accepts one string or an array of lines.
 *
 * `prompt` and `width` are accepted for content compatibility but ignored:
 * code blocks have no `$` prefix and always fill their container.
 */
export const Snippet = ({
  text,
}: {
  text: string | string[];
  width?: number | string;
  prompt?: boolean;
}) => {
  const code = Array.isArray(text) ? text.join('\n') : text;

  return (
    <HighlightedCode
      code={code}
      lang={code.startsWith('import ') ? 'typescript' : 'bash'}
    />
  );
};
