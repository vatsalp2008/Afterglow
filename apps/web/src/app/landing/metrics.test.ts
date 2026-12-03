import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { METRICS } from './metrics';

const readme = readFileSync(new URL('../../../../../README.md', import.meta.url), 'utf8');
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The landing page and the README show the same measured results; this keeps them in step.
describe('the measured numbers', () => {
  it.each(METRICS.map((m) => [m.name, m] as const))('README quotes %s as the landing page does', (_, m) => {
    expect(readme).toMatch(new RegExp(`\\|\\s*${escape(m.name)}\\s*\\|\\s*${escape(m.result)}\\s*\\|`));
  });
});
