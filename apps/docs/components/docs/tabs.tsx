'use client';

import {
  CodeBlockTab,
  CodeBlockTabs,
  CodeBlockTabsList,
  CodeBlockTabsTrigger,
} from '@vercel/geistdocs/components/code-block-tabs';
import type { ReactNode } from 'react';

/**
 * Positional tabs matching the legacy ai-sdk.dev API, rendered with the
 * Geistdocs code block tabs:
 * `<Tabs items={['a', 'b']}><Tab>…</Tab><Tab>…</Tab></Tabs>`
 */
export const Tabs = ({
  items,
  children,
  label = 'Options',
}: {
  items: string[];
  children: ReactNode;
  label?: string;
}) => {
  const panels = Array.isArray(children) ? children : [children];

  return (
    <CodeBlockTabs className="my-4" defaultValue={items[0]}>
      <CodeBlockTabsList aria-label={label}>
        {items.map(item => (
          <CodeBlockTabsTrigger key={item} value={item}>
            {item}
          </CodeBlockTabsTrigger>
        ))}
      </CodeBlockTabsList>
      {items.map((item, index) => (
        // Keep inactive panels in the HTML so their content stays crawlable.
        <CodeBlockTab
          className="data-[state=inactive]:hidden"
          forceMount
          key={item}
          value={item}
        >
          {/* CodeBlockTab resets the bottom margin of every direct child div;
              the wrapper limits that to the last block in mixed content. */}
          <div className="[&>*:last-child]:mb-0">{panels[index]}</div>
        </CodeBlockTab>
      ))}
    </CodeBlockTabs>
  );
};

export const Tab = ({ children }: { children: ReactNode }) => <>{children}</>;
