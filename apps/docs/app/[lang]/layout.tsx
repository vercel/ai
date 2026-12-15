import '../global.css';
import { Analytics } from '@vercel/analytics/next';
import { Footer } from '@vercel/geistdocs/footer';
import { Navbar } from '@vercel/geistdocs/navbar';
import type { Metadata, Viewport } from 'next';
import { ArchiveBanner } from '@/components/docs/archive-banner';
import { DocsProvider } from '@/components/docs/provider';
import { config } from '@/lib/geistdocs/config';
import { mono, sans } from '@/lib/geistdocs/fonts';
import { getRootLang } from '@/lib/geistdocs/root-params';
import { siteUrl } from '@/lib/geistdocs/site-url';

export const generateStaticParams = () => [{ lang: 'en' }];

// Titles and the description match the previous v4 site, which rendered
// page titles without a site suffix.
export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: {
    default: 'AI SDK',
    template: '%s',
  },
  description:
    'The AI SDK is the TypeScript toolkit designed to help developers build AI-powered applications with React, Next.js, Vue, Svelte, Node.js, and more.',
  openGraph: {
    siteName: 'AI SDK',
    type: 'website',
  },
  // Twitter falls back to the page's og:image; the card type must be set
  // for large cards.
  twitter: {
    card: 'summary_large_image',
  },
};

export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { color: '#ffffff', media: '(prefers-color-scheme: light)' },
    { color: '#000000', media: '(prefers-color-scheme: dark)' },
  ],
};

const RootLayout = async ({ children }: LayoutProps<'/[lang]'>) => {
  const lang = await getRootLang();

  return (
    <html
      className={`${sans.variable} ${mono.variable} antialiased`}
      lang={lang}
      suppressHydrationWarning
    >
      <head>
        <link href="/llms.txt" rel="llms-txt" />
      </head>
      <body>
        <DocsProvider config={config} lang={lang}>
          <ArchiveBanner />
          <Navbar config={config} />
          {children}
          <Footer />
          <Analytics />
        </DocsProvider>
      </body>
    </html>
  );
};

export default RootLayout;
