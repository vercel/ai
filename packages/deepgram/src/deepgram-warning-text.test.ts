import { describe, expect, it } from 'vitest';
import { sanitizeWarningText } from './deepgram-warning-text';

describe('sanitizeWarningText', () => {
  it('leaves plain values unchanged', () => {
    expect(sanitizeWarningText('haley')).toBe('haley');
    expect(sanitizeWarningText('aura-2-helena-en')).toBe('aura-2-helena-en');
    expect(sanitizeWarningText('providerOptions.deepgram.smartFormat')).toBe(
      'providerOptions.deepgram.smartFormat',
    );
    expect(sanitizeWarningText('Grüße, 世界')).toBe('Grüße, 世界');
  });

  it('replaces line breaks, separators, and other control characters with visible escapes', () => {
    expect(sanitizeWarningText('a\nb\rc')).toBe('a\\nb\\rc');
    expect(sanitizeWarningText('a\tb')).toBe('a\\tb');
    expect(sanitizeWarningText('a\u2028b\u2029c')).toBe('a\\u2028b\\u2029c');
    expect(sanitizeWarningText('a\u0000b\u001bc\u007fd\u0085e')).toBe(
      'a\\u0000b\\u001bc\\u007fd\\u0085e',
    );
  });

  it('keeps key-shaped values used in warning features on one line', () => {
    const key =
      'evil\nAI SDK Warning (deepgram.transcription / flux-general-en): forged';
    const sanitized = sanitizeWarningText(key);
    expect(sanitized).toBe(
      'evil\\nAI SDK Warning (deepgram.transcription / flux-general-en): forged',
    );
    expect(sanitized).not.toMatch(/[\r\n\u2028\u2029]/);
  });
});
