import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isReadOnlyTool, selectReadOnlyTools } from './read-only.ts';

describe('selectReadOnlyTools', () => {
  it('keeps allowlisted read tools that the server offers', () => {
    const tools = { list_ladders: 1, get_ladder: 2, get_live: 3 };
    assert.deepEqual(selectReadOnlyTools(tools), tools);
  });

  it('drops write tools even when the server offers them', () => {
    const tools = {
      list_ladders: 1,
      create_account: 2,
      create_bot: 3,
      upload_version: 4,
      enrol_ladder: 5,
    };
    assert.deepEqual(selectReadOnlyTools(tools), { list_ladders: 1 });
  });

  it('returns an empty set when no read tool is offered', () => {
    assert.deepEqual(selectReadOnlyTools({ create_account: 1 }), {});
    assert.deepEqual(selectReadOnlyTools({}), {});
  });

  it('does not mutate the discovered tools object', () => {
    const tools = { get_rules: 1, upload_version: 2 };
    selectReadOnlyTools(tools);
    assert.deepEqual(tools, { get_rules: 1, upload_version: 2 });
  });
});

describe('isReadOnlyTool', () => {
  it('accepts only the verified public read tools', () => {
    for (const name of [
      'get_started',
      'get_rules',
      'list_ladders',
      'get_ladder',
      'get_live',
    ]) {
      assert.equal(isReadOnlyTool(name), true, name);
    }
    for (const name of ['create_account', 'upload_version', '', 'GET_LIVE']) {
      assert.equal(isReadOnlyTool(name), false, name);
    }
  });
});
