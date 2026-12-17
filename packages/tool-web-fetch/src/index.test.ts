import { describe, expect, it } from 'vitest';
import { createWebFetchTool, experimental_createWebFetchTool } from './index';

describe('exports', () => {
  it('keeps experimental_createWebFetchTool as a deprecated alias of createWebFetchTool', () => {
    expect(experimental_createWebFetchTool).toBe(createWebFetchTool);
  });
});
