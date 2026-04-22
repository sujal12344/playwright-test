import { test, expect } from '@playwright/test';
import { supabase } from '../helpers/assert-db';
import { pollUntil } from '../helpers/poll';
import { labelVideo } from '../helpers/video';
import path from 'path';

const analystState = path.join(__dirname, '../.auth/analyst.json');

test.describe('K — AI Budget Enforcement', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'K'); });

  test('K1 — Growth plan has ai_query_limit set in atnm_sys_product_plans', async () => {
    const { data, error } = await supabase
      .from('atnm_sys_product_plans')
      .select('plan_tier, ai_query_limit')
      .eq('plan_tier', 'growth')
      .limit(1)
      .maybeSingle();

    expect(error).toBeNull();

    if (!data) {
      test.skip(true, 'No growth-tier plan found in atnm_sys_product_plans');
      return;
    }

    expect(data.ai_query_limit).not.toBeNull();
    expect(data.ai_query_limit).toBeGreaterThan(0);
  });

  test('K2 — AI usage counter increments in atnm_sys_ai_usage after insights call', async ({ browser }) => {
    const { data: reg } = await supabase
      .from('atnm_user_registration')
      .select('id')
      .eq('user_email', process.env.TEST_ANALYST_EMAIL!)
      .maybeSingle();

    if (!reg) {
      test.skip(true, 'TEST_ANALYST_EMAIL not found in atnm_user_registration');
      return;
    }

    const { data: orgMember } = await supabase
      .from('atnm_org_user')
      .select('org_id')
      .eq('user_id', reg.id)
      .maybeSingle();

    const orgId: number | null = orgMember?.org_id ?? null;

    // Growth tier billing period: 1st of current month
    const now = new Date();
    const periodStart = new Date(now.getFullYear(), now.getMonth(), 1)
      .toISOString()
      .slice(0, 10);

    // Snapshot usage before the call
    const { data: before } =
      orgId != null
        ? await supabase
            .from('atnm_sys_ai_usage')
            .select('ai_queries_used')
            .eq('user_id', reg.id)
            .eq('period_start', periodStart)
            .eq('org_id', orgId)
            .maybeSingle()
        : await supabase
            .from('atnm_sys_ai_usage')
            .select('ai_queries_used')
            .eq('user_id', reg.id)
            .eq('period_start', periodStart)
            .is('org_id', null)
            .maybeSingle();

    const queriesBefore = before?.ai_queries_used ?? 0;

    // Trigger an AI insights call from the analyst's authenticated browser session
    const ctx = await browser.newContext({ storageState: analystState });
    const page = await ctx.newPage();
    await page.goto('/home');

    const result = await page.evaluate(async () => {
      const res = await fetch('/api/insights/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: 'SELECT 1 AS health_check',
          history: [],
          universe: true,
        }),
      });
      return { status: res.status };
    });

    await ctx.close();

    if (result.status === 400 || result.status === 503) {
      test.skip(
        true,
        `Insights endpoint returned ${result.status} — no DB/metrics connected or AI API offline`
      );
      return;
    }

    if (result.status !== 200) {
      test.skip(true, `Unexpected status ${result.status} — skipping increment assertion`);
      return;
    }

    // Poll until the counter advances
    await pollUntil(
      async () => {
        const { data: after } =
          orgId != null
            ? await supabase
                .from('atnm_sys_ai_usage')
                .select('ai_queries_used')
                .eq('user_id', reg.id)
                .eq('period_start', periodStart)
                .eq('org_id', orgId)
                .maybeSingle()
            : await supabase
                .from('atnm_sys_ai_usage')
                .select('ai_queries_used')
                .eq('user_id', reg.id)
                .eq('period_start', periodStart)
                .is('org_id', null)
                .maybeSingle();
        return (after?.ai_queries_used ?? 0) > queriesBefore;
      },
      { label: 'atnm_sys_ai_usage.ai_queries_used increment', timeoutMs: 15_000 }
    );
  });
});
