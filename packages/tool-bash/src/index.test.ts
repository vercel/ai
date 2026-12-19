import { describe, expect, it } from 'vitest';
import { createBashTool, experimental_createBashTool } from './index';

describe('exports', () => {
  it('keeps experimental_createBashTool as a deprecated alias of createBashTool', () => {
    expect(experimental_createBashTool).toBe(createBashTool);
  });
});
