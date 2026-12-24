import { describe, expect, it } from 'vitest';
import { createDomainFilter, normalizeDomains } from './domain-filter';

describe('domain filter', () => {
  it('strips trailing dots from configured domains and URL hostnames', () => {
    expect(
      normalizeDomains({
        parameter: 'allowedDomains',
        domains: ['Example.COM..'],
      }),
    ).toEqual(['example.com']);

    const allowedFilter = createDomainFilter({
      allowedDomains: ['example.com'],
      blockedDomains: undefined,
    });
    expect(allowedFilter(new URL('https://docs.example.com../'))).toBe(true);
    expect(allowedFilter(new URL('https://example.org./'))).toBe(false);

    const blockedFilter = createDomainFilter({
      allowedDomains: undefined,
      blockedDomains: ['example.com'],
    });
    expect(blockedFilter(new URL('https://www.example.com../'))).toBe(false);
  });

  // Regression: trailing-dot normalization with /\.+$/ was quadratic on long
  // runs of dots inside a hostname, blocking the event loop.
  it('normalizes a hostname with a long dot run in linear time', () => {
    const filter = createDomainFilter({
      allowedDomains: undefined,
      blockedDomains: ['blocked.example'],
    });
    const url = new URL(`https://host${'.'.repeat(100_000)}example.com/`);

    const start = performance.now();
    expect(filter(url)).toBe(true);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
