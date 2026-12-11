import type { ReactNode } from 'react';
import { isIneligible, type ModelOption, type Price } from '@/lib/models';

// Names that capitalizing the provider ID gets wrong.
const PROVIDER_NAMES: Record<string, string> = {
  bytedance: 'ByteDance',
  deepseek: 'DeepSeek',
  inclusionai: 'inclusionAI',
  minimax: 'MiniMax',
  moonshotai: 'Moonshot AI',
  nvidia: 'NVIDIA',
  openai: 'OpenAI',
  spacexai: 'SpaceXAI',
  stepfun: 'StepFun',
  thinkingmachines: 'Thinking Machines',
  xai: 'xAI',
  zai: 'Z.ai',
};

export function getProviderName(provider: string): string {
  return (
    PROVIDER_NAMES[provider] ??
    provider.charAt(0).toUpperCase() + provider.slice(1)
  );
}

const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

function formatPrice({ min, max }: Price): string {
  const perMillion = (value: number) => dollars.format(value * 1_000_000);
  const range =
    min === max ? perMillion(min) : `${perMillion(min)} – ${perMillion(max)}`;

  return `${range} / million tokens`;
}

function ExternalLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 hover:text-neutral-900"
    >
      {children}
      <span aria-hidden>↗</span>
    </a>
  );
}

/** Label that marks a model that the team needs AI Gateway credits for. */
export function CreditsBadge() {
  return (
    <span
      title="Buy AI Gateway credits to unlock this model"
      className="shrink-0 rounded-full bg-blue-600 px-1.5 py-0.5 text-[11px] leading-none font-medium text-white"
    >
      Needs credits
    </span>
  );
}

/**
 * Basic information about the selected model, shown before the first
 * message. Links to the model page on vercel.com/ai-gateway.
 */
export function ModelInfo({
  model,
  teamName,
  topUpUrl,
}: {
  model: ModelOption;
  teamName: string;
  topUpUrl: string;
}) {
  const rows = [
    [
      'Context',
      model.contextWindow != null &&
        `${model.contextWindow.toLocaleString('en-US')} tokens`,
    ],
    ['Input pricing', model.inputPrice && formatPrice(model.inputPrice)],
    ['Output pricing', model.outputPrice && formatPrice(model.outputPrice)],
  ].filter((row): row is [string, string] => typeof row[1] === 'string');

  const reason = model.eligibility?.reason;

  return (
    <div className="mx-auto w-full max-w-2xl overflow-hidden rounded-lg border border-neutral-200 text-sm">
      <div className="space-y-4 p-6">
        <h2 className="text-base">
          <span className="text-neutral-500">
            {getProviderName(model.provider)} /
          </span>{' '}
          <span className="font-medium">{model.name}</span>
        </h2>

        {model.description && (
          <p className="text-neutral-600">{model.description}</p>
        )}

        {isIneligible(model) && (
          <div
            role="note"
            className="rounded-md border border-blue-200 bg-blue-50 p-3 text-blue-900"
          >
            {reason === 'plan_restricted' ? (
              <>
                <strong className="font-medium">{teamName}</strong> is on the AI
                Gateway free tier, which cannot use this model.{' '}
              </>
            ) : (
              <>
                <strong className="font-medium">{teamName}</strong> cannot use
                this model{reason ? ` (${reason})` : ''}.{' '}
              </>
            )}
            <a
              href={topUpUrl}
              target="_blank"
              rel="noreferrer"
              className="font-medium underline"
            >
              Buy AI Gateway credits
            </a>{' '}
            to unlock it, then reload this page.
          </div>
        )}

        {rows.length > 0 && (
          <dl className="divide-y divide-neutral-200">
            {rows.map(([label, value]) => (
              <div key={label} className="flex gap-4 py-3">
                <dt className="w-32 shrink-0 font-medium">{label}</dt>
                <dd className="text-neutral-600">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>

      <div className="flex border-t border-neutral-200 bg-neutral-50 px-6 py-4 text-neutral-600">
        <ExternalLink href={`https://vercel.com/ai-gateway/models/${model.id}`}>
          Model page
        </ExternalLink>
      </div>
    </div>
  );
}
