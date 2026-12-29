import { describe, expect, it } from 'vitest';
import { getByteDanceVideoModelEntry } from './bytedance-model-catalog';

// The entries spread every option in from the provider option definitions,
// so the inferred types do not name each key.
function videoOptions(modelId: string): Record<string, unknown> {
  return getByteDanceVideoModelEntry(modelId).providerOptions.video;
}

describe('getByteDanceVideoModelEntry', () => {
  it.each([
    'dreamina-seedance-2-6-261215',
    'dreamina-seedance-2-5-260628',
    'dreamina-seedance-2-5-flash-261115',
  ])('lists omniReferenceTaskType and outputFormat as supported on %s', id => {
    expect(videoOptions(id).omniReferenceTaskType).toBe(true);
    expect(videoOptions(id).outputFormat).toBe(true);
  });

  it.each([
    'dreamina-seedance-2-0-260128',
    'dreamina-seedance-2-0-mini-260615',
    'seedance-1-0-pro-250528',
  ])(
    'lists omniReferenceTaskType and outputFormat as unsupported on %s',
    id => {
      expect(videoOptions(id).omniReferenceTaskType).toBe(false);
      expect(videoOptions(id).outputFormat).toBe(false);
    },
  );

  it('keeps omniReferenceTaskType and outputFormat unknown for unlisted IDs', () => {
    expect(videoOptions('custom-seedance').omniReferenceTaskType).toBe(
      'unknown',
    );
    expect(videoOptions('custom-seedance').outputFormat).toBe('unknown');
  });
});
