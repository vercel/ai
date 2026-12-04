import { describe, expect, test, vi } from 'vitest';
import { listMcpToolsBounded } from './list-mcp-tools-bounded';

describe('listMcpToolsBounded', () => {
  test('collects tools across multiple pages until nextCursor is absent', async () => {
    const listPage = vi
      .fn()
      .mockResolvedValueOnce({
        tools: [{ name: 'a' }],
        nextCursor: 'p2',
      })
      .mockResolvedValueOnce({
        tools: [{ name: 'b' }, { name: 'c' }],
        nextCursor: undefined,
      });

    const tools = await listMcpToolsBounded({
      serverName: 'remote',
      listPage,
    });

    expect(tools).toEqual([{ name: 'a' }, { name: 'b' }, { name: 'c' }]);
    expect(listPage).toHaveBeenNthCalledWith(1, {});
    expect(listPage).toHaveBeenNthCalledWith(2, { cursor: 'p2' });
  });

  test('rejects repeated pagination cursors', async () => {
    const listPage = vi
      .fn()
      .mockResolvedValueOnce({ tools: [{ name: 'a' }], nextCursor: 'loop' })
      .mockResolvedValueOnce({ tools: [{ name: 'b' }], nextCursor: 'loop' });

    await expect(
      listMcpToolsBounded({
        serverName: 'loopy',
        listPage,
      }),
    ).rejects.toThrow('repeated pagination cursor');
  });

  test('enforces maxPages, maxTools, and maxCatalogBytes', async () => {
    let pageIndex = 0;
    await expect(
      listMcpToolsBounded({
        serverName: 'many-pages',
        maxPages: 2,
        listPage: async () => ({
          tools: [],
          nextCursor: `c${++pageIndex}`,
        }),
      }),
    ).rejects.toThrow('maximum of 2 tool discovery pages');

    await expect(
      listMcpToolsBounded({
        serverName: 'many-tools',
        maxTools: 2,
        listPage: async () => ({
          tools: [{ name: 'a' }, { name: 'b' }, { name: 'c' }],
        }),
      }),
    ).rejects.toThrow('maximum of 2 discovered tools');

    await expect(
      listMcpToolsBounded({
        serverName: 'huge-catalog',
        maxCatalogBytes: 32,
        listPage: async () => ({
          tools: [{ name: 'big', description: 'x'.repeat(100) }],
        }),
      }),
    ).rejects.toThrow('maximum catalog size of 32 bytes');
  });
});
