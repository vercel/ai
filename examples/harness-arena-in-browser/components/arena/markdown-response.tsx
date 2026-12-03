'use client';

import { cn } from '@/lib/utils';
import { code } from '@streamdown/code';
import { memo } from 'react';
import { Streamdown } from 'streamdown';

const PLUGINS = { code };

export const MarkdownResponse = memo(function MarkdownResponse({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'prose prose-sm prose-invert max-w-none break-words text-sm leading-relaxed [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:border [&_pre]:border-border/70 [&_pre]:bg-muted/80 [&_pre]:p-3 [&_code]:font-mono [&_code]:text-xs',
        className,
      )}
    >
      <Streamdown plugins={PLUGINS}>{children}</Streamdown>
    </div>
  );
});
