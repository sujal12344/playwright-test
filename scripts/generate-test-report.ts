/**
 * generate-test-report.ts
 *
 * Reads the Playwright JSON results file and emits a structured markdown
 * summary to stdout (and optionally writes it to test-results/report.md).
 *
 * Usage:
 *   npx ts-node scripts/generate-test-report.ts
 *   npx ts-node scripts/generate-test-report.ts --output test-results/report.md
 */

import fs from 'fs';
import path from 'path';

// ─── Types ───────────────────────────────────────────────────────────────────

interface PlaywrightResult {
  status: 'passed' | 'failed' | 'skipped' | 'timedOut' | 'interrupted';
  title: string;
  duration: number;
  error?: { message?: string };
}

interface PlaywrightSuite {
  title: string;
  file?: string;
  suites?: PlaywrightSuite[];
  specs?: PlaywrightSpec[];
}

interface PlaywrightSpec {
  title: string;
  ok: boolean;
  tests: Array<{ status: string; duration: number; results: PlaywrightResult[] }>;
}

interface PlaywrightReport {
  stats: {
    expected: number;
    unexpected: number;
    skipped: number;
    duration: number;
  };
  suites: PlaywrightSuite[];
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function collectSpecs(suite: PlaywrightSuite, parentTitle = ''): Array<{ suite: string; title: string; status: string; duration: number; error?: string }> {
  const results: ReturnType<typeof collectSpecs> = [];
  const currentTitle = parentTitle ? `${parentTitle} › ${suite.title}` : suite.title;

  for (const spec of suite.specs ?? []) {
    const test = spec.tests[0];
    const result = test?.results[0];
    results.push({
      suite: currentTitle,
      title: spec.title,
      status: test?.status ?? result?.status ?? 'unknown',
      duration: test?.duration ?? result?.duration ?? 0,
      error: result?.error?.message,
    });
  }

  for (const child of suite.suites ?? []) {
    results.push(...collectSpecs(child, currentTitle));
  }

  return results;
}

function statusIcon(status: string): string {
  switch (status) {
    case 'passed':    return '✅';
    case 'failed':
    case 'timedOut':  return '❌';
    case 'skipped':   return '⏭️';
    default:          return '❓';
  }
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const defaultResultsPath = path.join('test-results', 'results.json');
const resultsPath = process.env.PLAYWRIGHT_JSON_RESULTS ?? defaultResultsPath;

if (!fs.existsSync(resultsPath)) {
  console.warn(`[generate-test-report] Results file not found: ${resultsPath}`);
  console.warn('Writing empty report. Run: npx playwright test (config has json reporter)');
  const _date = new Date().toISOString().slice(0, 10);
  const emptyMd = [
    `# Test Run Report — ${_date}`,
    '',
    `**Generated:** ${new Date().toUTCString()}`,
    '',
    '> ⚠️ No results file found. Tests may not have run or Playwright exited before writing JSON output.',
    '',
  ].join('\n');
  const _out = path.join('test-results', `TEST-RUN-${_date}.md`);
  fs.mkdirSync(path.dirname(_out), { recursive: true });
  fs.writeFileSync(_out, emptyMd, 'utf8');
  console.log(`[generate-test-report] Empty report written to: ${_out}`);
  process.exit(0);
}

const report: PlaywrightReport = JSON.parse(fs.readFileSync(resultsPath, 'utf8'));
const allSpecs = report.suites.flatMap((s) => collectSpecs(s));

const passed  = allSpecs.filter((s) => s.status === 'passed').length;
const failed  = allSpecs.filter((s) => s.status === 'failed' || s.status === 'timedOut').length;
const skipped = allSpecs.filter((s) => s.status === 'skipped').length;
const total   = allSpecs.length;
const totalDurationMs = report.stats?.duration ?? allSpecs.reduce((sum, s) => sum + s.duration, 0);

// Default output filename matches the checklist: test-results/TEST-RUN-{date}.md
const date = new Date().toISOString().slice(0, 10);

const lines: string[] = [
  `# Test Run Report — ${date}`,
  '',
  `**Generated:** ${new Date().toUTCString()}`,
  '',
  '## Summary',
  '',
  `| Metric | Value |`,
  `|--------|-------|`,
  `| Total  | ${total} |`,
  `| ✅ Passed  | ${passed} |`,
  `| ❌ Failed  | ${failed} |`,
  `| ⏭️ Skipped | ${skipped} |`,
  `| ⏱ Duration | ${formatDuration(totalDurationMs)} |`,
  '',
  '## Results by Journey Group',
  '',
];

// Group by top-level suite title (journey group letter)
const grouped = new Map<string, typeof allSpecs>();
for (const spec of allSpecs) {
  const group = spec.suite.split(' › ')[0] || 'Unknown';
  if (!grouped.has(group)) grouped.set(group, []);
  grouped.get(group)!.push(spec);
}

for (const [group, specs] of grouped) {
  lines.push(`### ${group}`, '');
  lines.push('| Status | Test | Duration |');
  lines.push('|--------|------|----------|');
  for (const s of specs) {
    const icon = statusIcon(s.status);
    const title = s.title.replace(/\|/g, '\\|');
    lines.push(`| ${icon} | ${title} | ${formatDuration(s.duration)} |`);
  }
  lines.push('');
}

// Failures section
const failures = allSpecs.filter((s) => s.status === 'failed' || s.status === 'timedOut');
if (failures.length > 0) {
  lines.push('## Failures', '');
  for (const f of failures) {
    lines.push(`### ❌ ${f.title}`, '');
    lines.push(`**Suite:** ${f.suite}`, '');
    if (f.error) {
      lines.push('```', f.error.slice(0, 800), '```', '');
    }
  }
}

const markdown = lines.join('\n');

// Write to file if --output flag present, otherwise print to stdout
const outputArg = process.argv.find((a) => a.startsWith('--output='))?.split('=')[1]
  ?? (process.argv.includes('--output') ? process.argv[process.argv.indexOf('--output') + 1] : null)
  ?? path.join('test-results', `TEST-RUN-${date}.md`);

if (outputArg) {
  fs.mkdirSync(path.dirname(outputArg), { recursive: true });
  fs.writeFileSync(outputArg, markdown, 'utf8');
  console.log(`[generate-test-report] Report written to: ${outputArg}`);
}

process.exit(failed > 0 ? 1 : 0);
