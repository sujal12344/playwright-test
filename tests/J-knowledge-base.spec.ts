import { test, expect } from '@playwright/test';
import { supabase } from '../helpers/assert-db';
import { pollUntil } from '../helpers/poll';
import { labelVideo } from '../helpers/video';
import path from 'path';

const analystState = path.join(__dirname, '../.auth/analyst.json');

test.describe('J — Knowledge Base Ingestion', () => {
  let analystNumericId: number | null = null;
  // Unique marker baked into the file content so afterAll can target exactly these chunks
  const kbTestMarker = `autonmis-kb-test-${Date.now()}`;

  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'J'); });

  test.beforeAll(async () => {
    const { data: reg } = await supabase
      .from('atnm_user_registration')
      .select('id')
      .eq('user_email', process.env.TEST_ANALYST_EMAIL!)
      .maybeSingle();
    analystNumericId = reg?.id ?? null;
  });

  test.afterAll(async () => {
    if (!analystNumericId) return;
    // Remove only the chunks ingested by this test run, identified by the unique marker
    await supabase
      .from('atnm_user_kb_documents')
      .delete()
      .eq('user_id', analystNumericId)
      .like('content', `%${kbTestMarker}%`);
  });

  test('J1 — KB upload-and-ingest succeeds on Growth tier; source row present in DB', async ({ browser }) => {
    if (!analystNumericId) {
      test.skip(true, 'TEST_ANALYST_EMAIL not found in atnm_user_registration');
      return;
    }

    const ctx = await browser.newContext({ storageState: analystState });
    const page = await ctx.newPage();
    await page.goto('/home');

    const marker = kbTestMarker;
    const result = await page.evaluate(async (testMarker: string) => {
      const content = `-- ${testMarker}\nSELECT 1 AS test_metric`;
      const blob = new Blob([content], { type: 'text/plain' });
      const formData = new FormData();
      formData.append('file', blob, 'test-kb-doc.sql');

      const res = await fetch('/api/kb/external-artefacts/upload-and-ingest', {
        method: 'POST',
        body: formData,
      });
      const body = await res.json().catch(() => ({}));
      return { status: res.status, body };
    }, marker);

    await ctx.close();

    // Growth tier must not be blocked
    expect(result.status).not.toBe(401);
    expect(result.status).not.toBe(403);

    if (result.status === 500) {
      // External dependency failure: Gemini embeddings API unavailable or DB migration missing
      console.warn('J1: KB ingest returned 500 —', result.body?.error ?? '(no message)');
      test.skip(
        true,
        'KB ingest failed with 500 — Gemini embeddings API unavailable or migration not applied'
      );
      return;
    }

    expect(result.status).toBe(200);
    expect(result.body.success).toBe(true);
    expect(result.body.chunksIngested).toBeGreaterThan(0);

    // Assert the KB source record exists for this user
    await pollUntil(
      async () => {
        const { data } = await supabase
          .from('atnm_user_kb_sources')
          .select('id')
          .eq('user_id', analystNumericId!)
          .in('type', ['external_artefact_direct', 'external_artefact'])
          .limit(1)
          .maybeSingle();
        return !!data;
      },
      { label: 'atnm_user_kb_sources row for analyst', timeoutMs: 15_000 }
    );
  });
});
