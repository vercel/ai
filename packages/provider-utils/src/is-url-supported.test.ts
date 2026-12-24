import { isUrlSupported } from './is-url-supported';
import { describe, expect, it } from 'vitest';

describe('isUrlSupported', () => {
  describe('when the model does not support any URLs', () => {
    it('should return false', async () => {
      expect(
        isUrlSupported({
          mediaType: 'text/plain',
          url: 'https://example.com',
          supportedUrls: {},
        }),
      ).toBe(false);
    });
  });

  describe('when the model supports specific media types and URLs', () => {
    it.each([
      'image/png-not-supported',
      'image/png+invalid',
      'image/png;invalid',
    ])('should not match image/png against %s', mediaType => {
      expect(
        isUrlSupported({
          mediaType,
          url: 'gs://example-bucket/image',
          supportedUrls: { 'image/png': [/^gs:\/\//] },
        }),
      ).toBe(false);
    });

    it('should return true for exact media type and exact URL match', async () => {
      expect(
        isUrlSupported({
          mediaType: 'text/plain',
          url: 'https://example.com',
          supportedUrls: { 'text/plain': [/https:\/\/example\.com/] },
        }),
      ).toBe(true);
    });

    it('should return true for exact media type and regex URL match', async () => {
      expect(
        isUrlSupported({
          mediaType: 'image/png',
          url: 'https://images.example.com/cat.png',
          supportedUrls: {
            'image/png': [/https:\/\/images\.example\.com\/.+/],
          },
        }),
      ).toBe(true);
    });

    it('should return true for exact media type and one of multiple regex URLs match', async () => {
      expect(
        isUrlSupported({
          mediaType: 'image/png',
          url: 'https://another.com/img.png',
          supportedUrls: {
            'image/png': [
              /https:\/\/images\.example\.com\/.+/,
              /https:\/\/another\.com\/img\.png/,
            ],
          },
        }),
      ).toBe(true);
    });

    it('should return false for exact media type but URL mismatch', async () => {
      expect(
        isUrlSupported({
          mediaType: 'text/plain',
          url: 'https://another.com',
          supportedUrls: { 'text/plain': [/https:\/\/example\.com/] },
        }),
      ).toBe(false);
    });

    it('should return false for URL match but media type mismatch', async () => {
      expect(
        isUrlSupported({
          mediaType: 'image/png', // Different media type
          url: 'https://example.com',
          supportedUrls: { 'text/plain': [/https:\/\/example\.com/] },
        }),
      ).toBe(false);
    });
  });

  describe('when the model supports URLs via wildcard media type (*)', () => {
    it('should return true for wildcard media type and exact URL match', async () => {
      expect(
        isUrlSupported({
          mediaType: 'text/plain',
          url: 'https://example.com',
          supportedUrls: { '*': [/https:\/\/example\.com/] },
        }),
      ).toBe(true);
    });

    it('should return true for wildcard media type and regex URL match', async () => {
      expect(
        isUrlSupported({
          mediaType: 'image/jpeg',
          url: 'https://images.example.com/dog.jpg',
          supportedUrls: { '*': [/https:\/\/images\.example\.com\/.+/] },
        }),
      ).toBe(true);
    });

    it('should return false for wildcard media type but URL mismatch', async () => {
      expect(
        isUrlSupported({
          mediaType: 'video/mp4',
          url: 'https://another.com',
          supportedUrls: { '*': [/https:\/\/example\.com/] },
        }),
      ).toBe(false);
    });
  });

  describe('when both specific and wildcard media types are defined', () => {
    const supportedUrls = {
      'text/plain': [/https:\/\/text\.com/],
      '*': [/https:\/\/any\.com/],
    };

    it('should return true if URL matches under specific media type', async () => {
      expect(
        isUrlSupported({
          mediaType: 'text/plain',
          url: 'https://text.com',
          supportedUrls,
        }),
      ).toBe(true);
    });

    it('should return true if URL matches under wildcard media type even if specific exists', async () => {
      // Assumes the logic checks specific first, then falls back to wildcard
      expect(
        isUrlSupported({
          mediaType: 'text/plain', // Specific type exists
          url: 'https://any.com', // Matches wildcard
          supportedUrls,
        }),
      ).toBe(true);
    });

    it('should return true if URL matches under wildcard for a non-specified media type', async () => {
      expect(
        isUrlSupported({
          mediaType: 'image/png', // No specific entry for this type
          url: 'https://any.com', // Matches wildcard
          supportedUrls,
        }),
      ).toBe(true);
    });

    it('should return false if URL matches neither specific nor wildcard', async () => {
      expect(
        isUrlSupported({
          mediaType: 'text/plain',
          url: 'https://other.com',
          supportedUrls,
        }),
      ).toBe(false);
    });

    it('should return false if URL does not match wildcard for a non-specified media type', async () => {
      expect(
        isUrlSupported({
          mediaType: 'image/png',
          url: 'https://other.com',
          supportedUrls,
        }),
      ).toBe(false);
    });
  });

  describe('edge cases', () => {
    it('should return true if an empty URL matches a pattern', async () => {
      expect(
        isUrlSupported({
          mediaType: 'text/plain',
          url: '',
          supportedUrls: { 'text/plain': [/.*/] }, // Matches any string, including empty
        }),
      ).toBe(true);
    });

    it('should return false if an empty URL does not match a pattern', async () => {
      expect(
        isUrlSupported({
          mediaType: 'text/plain',
          url: '',
          supportedUrls: { 'text/plain': [/https:\/\/.+/] }, // Requires non-empty string
        }),
      ).toBe(false);
    });
  });

  describe('case sensitivity', () => {
    it('should preserve case-sensitive URL paths when matching provider patterns', () => {
      const url = 'https://assets.example/Images/Photo.PNG';
      const pattern = /^https:\/\/assets\.example\/Images\/Photo\.PNG$/;

      expect(pattern.test(url)).toBe(true);
      expect(
        isUrlSupported({
          url,
          mediaType: 'image/png',
          supportedUrls: { 'image/*': [pattern] },
        }),
      ).toBe(true);
    });

    it('should be case-insensitive for media types', async () => {
      expect(
        isUrlSupported({
          mediaType: 'TEXT/PLAIN', // Uppercase
          url: 'https://example.com',
          supportedUrls: { 'text/plain': [/https:\/\/example\.com/] }, // Lowercase
        }),
      ).toBe(true);
    });

    it('should preserve case-sensitive URL query values', () => {
      expect(
        isUrlSupported({
          mediaType: 'image/png',
          url: 'https://assets.example/photo.png?token=AbC123',
          supportedUrls: {
            'image/*': [
              /^https:\/\/assets\.example\/photo\.png\?token=AbC123$/,
            ],
          },
        }),
      ).toBe(true);
    });

    it('should handle case-insensitive regex for URLs if specified', async () => {
      expect(
        isUrlSupported({
          mediaType: 'text/plain',
          url: 'https://EXAMPLE.com/path', // Uppercase domain
          supportedUrls: { 'text/plain': [/https:\/\/example\.com\/path/i] },
        }),
      ).toBe(true);
    });

    it('should be case-sensitive for URL paths unless the regex specifies otherwise', async () => {
      expect(
        isUrlSupported({
          mediaType: 'text/plain',
          url: 'https://example.com/PATH', // Uppercase path
          supportedUrls: { 'text/plain': [/https:\/\/example\.com\/path/] }, // Lowercase path in regex
        }),
      ).toBe(false);
    });
  });

  describe('wildcard subtypes in media types', () => {
    it('should return true for wildcard subtype match', async () => {
      expect(
        isUrlSupported({
          mediaType: 'image/png',
          url: 'https://example.com',
          supportedUrls: { 'image/*': [/https:\/\/example\.com/] },
        }),
      ).toBe(true);
    });

    it('should use full wildcard "*" if subtype wildcard is not matched or supported', async () => {
      expect(
        isUrlSupported({
          mediaType: 'image/png',
          url: 'https://any.com',
          supportedUrls: {
            'image/*': [/https:\/\/images\.com/], // Doesn't match URL
            '*': [/https:\/\/any\.com/], // Matches URL
          },
        }),
      ).toBe(true);
    });
  });

  describe('top-level-only media types', () => {
    it('should match a `type/*` key for a top-level-only media type', () => {
      expect(
        isUrlSupported({
          mediaType: 'image',
          url: 'https://example.com/cat.png',
          supportedUrls: { 'image/*': [/https:\/\/example\.com\/.+/] },
        }),
      ).toBe(true);
    });

    it('should match the wildcard `*` key for a top-level-only media type', () => {
      expect(
        isUrlSupported({
          mediaType: 'image',
          url: 'https://example.com',
          supportedUrls: { '*': [/https:\/\/example\.com/] },
        }),
      ).toBe(true);
    });

    it('should NOT match a specific `type/subtype` key for a top-level-only media type', () => {
      expect(
        isUrlSupported({
          mediaType: 'image',
          url: 'https://example.com/cat.png',
          supportedUrls: { 'image/png': [/https:\/\/example\.com\/.+/] },
        }),
      ).toBe(false);
    });

    it('should NOT match a different top-level `type/*` key', () => {
      expect(
        isUrlSupported({
          mediaType: 'image',
          url: 'https://example.com/audio.mp3',
          supportedUrls: { 'audio/*': [/https:\/\/example\.com\/.+/] },
        }),
      ).toBe(false);
    });
  });

  describe('empty URL arrays for a media type', () => {
    it('should return false if the specific media type has an empty URL array', async () => {
      expect(
        isUrlSupported({
          mediaType: 'text/plain',
          url: 'https://example.com',
          supportedUrls: { 'text/plain': [] },
        }),
      ).toBe(false);
    });

    it('should fall back to wildcard "*" if specific media type has empty array but wildcard matches', async () => {
      expect(
        isUrlSupported({
          mediaType: 'text/plain',
          url: 'https://any.com',
          supportedUrls: {
            'text/plain': [],
            '*': [/https:\/\/any\.com/],
          },
        }),
      ).toBe(true);
    });

    it('should return false if specific media type has empty array and wildcard does not match', async () => {
      expect(
        isUrlSupported({
          mediaType: 'text/plain',
          url: 'https://another.com',
          supportedUrls: {
            'text/plain': [],
            '*': [/https:\/\/any\.com/],
          },
        }),
      ).toBe(false);
    });
  });

  describe('stateful regular expressions', () => {
    const url = 'https://example.com/asset';

    it('returns the same result for repeated global-regexp checks', () => {
      const pattern = /https:\/\/example\.com\/asset/g;
      const supportedUrls = { 'image/*': [pattern] };

      expect(
        Array.from({ length: 4 }, () =>
          isUrlSupported({ mediaType: 'image/png', url, supportedUrls }),
        ),
      ).toEqual([true, true, true, true]);
      expect(pattern.lastIndex).toBe(0);
    });

    it('returns the same result for repeated sticky-regexp checks', () => {
      const pattern = /https:\/\/example\.com\/asset/y;
      const supportedUrls = { 'image/*': [pattern] };

      expect(
        Array.from({ length: 4 }, () =>
          isUrlSupported({ mediaType: 'image/png', url, supportedUrls }),
        ),
      ).toEqual([true, true, true, true]);
      expect(pattern.lastIndex).toBe(0);
    });

    it('does not depend on or mutate caller-owned lastIndex', () => {
      const globalPattern = /https:\/\/example\.com\/asset/g;
      const stickyPattern = /https:\/\/example\.com\/asset/y;
      globalPattern.lastIndex = 7;
      stickyPattern.lastIndex = 11;

      expect(
        isUrlSupported({
          mediaType: 'image/png',
          url,
          supportedUrls: { 'image/*': [globalPattern, stickyPattern] },
        }),
      ).toBe(true);
      expect(globalPattern.lastIndex).toBe(7);
      expect(stickyPattern.lastIndex).toBe(11);

      expect(
        isUrlSupported({
          mediaType: 'image/png',
          url,
          supportedUrls: { 'image/*': [stickyPattern] },
        }),
      ).toBe(true);
      expect(globalPattern.lastIndex).toBe(7);
      expect(stickyPattern.lastIndex).toBe(11);
    });

    it('preserves state for non-matching patterns', () => {
      const pattern = /https:\/\/other\.example\/asset/g;
      pattern.lastIndex = 5;

      expect(
        isUrlSupported({
          mediaType: 'image/png',
          url,
          supportedUrls: { 'image/*': [pattern] },
        }),
      ).toBe(false);
      expect(pattern.lastIndex).toBe(5);
    });

    it('restores caller-owned state when evaluation throws', () => {
      const pattern = /https:\/\/example\.com\/asset/g;
      pattern.lastIndex = 5;
      pattern.exec = () => {
        pattern.lastIndex = 12;
        throw new Error('test error');
      };

      expect(() =>
        isUrlSupported({
          mediaType: 'image/png',
          url,
          supportedUrls: { 'image/*': [pattern] },
        }),
      ).toThrow('test error');
      expect(pattern.lastIndex).toBe(5);
    });

    it.each([/^https:/g, /^https:/y])(
      'matches frozen %s from the start without changing lastIndex',
      pattern => {
        pattern.lastIndex = 5;
        Object.freeze(pattern);
        const supportedUrls = { 'image/*': [pattern] };

        expect(
          isUrlSupported({ mediaType: 'image/png', url, supportedUrls }),
        ).toBe(true);
        expect(
          isUrlSupported({
            mediaType: 'image/png',
            url: 'http://example.com',
            supportedUrls,
          }),
        ).toBe(false);
        expect(pattern.lastIndex).toBe(5);
      },
    );

    it.each([/^https:/g, /^https:/y])(
      'matches %s with a read-only lastIndex on an unfrozen pattern',
      pattern => {
        Object.defineProperty(pattern, 'lastIndex', {
          value: 5,
          writable: false,
        });
        const supportedUrls = { 'image/*': [pattern] };

        expect(
          isUrlSupported({ mediaType: 'image/png', url, supportedUrls }),
        ).toBe(true);
        expect(
          isUrlSupported({
            mediaType: 'image/png',
            url: 'http://example.com',
            supportedUrls,
          }),
        ).toBe(false);
        expect(pattern.lastIndex).toBe(5);
      },
    );

    it('does not match a frozen sticky pattern later in the URL', () => {
      const pattern = /example/y;
      pattern.lastIndex = 8;
      Object.freeze(pattern);
      const supportedUrls = { 'image/*': [pattern] };

      expect(
        isUrlSupported({ mediaType: 'image/png', url, supportedUrls }),
      ).toBe(false);
      expect(pattern.lastIndex).toBe(8);
    });

    it('preserves frozen non-stateful regexp behavior', () => {
      const pattern = /https:\/\/example\.com\/asset/;
      pattern.lastIndex = 5;
      Object.freeze(pattern);

      expect(
        isUrlSupported({
          mediaType: 'image/png',
          url,
          supportedUrls: { 'image/*': [pattern] },
        }),
      ).toBe(true);
      expect(pattern.lastIndex).toBe(5);
    });
  });
});
