'use client';

import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Book } from './book';

// The guides the previous v4 site featured on its cookbook page.
const GUIDES = [
  {
    title: 'Build a Natural Language Postgres Editor',
    background: '#2A3D45',
    foreground: '#ffffff',
    path: '/cookbook/guides/natural-language-postgres',
  },
  {
    title: 'Get Started with Computer Use',
    background: '#8B585F',
    foreground: '#ffffff',
    path: '/cookbook/guides/computer-use',
  },
  {
    title: 'Get Started with OpenAI o1',
    background: '#E49273',
    foreground: '#000000',
    path: '/cookbook/guides/o1',
  },
  {
    title: 'Get Started with Llama 3.1',
    background: '#A8D0DB',
    foreground: '#000000',
    path: '/cookbook/guides/llama-3_1',
  },
  {
    title: 'Build a Multi-modal Chatbot',
    background: '#7E8287',
    foreground: '#ffffff',
    path: '/cookbook/guides/multi-modal-chatbot',
  },
  {
    title: 'Build a Chatbot with Retrieval Augmented Generation',
    background: '#2B4570',
    foreground: '#ffffff',
    path: '/cookbook/guides/rag-chatbot',
  },
];

/** Collapsed visibility per grid slot: 2 on mobile, 3 on sm, 4 on md+. */
const collapsedClass = (index: number) => {
  if (index < 2) {
    return 'flex';
  }
  if (index === 2) {
    return 'hidden sm:flex';
  }
  if (index === 3) {
    return 'hidden md:flex';
  }
  return 'hidden';
};

/** Featured guide book covers on the /cookbook landing page. */
export const Guides = () => {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="flex w-full flex-col">
      <div className="grid grid-cols-2 justify-items-center gap-6 py-4 sm:grid-cols-3 md:grid-cols-4">
        {GUIDES.map((guide, index) => (
          <Link
            className={`w-full justify-center ${
              isExpanded ? 'flex' : collapsedClass(index)
            }`}
            href={guide.path}
            key={guide.path}
          >
            <Book
              color={guide.background}
              textColor={guide.foreground}
              title={guide.title}
              width={150}
            />
          </Link>
        ))}
      </div>

      <div className="relative flex items-center justify-center py-2">
        <div className="absolute inset-x-0 h-px bg-gray-alpha-400" />
        <button
          className="relative inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-gray-alpha-400 bg-background-100 px-4 py-2 text-gray-1000 text-sm hover:bg-gray-100"
          onClick={() => setIsExpanded(value => !value)}
          type="button"
        >
          {isExpanded ? 'Show Less' : 'Show More'}
          <ChevronDown
            className={`size-4 text-gray-900 transition-transform ${
              isExpanded ? 'rotate-180' : ''
            }`}
          />
        </button>
      </div>
    </div>
  );
};
