import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { isWriteProtectedPath } from '@ai-sdk/harness/bridge';
import { isSandboxWriteProtectedPath } from '@ai-sdk/harness/utils';
import type { Experimental_SandboxSession } from '@ai-sdk/provider-utils';

const exec = promisify(execFile);
const protectedPaths = ['.agents/skills', '.claude', '.mcp.json'];

async function main() {
  // Keep all temporary filesystem activity inside the repository.
  const workDir = await realpath(
    await mkdtemp(
      fileURLToPath(new URL('./issue-25699-work-', import.meta.url)),
    ),
  );
  const shellFailures: string[] = [];
  const sandbox = {
    async run({ command }: { command: string }) {
      try {
        const result = await exec('bash', ['-c', command], {
          maxBuffer: 16 * 1024 * 1024,
        });
        return { exitCode: 0, ...result };
      } catch (error) {
        shellFailures.push(String(error));
        throw error;
      }
    },
  } as unknown as Experimental_SandboxSession;
  const falsePositives: string[] = [];

  async function check(
    name: string,
    expected: boolean,
    entries = protectedPaths,
    scenario = 'all protected entries missing',
  ) {
    const bridge = await isWriteProtectedPath({
      workDir,
      paths: [name],
      writeProtectedPaths: entries,
    });
    const host = await isSandboxWriteProtectedPath({
      sandbox,
      workDir,
      paths: [path.join(workDir, name)],
      writeProtectedPaths: entries,
    });
    assert.deepEqual(shellFailures, [], 'Local sandbox execution must succeed');
    console.log(
      `${scenario} | ${JSON.stringify(name)} | expected=${expected} | bridge=${bridge} | sandbox=${host}`,
    );
    if (expected) {
      assert.equal(bridge, true, `Protected bridge control: ${name}`);
      assert.equal(host, true, `Protected sandbox control: ${name}`);
    } else if (bridge || host) {
      falsePositives.push(`${scenario}: ${name}`);
    }
  }

  try {
    await writeFile(path.join(workDir, 'naïve-existing.md'), 'notes\n');
    const cases: Array<[string, boolean]> = [
      ['résumé.md', false],
      ['新文件.txt', false],
      ['café/notes.md', false],
      ['naïve-existing.md', false],
      ['resume.md', false],
      ['docs/résumé.md', false],
      ['.claude/settings.json', true],
      ['.CLAUDE/settings.json', true],
      ['.mcp.json', true],
      ['.agents/s\u212Aills/new/SKILL.md', true],
      ['.cla\u200Cude/settings.json', true],
    ];
    for (const [name, expected] of cases) {
      await check(name, expected);
    }

    // Preserve the report's security requirements, not just its false positives.
    await check('.agentſ/skills/new/SKILL.md', true);
    await check('conﬁg.json', true, ['config.json']);
    await check('．ｃｌａｕｄｅ/settings.json', true);
    await check('STRASSE', true, ['Straße']);
    await check('\u10D0/file', true, ['\u10A0']);

    // Distinct existing identities can disambiguate names; removing just one
    // protected entry must not make an unrelated existing file protected.
    await mkdir(path.join(workDir, '.agents/skills'), { recursive: true });
    await mkdir(path.join(workDir, '.claude'));
    await writeFile(path.join(workDir, '.mcp.json'), '{}\n');
    await check(
      'naïve-existing.md',
      false,
      protectedPaths,
      'all protected entries exist',
    );
    await check(
      'résumé.md',
      false,
      protectedPaths,
      'all protected entries exist, target missing',
    );
    await rm(path.join(workDir, '.mcp.json'));
    await check(
      'naïve-existing.md',
      false,
      protectedPaths,
      'only .mcp.json missing',
    );

    assert.equal(
      falsePositives.length,
      0,
      `BUG #25699: unrelated Unicode writes require approval: ${falsePositives.join('; ')}`,
    );
    console.log(
      'PASS: unrelated writes are unprotected; protected aliases remain protected',
    );
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
