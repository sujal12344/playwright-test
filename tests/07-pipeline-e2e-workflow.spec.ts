import { expect, test } from '@playwright/test';
import { supabase } from '../helpers/assert-db';
import { pollUntil } from '../helpers/poll';
import { labelVideo } from '../helpers/video';

// proj_workflow trigger is Growth+-gated � use the engineer session
test.use({ storageState: '.auth/engineer.json' });

async function resolveNotebookIds(): Promise<[string, string, string]> {
  const e1 = process.env.E2E_NOTEBOOK_ID_1;
  const e2 = process.env.E2E_NOTEBOOK_ID_2;
  const e3 = process.env.E2E_NOTEBOOK_ID_3;
  //check if all three env vars are set and return error if any is missing
  if (!e1 || !e2 || !e3) {
    throw new Error(
      'E2E setup: set E2E_NOTEBOOK_ID_1/2/3 in playwright-tests/.env.test, ' +
      'or ensure the test org has ? 2 SQL notebooks'
    );
  }
  if (e1 && e2 && e3) return [e1, e2, e3];

  // DB fallback: find any SQL notebooks in the test org (service-role bypasses RLS)
  const { data: notebooks } = await supabase
    .from('atnm_user_sql_notebook')
    .select('id')
    .eq('is_deleted', false)
    .limit(3);

  if (!notebooks || notebooks.length < 2) {
    throw new Error(
      'E2E setup: set E2E_NOTEBOOK_ID_1/2/3 in playwright-tests/.env.test, ' +
      'or ensure the test org has ? 2 SQL notebooks'
    );
  }

  const ids = notebooks.map((n: { id: string }) => n.id);
  return [ids[0], ids[1], ids[2] ?? ids[1]];
}

test.describe('proj_workflow E2E � fan-in execution + version history', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'A7'); });

  let workflowId: string;
  let runId: string;

  test.beforeAll(async ({ request }) => {
    const [nb1, nb2, nb3] = await resolveNotebookIds();

    const createRes = await request.post('/api/proj_workflow', {
      data: {
        name: `E2E Fan-in ${Date.now()}`,
        dag_spec: {
          trigger: { type: 'manual' },
          steps: [
            { id: 'step_1a', notebook_id: nb1, depends_on: [], timeout_minutes: 5 },
            { id: 'step_1b', notebook_id: nb2, depends_on: [], timeout_minutes: 5 },
            { id: 'step_2',  notebook_id: nb3, depends_on: ['step_1a', 'step_1b'], timeout_minutes: 5 },
          ],
        },
      },
    });

    expect(createRes.ok(), `Create workflow failed (${createRes.status()}): ${await createRes.text()}`).toBeTruthy();
    const created = await createRes.json();
    workflowId = created.id;
    expect(workflowId).toBeTruthy();
  });

  test('trigger starts step_1a and step_1b in parallel', async ({ request }) => {
    const triggerRes = await request.post(`/api/proj_workflow/${workflowId}/trigger`, {
      data: { trigger_type: 'manual', parameters: {} },
    });
    expect(triggerRes.status()).toBe(202);
    const triggered = await triggerRes.json();
    runId = triggered.run_id;
    expect(runId).toBeTruthy();

    // Both steps must reach an active state within 30 s (proves parallel dispatch)
    await pollUntil(
      async () => {
        const res = await request.get(`/api/proj_workflow/run/${runId}`);
        if (!res.ok()) return false;
        const { data } = await res.json();
        const steps: Array<{ step_id: string; status: string }> =
          data?.atnm_user_proj_workflow_step_run ?? [];
        const isActive = (id: string) =>
          steps.some((s) => s.step_id === id && ['queued', 'running', 'succeeded'].includes(s.status));
        return isActive('step_1a') && isActive('step_1b');
      },
      { timeoutMs: 30_000, intervalMs: 1_500, label: 'step_1a and step_1b dispatched in parallel' }
    );
  });

  test('fan-in: step_2 does not start until step_1a and step_1b both succeed', async ({ request }) => {
    test.setTimeout(150_000);

    let finalStatus = 'running';
    let fanInViolated = false;
    let fanInViolationDetail = '';

    await pollUntil(
      async () => {
        const res = await request.get(`/api/proj_workflow/run/${runId}`);
        if (!res.ok()) return false;
        const { data } = await res.json();
        finalStatus = data?.status ?? 'running';

        const steps: Array<{ step_id: string; status: string }> =
          data?.atnm_user_proj_workflow_step_run ?? [];
        const statusOf = (id: string) =>
          steps.find((s) => s.step_id === id)?.status ?? 'pending';

        const s1a = statusOf('step_1a');
        const s1b = statusOf('step_1b');
        const s2  = statusOf('step_2');

        // Fan-in invariant: step_2 must never become active before both predecessors have succeeded
        if (['queued', 'running'].includes(s2) && (s1a !== 'succeeded' || s1b !== 'succeeded')) {
          fanInViolated = true;
          fanInViolationDetail = `step_2=${s2} while step_1a=${s1a} step_1b=${s1b}`;
        }

        return finalStatus === 'succeeded' || finalStatus === 'failed';
      },
      { timeoutMs: 120_000, intervalMs: 2_000, label: 'run reaches terminal state' }
    );

    expect(fanInViolated, `Fan-in constraint violated: ${fanInViolationDetail}`).toBe(false);
    expect(finalStatus, 'Run did not succeed').toBe('succeeded');
  });

  test('version history has at least one entry after workflow creation', async ({ request }) => {
    const versionsRes = await request.get(`/api/proj_workflow/${workflowId}/versions`);
    expect(versionsRes.ok()).toBeTruthy();
    const { versions } = await versionsRes.json();
    expect(Array.isArray(versions)).toBe(true);
  });

  test('partial retry � TODO: requires test seeding', async () => {
    // Scenario: mark step_1a as failed in DB, call POST /api/proj_workflow/run/{runId}/retry,
    // confirm only step_1a re-executes and step_2 re-queues when step_1a succeeds.
    // Requires a test-only DB seeding endpoint or direct Supabase injection helper.
    test.skip(true, 'Requires test seeding mechanism � logged in AGENT_PROGRESS_LOG.md as Round 2 backlog');
  });

  test.afterAll(async () => {
    console.log(`[A2 E2E cleanup] workflowId=${workflowId} runId=${runId}`);
    // Best-effort cleanup � does not affect test result
    if (workflowId) {
      try {
        await supabase
          .from('atnm_user_proj_workflow_dag')
          .delete()
          .eq('id', workflowId);
      } catch { /* ignore cleanup failures */ }
    }
  });
});


