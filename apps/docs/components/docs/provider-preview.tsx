'use client';

import { useState } from 'react';

interface PreviewProvider {
  /** Package suffix and import name: `@ai-sdk/<name>`. */
  name: string;
  logo: { invert?: boolean; src: string };
  model: string;
  response: string;
  title: string;
}

// Providers, model IDs, and sample responses of the previous v4 site.
const providers: PreviewProvider[] = [
  {
    name: 'xai',
    title: 'xAI',
    model: 'grok-3-beta',
    logo: { src: '/images/icons/xai-black.svg', invert: true },
    response:
      'Love is a universal emotion that is characterized by feelings of affection, attachment, and warmth towards someone or something. It is a complex and multifaceted experience that can take many different forms, including romantic love, familial love, platonic love, and self-love.',
  },
  {
    name: 'openai',
    title: 'OpenAI',
    model: 'o3-mini',
    logo: { src: '/images/icons/openai.svg', invert: true },
    response:
      'Love is a complex and multifaceted emotion that can be felt and expressed in many different ways. It involves deep affection, care, compassion, and connection towards another person or thing. Love can take on various forms such as romantic love, platonic love, familial love, or self-love.',
  },
  {
    name: 'anthropic',
    title: 'Anthropic',
    model: 'claude-3-5-sonnet-latest',
    logo: { src: '/images/icons/anthropic.svg', invert: true },
    response:
      'Love is a complex and multifaceted concept that has been explored and defined in many different ways throughout history and across cultures. At its core, love is often described as a deep, intense feeling of affection, care, and attachment towards another person, object, or idea.',
  },
  {
    name: 'google',
    title: 'Google',
    model: 'models/gemini-2.0-flash-exp',
    logo: { src: '/images/icons/google.svg' },
    response:
      'Love is a complex and multifaceted emotion that can be felt and expressed in many different ways depending on the context and the individuals involved. It is often characterized by feelings of affection, care, and attachment towards another person or thing.',
  },
  {
    name: 'custom',
    title: 'Custom',
    model: 'model-id',
    logo: { src: '/images/icons/custom.svg', invert: true },
    response:
      'Love is a universal emotion that is characterized by feelings of affection, attachment, and warmth towards someone or something. It is a complex and multifaceted experience that can take many different forms, including romantic love, familial love, platonic love, and self-love.',
  },
];

/**
 * Shows that switching providers changes one line: the same `generateText`
 * call for each provider, with a sample response.
 */
export const PreviewSwitchProviders = () => {
  const [index, setIndex] = useState(0);
  const provider = providers[index];

  return (
    <div
      className="not-prose my-8 flex flex-col gap-4 rounded-lg border border-gray-alpha-400 bg-background-100 p-4 pt-1"
      id="preview-switch-providers"
    >
      <div
        aria-label="Provider"
        className="flex gap-1 overflow-x-auto overflow-y-hidden border-gray-alpha-400 border-b"
        role="tablist"
      >
        {providers.map((item, itemIndex) => (
          <button
            aria-selected={itemIndex === index}
            className={`flex shrink-0 cursor-pointer items-center gap-2 border-b-2 px-2 py-3 text-sm transition-colors ${
              itemIndex === index
                ? 'border-gray-1000 text-gray-1000'
                : 'border-transparent text-gray-900 hover:text-gray-1000'
            }`}
            key={item.name}
            onClick={() => setIndex(itemIndex)}
            role="tab"
            type="button"
          >
            {/* biome-ignore lint/performance/noImgElement: small static logo */}
            <img
              alt=""
              className={`size-4 ${item.logo.invert ? 'dark:invert' : ''}`}
              height={16}
              src={item.logo.src}
              width={16}
            />
            {item.title}
          </button>
        ))}
      </div>

      <pre className="overflow-x-auto font-mono text-gray-1000 text-sm leading-6">
        <code>
          {'import { generateText } from "ai"\n'}
          {`import { ${provider.name} } from "@ai-sdk/${provider.name}"\n`}
          {'\n'}
          {'const { text } = await generateText({\n'}
          {'  model: '}
          <span className="rounded bg-gray-200 px-1 py-1">
            {`${provider.name}("${provider.model}")`}
          </span>
          {',\n'}
          {'  prompt: "What is love?"\n'}
          {'})'}
        </code>
      </pre>

      <div className="rounded-md border border-gray-alpha-400 p-2 px-4 font-mono text-gray-1000 text-sm leading-5 md:leading-6">
        {provider.response}
      </div>
    </div>
  );
};
