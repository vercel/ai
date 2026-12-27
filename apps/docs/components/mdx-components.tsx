import { createMdxComponents } from '@vercel/geistdocs/mdx';
import { LogoIconVercelSvg } from '@vercel/geistdocs/assets/logos';
import type {
  GeistdocsSourceBundle,
  GeistdocsSourcePage,
} from '@vercel/geistdocs/source';
import type { MDXComponents } from 'mdx/types';
import type { ComponentProps, ComponentType, JSX, ReactNode } from 'react';
import { ExampleLinks } from '@/components/docs/example-links';
import { IndexCards } from '@/components/docs/index-cards';
import { Check, Cross } from '@/components/docs/inline-icons';
import { InstallPackages } from '@/components/docs/install-packages';
import { InlinePrompt } from '@/components/docs/inline-prompt';
import { Browser } from '@/components/docs/browser';
import { BrowserIllustration } from '@/components/docs/browser-illustration';
import { ChatGeneration } from '@/components/docs/chat-generation';
import { CodeTemplate } from '@/components/docs/code-template';
import { ObjectGeneration } from '@/components/docs/object-generation';
import { TextGeneration } from '@/components/docs/text-generation';
import { WeatherCard } from '@/components/docs/weather-card';
import {
  CardPlayer,
  WeatherSearch,
} from '@/components/docs/generative-ui-preview';
import {
  Card,
  QuickstartFrameworkCards,
  Support,
} from '@/components/docs/marketing-cards';
import { Templates } from '@/components/docs/templates';
import {
  CommunityModelCards,
  OfficialModelCards,
} from '@/components/docs/model-cards';
import { MDXImage } from '@/components/docs/mdx-image';
import { ButtonLink, GithubLink } from '@/components/docs/misc';
import { Note } from '@/components/docs/note';
import { PropertiesTable } from '@/components/docs/properties-table';
import { PreviewSwitchProviders } from '@/components/docs/provider-preview';
import { DocsReadMore } from '@/components/docs/read-more-section';
import { resolveDocsHref } from '@/components/docs/resolve-href';
import { Snippet } from '@/components/docs/snippet';
import { Steps } from '@/components/docs/steps';
import { Tab, Tabs } from '@/components/docs/tabs';

type LinkComponent = ComponentType<ComponentProps<'a'>>;

export const getMdxComponents = ({
  link,
  page,
  source,
  versionPrefix,
}: {
  link: MDXComponents['a'];
  page: GeistdocsSourcePage;
  source: GeistdocsSourceBundle;
  versionPrefix: string;
}): MDXComponents => {
  const Link = link as LinkComponent;
  const resolveVersionedHref = (href: string) =>
    resolveDocsHref(href, versionPrefix);
  const VersionedLink = ({ href, ...props }: JSX.IntrinsicElements['a']) => (
    <Link
      href={typeof href === 'string' ? resolveVersionedHref(href) : href}
      {...props}
    />
  );

  return {
    ...createMdxComponents({ a: VersionedLink }),
    wrapper: ({ children }: { children?: ReactNode }) => (
      <>
        {children}
        <DocsReadMore
          page={page}
          source={source}
          versionPrefix={versionPrefix}
        />
      </>
    ),
    CodeTemplate: props => (
      <CodeTemplate {...props} versionPrefix={versionPrefix} />
    ),
    Note,
    Check,
    Cross,
    InstallPackages,
    InlinePrompt,
    Browser,
    BrowserIllustration,
    ChatGeneration,
    ObjectGeneration,
    TextGeneration,
    WeatherCard,
    CardPlayer,
    WeatherSearch,
    Card,
    Templates,
    OfficialModelCards: props => (
      <OfficialModelCards
        {...props}
        resolveHref={resolveVersionedHref}
        versionPrefix={versionPrefix}
      />
    ),
    CommunityModelCards: props => (
      <CommunityModelCards
        {...props}
        resolveHref={resolveVersionedHref}
        versionPrefix={versionPrefix}
      />
    ),
    PreviewSwitchProviders: props => (
      <PreviewSwitchProviders {...props} versionPrefix={versionPrefix} />
    ),
    QuickstartFrameworkCards: props => (
      <QuickstartFrameworkCards {...props} resolveHref={resolveVersionedHref} />
    ),
    Support: props => <Support {...props} resolveHref={resolveVersionedHref} />,
    VercelIcon: LogoIconVercelSvg,
    Snippet,
    Tabs,
    Tab,
    Steps,
    PropertiesTable: props => (
      <PropertiesTable {...props} versionPrefix={versionPrefix} />
    ),
    IndexCards: props => (
      <IndexCards {...props} resolveHref={resolveVersionedHref} />
    ),
    ExampleLinks: props => (
      <ExampleLinks {...props} resolveHref={resolveVersionedHref} />
    ),
    GithubLink,
    ButtonLink: props => (
      <ButtonLink {...props} resolveHref={resolveVersionedHref} />
    ),
    MDXImage,
    Image: MDXImage,
  };
};