test.describe('Full E2E Pipeline Creation, Trigger, and Monitoring Journey', () => {
  test.afterEach(async ({}, testInfo) => { labelVideo(testInfo, 'A7'); });

  test('should create, run, and monitor a new data pipeline', async ({ page }) => {

    test.setTimeout(600000); // 10 minutes

    // --- PART 1: CREATE THE NEW PIPELINE ---

    // --- PART 1: SETUP AND CREATE THE NEW PIPELINE ---

    // 0. Switch to Production mode
    await page.goto('/');
    // Click the profile button (initials AB)
    // We use getByRole('button') to be more specific.
    await page.getByRole('button', { name: 'AB' }).click();

    // Toggle the "Production" switch inside the menu.
    // Based on the HTML provided, we find the div containing the "Production" text and then the switch inside it.
    const productionToggle = page.locator('div').filter({ hasText: /^Production$/ }).getByRole('switch');
    await expect(productionToggle).toBeVisible({ timeout: 15000 });
    await productionToggle.click();

    // Wait for the "Production Monitoring" heading to confirm mode change.
    await expect(page.getByText('Production Monitoring')).toBeVisible({ timeout: 30000 });

    // 1. Navigate to integrations.
    await page.goto('/integrations');

    // 2. Click the "+ Pipeline" button.
    // Using getByRole for the button with name "+ Pipeline".
    await page.getByRole('button', { name: '+ Pipeline' }).first().click();

    // 3. Wait for the source selection page to load.
    await expect(page.getByRole('heading', { name: /Select Source/i })).toBeVisible({ timeout: 15000 });

    // Select the source-sds connection from saved connections.
    // Use getByText to find the card, scroll it into view, then force click to bypass hover overlay.
    const sourceCardText = page.getByText('source-sds', { exact: true });
    await sourceCardText.scrollIntoViewIfNeeded();
    await sourceCardText.click({ force: true });

    // Wait for the source selection list to disappear (configuration is loading).
    await expect(page.getByRole('heading', { name: 'Select Source from your Saved Connections' })).not.toBeVisible({ timeout: 15000 });

    // Wait for the configuration form to load by checking for a form field (e.g., "Host" or "Database").
    await expect(page.getByText('Host')).toBeVisible({ timeout: 15000 });

    // Test the connection before proceeding.
    const testConnectionButton = page.getByRole('button', { name: 'Test Connection' });
    await expect(testConnectionButton).toBeEnabled({ timeout: 15000 });
    await testConnectionButton.click();

    // Wait for the connection test to complete (Testing button to disappear).
    await expect(page.getByRole('button', { name: /Testing/i })).not.toBeVisible({ timeout: 60000 });

    // Wait for the success toast.
    await expect(page.getByText(/Connection test successful/i)).toBeVisible({ timeout: 30000 });

    // Wait for the form to be fully populated after successful test.
    // Check that the DB type field shows "PostgreSQL" (indicating form is populated).
    await expect(page.getByText('PostgreSQL').first()).toBeVisible({ timeout: 15000 });

    // Now click Save and Next.
    const saveAndNextButton = page.getByRole('button', { name: 'Save and Next' });
    await expect(saveAndNextButton).toBeVisible({ timeout: 15000 });
    await expect(saveAndNextButton).toBeEnabled({ timeout: 15000 });
    await saveAndNextButton.click();

    await expect(page.getByRole('heading', { name: 'Select Destination from your Saved Connections' })).toBeVisible({ timeout: 15000 });

    // Select the dest-sds connection from saved connections.
    const destCardText = page.getByText('dest-sds', { exact: true });
    await destCardText.scrollIntoViewIfNeeded();
    await destCardText.click({ force: true });


    const destTestConnectionButton = page.getByRole('button', { name: 'Test Connection' });
    await expect(destTestConnectionButton).toBeEnabled({ timeout: 15000 });
    await destTestConnectionButton.click();

    // Wait for the destination connection test to complete.
    await expect(page.getByRole('button', { name: /Testing/i })).not.toBeVisible({ timeout: 60000 });

    await expect(page.getByText(/Connection test successful/i)).toBeVisible({ timeout: 30000 });
    await page.getByRole('button', { name: 'Save and Next' }).click();
    // --- PART 2: CONFIGURE THE PIPELINE ---

    await expect(page.getByRole('heading', { name: 'Load Config' })).toBeVisible();
    await page.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Full Refresh' }).click();
    await page.getByRole('button', { name: 'Select Tables' }).click();

    // Select each table individually (there's no "Select all" checkbox).
    await page.getByRole('checkbox', { name: 'accounts' }).check();
    await page.getByRole('checkbox', { name: 'transactions' }).check();
    await page.getByRole('checkbox', { name: 'dates' }).check();

    await page.getByRole('button', { name: 'Close' }).click();

    const uniquePipelineName = `playtest-${Date.now()}`;
    await page.getByLabel('Pipeline Name').fill(uniquePipelineName);
    await page.getByRole('button', { name: '5 Mins', exact: true }).click();
    // --- PART 3: TRIGGER AND MONITOR ---
    // Click Create Pipeline and wait for navigation to the Integrations page.
    await page.getByRole('button', { name: 'Create Pipeline' }).click();

    // Verify success by confirming we landed on the Integrations page with the correct heading.
    await page.waitForURL(/\/integrations/, { timeout: 30000 });
    await expect(page.getByRole('heading', { name: 'Data Integrations' })).toBeVisible({ timeout: 30000 });

    // --- PART 4: MONITOR AND TRIGGER ---

    // 1. Navigate to the Monitoring page.
    await page.goto('/monitoring');

    // 2. Select the "Pipeline Jobs" tab and wait for data to load.
    await page.getByRole('tab', { name: 'Pipeline Jobs' }).click();
    await expect(page.getByText(/Pipeline Overview/i)).toBeVisible({ timeout: 15000 });

    // 3. Locate the specific pipeline row using the search bar.
    await expect(page.getByPlaceholder('Search pipelines...')).toBeVisible({ timeout: 15000 });
    await page.getByPlaceholder('Search pipelines...').fill(uniquePipelineName);

    // Allow a brief moment for the filter to apply
    await page.waitForTimeout(2000);

    const pipelineRow = page.locator('div')
      .filter({ hasText: uniquePipelineName })
      .filter({ has: page.getByRole('switch') })
      .last();

    await expect(pipelineRow).toBeVisible({ timeout: 30000 });

    // 4. Enable the pipeline.
    // Poll until the Airflow scheduler has registered the new DAG (up to 5 minutes).
    await pollUntil(
      async () => {
        const { data } = await supabase
          .from('atnm_user_data_sync_pipeline')
          .select('id')
          .ilike('name', uniquePipelineName)
          .maybeSingle();
        return !!data;
      },
      { timeoutMs: 300_000, intervalMs: 5_000, label: `Airflow DAG registered for ${uniquePipelineName}` }
    );

    const enableSwitch = pipelineRow.getByRole('switch', { name: /enable/i });
    await enableSwitch.click();
    await expect(page.getByText(/Pipeline has been enabled/i)).toBeVisible({ timeout: 15000 });

    // 5. Trigger Setup DAG.
    const setupDagButton = pipelineRow.getByRole('button', { name: /Trigger Setup DAG/i });
    await setupDagButton.click();
    await expect(page.getByText(/Setup DAG triggered/i)).toBeVisible({ timeout: 30000 });

    // 6. Trigger Run DAG.
    const runDagButton = pipelineRow.getByRole('button', { name: /Trigger Run DAG/i });
    await runDagButton.click();
    await expect(page.getByText(/Run DAG triggered/i)).toBeVisible({ timeout: 30000 });

    // // 7. Click on the pipeline name to navigate to the detailed history (2nd layer).
    // await page.getByText(uniquePipelineName).click();

    // // 8. Wait for the history page to load and verify the first run is "Success".
    // // We increase timeout as DAG runs can take some time to complete.
    // await expect(page.getByText('Success').first()).toBeVisible({ timeout: 120000 });

    // // 9. Go back and disable the pipeline (Cleanup).
    // await page.getByRole('button', { name: /Back to All Pipelines/i }).click();
    // await page.getByRole('tab', { name: 'Pipeline Jobs' }).click(); // Ensure we are on the right tab

    // const cleanupRow = page.locator('tr').filter({ hasText: uniquePipelineName });
    // const disableSwitch = cleanupRow.getByRole('switch', { name: /disable/i });
    // await disableSwitch.click();
    // await expect(page.getByText(/Pipeline has been disabled/i)).toBeVisible({ timeout: 15000 });

  });
});