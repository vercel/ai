import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

// Vercel CI runs each Node.js version on a fresh Ubuntu machine.
if (
  (process.env.CI === 'true' || process.env.CI === '1') &&
  process.platform === 'linux' &&
  !existsSync('/usr/bin/bwrap')
) {
  const apt = (...args) => {
    if (process.getuid() === 0) {
      execFileSync('apt-get', args, { stdio: 'inherit' });
    } else {
      execFileSync('sudo', ['apt-get', ...args], { stdio: 'inherit' });
    }
  };

  apt('update');
  apt('install', '-y', '--no-install-recommends', 'bubblewrap');
}
