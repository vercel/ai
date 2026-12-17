import type { LanguageModel, LogWarningsFunction } from '@ai-sdk/core';
import {
  resolveLanguageModel as coreResolveLanguageModel,
  type DefaultProvider,
} from '@ai-sdk/core/internal';
import { gateway } from '@ai-sdk/gateway';
import type { LanguageModelV4 } from '@ai-sdk/provider';
import { asSchema } from '@ai-sdk/provider-utils';

type CallOptions = {
  _internal?: {
    defaultProvider?: DefaultProvider;
    asSchema?: typeof asSchema;
  };
};

export function resolveLanguageModel(
  model: LanguageModel,
  onWarning?: LogWarningsFunction,
): LanguageModelV4 {
  return coreResolveLanguageModel(model, onWarning, gateway);
}

export function withDefaultProvider<OPTIONS extends CallOptions>(
  options: OPTIONS,
  defaultAsSchema?: typeof asSchema,
): OPTIONS {
  if (options == null || typeof options !== 'object') {
    return options;
  }

  const existingInternal = options._internal;
  const internal = {
    ...existingInternal,
    defaultProvider: existingInternal?.defaultProvider ?? gateway,
    asSchema: existingInternal?.asSchema ?? defaultAsSchema,
  };

  // A non-configurable own `_internal` (e.g. frozen options) cannot be
  // overridden by a Proxy `get` trap on `options` itself; proxy a shallow
  // copy while forwarding reads to `options` so private getters & prototype
  // methods keep their original receiver.
  const target =
    Object.getOwnPropertyDescriptor(options, '_internal')?.configurable ===
    false
      ? { ...options }
      : options;

  return new Proxy(target, {
    get(_, key) {
      return key === '_internal' ? internal : Reflect.get(options, key);
    },
  });
}

export function withLanguageModelDefaults<OPTIONS extends CallOptions>(
  options: OPTIONS,
): OPTIONS {
  return withDefaultProvider(options, asSchema);
}

export function withGatewayDefault<FN extends (options: any) => any>(
  fn: FN,
): FN {
  return ((options: CallOptions) => fn(withDefaultProvider(options))) as FN;
}
