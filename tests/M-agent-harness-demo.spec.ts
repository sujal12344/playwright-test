/**
 * M — Agentic Harness End-to-End Demo
 *
 * Simulates an external agent (Claude, GPT-4, or any HTTP client) calling
 * the Autonmis agent harness using ONLY bearer token authentication.
 * No browser session is used in the API call chain — this proves external
 * agent readiness.
 *
 * Flow:
 *   M1.  Generate an API key (browser session — one-time setup)
 *   M2.  Start an agent session (bearer token)
 *   M3.  Discover org context (bearer token)
 *   M4.  Validate notebook SQL (bearer token)
 *   M5.  Read notebook via agent GET (bearer token)
 *   M6.  Update notebook content + verify version snapshot (bearer token)
 *   M7.  Create workflow DAG with 3 steps: step_a, step_b (parallel), step_c (fan-in)
 *   M8.  Trigger workflow run (bearer token)
 *   M9.  Poll until run reaches terminal state + assert fan-in invariant
 *   M10. Verify run in agent run history (bearer token)
 *   M11. Pipeline health reflects successful run (bearer token)
 *   M12. Complete agent session (bearer token)
 *   M13. Audit log captured key agent actions
 *   M14. Revoke API key and confirm rejection
 *
 * Video: recorded automatically. Output: test-results/M-agent-harness-demo-<date>.webm
 */

import { test, expect, request as playwrightRequest } from '@playwright/test'
import {
  seedTestNotebook,
  teardownNotebook,
  teardownWorkflow,
  teardownAgentSession,
  teardownApiKey,
  TEST_ORG_ID,
} from '../helpers/seed'
import { createClient } from '@supabase/supabase-js'

const BASE_URL = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '')
const SUPABASE_URL = process.env.SUPABASE_URL!
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!

// Shared state across tests (set in earlier steps, consumed by later steps)
let apiKey: string
let apiKeyId: string
let sessionId: string
let notebookId1: string
let notebookId2: string
let notebookId3: string
let workflowId: string
let runId: string

// ── Helper: make an authenticated agent API call via bearer token ─────────────
async function agentRequest(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: Record<string, unknown>
): Promise<{ status: number; data: unknown }> {
  const ctx = await playwrightRequest.newContext({
    baseURL: BASE_URL,
    extraHTTPHeaders: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
  })

  const options: Parameters<typeof ctx.fetch>[1] = { method }
  if (body) options.data = JSON.stringify(body)

  const resp = await ctx.fetch(path, options)
  const data = await resp.json().catch(() => ({}))
  await ctx.dispose()
  return { status: resp.status(), data }
}

// ── Setup: seed test notebooks directly into the DB ───────────────────────────
test.beforeAll(async () => {
  notebookId1 = await seedTestNotebook('M-Demo Notebook A (parallel)')
  notebookId2 = await seedTestNotebook('M-Demo Notebook B (parallel)')
  notebookId3 = await seedTestNotebook('M-Demo Notebook C (fan-in gate)')
  console.log(`Seeded notebooks: ${notebookId1}, ${notebookId2}, ${notebookId3}`)
})

// ── Teardown: best-effort cleanup ──────────────────────────────────────────────
test.afterAll(async () => {
  if (workflowId) await teardownWorkflow(workflowId).catch(() => {})
  if (sessionId) await teardownAgentSession(sessionId).catch(() => {})
  if (apiKeyId) await teardownApiKey(apiKeyId).catch(() => {})
  await teardownNotebook(notebookId1).catch(() => {})
  await teardownNotebook(notebookId2).catch(() => {})
  await teardownNotebook(notebookId3).catch(() => {})
})

// ═══════════════════════════════════════════════════════════════════════════════
// M1 — Generate API key (requires browser session)
// ═══════════════════════════════════════════════════════════════════════════════
test('M1 — generate API key via browser session', async ({ page }) => {
  await page.goto('/')
  await page.waitForURL(url => !url.pathname.match(/^\/(login|auth|sign-?in)?$/), { timeout: 30_000 })

  const response = await page.evaluate(async () => {
    const res = await fetch('/api/agent/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'M-demo-test-key', expires_in_days: 1 }),
    })
    return { status: res.status, data: await res.json() }
  })

  expect(response.status).toBe(201)
  expect(response.data.key).toMatch(/^atnm_live_/)
  expect(response.data.warning).toBeTruthy()

  apiKey = response.data.key
  apiKeyId = response.data.id

  console.log(`API key generated: ${response.data.key_prefix}`)
})

// ═══════════════════════════════════════════════════════════════════════════════
// M2 — Start agent session (first bearer-token-only call)
// ═══════════════════════════════════════════════════════════════════════════════
test('M2 — start agent session with bearer token', async () => {
  const { status, data } = await agentRequest('POST', '/api/agent/session/start', {
    agent_id: 'playwright-m-demo-agent',
    ttl_hours: 2,
    metadata: { purpose: 'e2e_demo_run', spec: 'M-agent-harness-demo' },
  })

  expect(status).toBe(201)
  expect((data as { session_id: string }).session_id).toBeTruthy()
  sessionId = (data as { session_id: string }).session_id

  console.log(`Session started: ${sessionId}`)
})

// ═══════════════════════════════════════════════════════════════════════════════
// M3 — Discover org context
// ═══════════════════════════════════════════════════════════════════════════════
test('M3 — discover org context (GET /api/agent/context)', async () => {
  const { status, data } = await agentRequest('GET', '/api/agent/context')

  expect(status).toBe(200)
  // Context route wraps response in a `data` envelope: { data: { org, notebooks, ... } }
  const envelope = data as Record<string, unknown>
  const ctx = (envelope.data ?? envelope) as Record<string, unknown>
  expect(ctx.org).toBeTruthy()
  expect(Array.isArray(ctx.notebooks)).toBe(true)
  expect(Array.isArray(ctx.workflows)).toBe(true)

  // Our seeded notebooks should appear in context
  const notebooks = ctx.notebooks as Array<{ id: string }>
  const foundNb1 = notebooks.some(n => n.id === notebookId1)
  expect(foundNb1).toBe(true)

  // Log to session
  await agentRequest('POST', `/api/agent/session/${sessionId}/log`, {
    action_type: 'discover_context',
    parameters: { org_id: TEST_ORG_ID },
    result: { notebook_count: notebooks.length },
    duration_ms: 200,
  })
})

// ═══════════════════════════════════════════════════════════════════════════════
// M4 — Validate SQL via agent validate route
// ═══════════════════════════════════════════════════════════════════════════════
test('M4 — validate SQL via agent validate route', async () => {
  const { status, data } = await agentRequest('POST', '/api/agent/notebook/validate', {
    cells: [{ id: 'cell-1', content: 'SELECT 1 AS health_check' }],
  })

  expect(status).toBe(200)
  const result = data as { valid: boolean; summary: Record<string, unknown> }
  expect(result.valid).toBe(true)
})

// ═══════════════════════════════════════════════════════════════════════════════
// M5 — Read notebook content via agent GET
// ═══════════════════════════════════════════════════════════════════════════════
test('M5 — read notebook content via agent GET', async () => {
  const { status, data } = await agentRequest('GET', `/api/agent/notebook/${notebookId1}`)

  expect(status).toBe(200)
  const nb = data as { id: string; name: string }
  expect(nb.id).toBe(notebookId1)
  expect(nb.name).toBe('M-Demo Notebook A (parallel)')
})

// ═══════════════════════════════════════════════════════════════════════════════
// M6 — Update notebook content and verify version snapshot
// ═══════════════════════════════════════════════════════════════════════════════
test('M6 — update notebook content and verify version snapshot', async () => {
  const { status, data } = await agentRequest('PATCH', `/api/agent/notebook/${notebookId1}`, {
    content: 'SELECT 42 AS answer, NOW() AS run_time',
    version_note: 'Updated by M-demo agent',
    session_id: sessionId,
  })

  expect(status).toBe(200)
  const result = data as { version_num: number }
  expect(result.version_num).toBeGreaterThan(0)
})

// ═══════════════════════════════════════════════════════════════════════════════
// M7 — Create workflow DAG with parallel steps and fan-in gate (browser session)
// ═══════════════════════════════════════════════════════════════════════════════
test('M7 — create workflow DAG with parallel steps and fan-in gate', async ({ page }) => {
  await page.goto('/')
  await page.waitForURL(url => !url.pathname.match(/^\/(login|auth|sign-?in)?$/), { timeout: 30_000 })

  // step_a and step_b run in parallel; step_c waits for BOTH (fan-in gate)
  const response = await page.evaluate(
    async ({ nb1, nb2, nb3, projectId }: { nb1: string; nb2: string; nb3: string; projectId: string }) => {
      const res = await fetch('/api/proj_workflow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'M-Demo Fan-in Pipeline',
          description: 'Playwright harness demo — parallel + fan-in',
          project_id: projectId,
          dag_spec: {
            trigger: { type: 'manual' },
            steps: [
              { id: 'step_a', notebook_id: nb1, depends_on: [], timeout_minutes: 5 },
              { id: 'step_b', notebook_id: nb2, depends_on: [], timeout_minutes: 5 },
              { id: 'step_c', notebook_id: nb3, depends_on: ['step_a', 'step_b'], timeout_minutes: 5 },
            ],
          },
        }),
      })
      return { status: res.status, data: await res.json() }
    },
    { nb1: notebookId1, nb2: notebookId2, nb3: notebookId3, projectId: process.env.TEST_PROJECT_ID! }
  )

  expect(response.status).toBe(201)
  workflowId = response.data.data?.id ?? response.data.id
  expect(workflowId).toBeTruthy()

  console.log(`Workflow created: ${workflowId}`)
})

// ═══════════════════════════════════════════════════════════════════════════════
// M8 — Trigger workflow run via bearer token
// ═══════════════════════════════════════════════════════════════════════════════
test('M8 — trigger workflow run with bearer token', async () => {
  const { status, data } = await agentRequest(
    'POST',
    `/api/proj_workflow/${workflowId}/trigger`,
    {
      trigger_type: 'agent',
      agent_id: 'playwright-m-demo-agent',
      parameters: { demo_run: 'true', spec: 'M' },
    }
  )

  expect(status).toBe(202)
  runId = (data as { run_id: string }).run_id
  expect(runId).toBeTruthy()

  console.log(`Run triggered: ${runId}`)
})

// ═══════════════════════════════════════════════════════════════════════════════
// M9 — Poll until terminal state + assert fan-in invariant
// ═══════════════════════════════════════════════════════════════════════════════
test('M9 — poll run to terminal state and assert fan-in constraint', async () => {
  // Max 90 poll iterations (1s each) — steps do SELECT 1 / SELECT 42, should be fast
  const maxAttempts = 90
  let attempts = 0
  let finalStatus = 'running'
  let fanInViolated = false
  let stepC_started_at: string | null = null
  let stepA_succeeded_at: string | null = null
  let stepB_succeeded_at: string | null = null

  while (attempts < maxAttempts && !['succeeded', 'failed', 'partial'].includes(finalStatus)) {
    await new Promise(r => setTimeout(r, 1_000))
    attempts++

    const { status, data } = await agentRequest('GET', `/api/proj_workflow/run/${runId}`)
    expect(status).toBe(200)

    const run = data as {
      status: string
      atnm_user_proj_workflow_step_run: Array<{
        step_id: string
        status: string
        started_at: string | null
        completed_at: string | null
      }>
    }

    finalStatus = run.status
    const steps = run.atnm_user_proj_workflow_step_run ?? []

    const stepA = steps.find(s => s.step_id === 'step_a')
    const stepB = steps.find(s => s.step_id === 'step_b')
    const stepC = steps.find(s => s.step_id === 'step_c')

    if (stepA?.completed_at && stepA.status === 'succeeded') stepA_succeeded_at = stepA.completed_at
    if (stepB?.completed_at && stepB.status === 'succeeded') stepB_succeeded_at = stepB.completed_at
    if (stepC?.started_at) stepC_started_at = stepC.started_at

    // FAN-IN INVARIANT: step_c must not start until BOTH step_a AND step_b have succeeded
    if (stepC_started_at && !(stepA_succeeded_at && stepB_succeeded_at)) {
      fanInViolated = true
      console.error('FAN-IN VIOLATED: step_c started before both step_a and step_b succeeded')
      console.error(`step_a: ${JSON.stringify(stepA)}`)
      console.error(`step_b: ${JSON.stringify(stepB)}`)
      console.error(`step_c: ${JSON.stringify(stepC)}`)
    }

    if (attempts % 10 === 0) {
      console.log(`[${attempts}s] run=${finalStatus} a=${stepA?.status} b=${stepB?.status} c=${stepC?.status}`)
    }
  }

  expect(fanInViolated).toBe(false)
  expect(finalStatus).toBe('succeeded')

  console.log(`Run completed in ~${attempts}s`)
  console.log(`step_a succeeded_at: ${stepA_succeeded_at}`)
  console.log(`step_b succeeded_at: ${stepB_succeeded_at}`)
  console.log(`step_c started_at:   ${stepC_started_at}`)
})

// ═══════════════════════════════════════════════════════════════════════════════
// M10 — Verify run appears in agent run history
// ═══════════════════════════════════════════════════════════════════════════════
test('M10 — verify run appears in agent run history', async () => {
  const { status, data } = await agentRequest(
    'GET',
    `/api/agent/run/history?workflow_id=${workflowId}&status=succeeded&limit=5`
  )

  expect(status).toBe(200)
  const history = data as { runs: Array<{ run_id: string; status: string }> }
  expect(Array.isArray(history.runs)).toBe(true)

  const thisRun = history.runs.find(r => r.run_id === runId)
  expect(thisRun).toBeTruthy()
  expect(thisRun?.status).toBe('succeeded')
})

// ═══════════════════════════════════════════════════════════════════════════════
// M11 — Pipeline health reflects successful run
// ═══════════════════════════════════════════════════════════════════════════════
test('M11 — pipeline health reflects successful run', async () => {
  const { status, data } = await agentRequest('GET', '/api/agent/pipeline/health?hours=1')

  expect(status).toBe(200)
  const health = data as { summary: { succeeded_runs_24h: number } }
  expect(health.summary).toBeTruthy()
  expect(health.summary.succeeded_runs_24h).toBeGreaterThan(0)
})

// ═══════════════════════════════════════════════════════════════════════════════
// M12 — Complete the agent session
// ═══════════════════════════════════════════════════════════════════════════════
test('M12 — complete agent session', async () => {
  const { status, data } = await agentRequest('PATCH', `/api/agent/session/${sessionId}`, {
    status: 'completed',
  })

  expect(status).toBe(200)
  const session = data as { status: string; completed_at: string }
  expect(session.status).toBe('completed')
  expect(session.completed_at).toBeTruthy()
})

// ═══════════════════════════════════════════════════════════════════════════════
// M13 — Audit log captured key agent actions
// ═══════════════════════════════════════════════════════════════════════════════
test('M13 — audit log has records for this session', async () => {
  const supa = createClient(SUPABASE_URL, SERVICE_KEY)

  const { data: auditRows } = await supa
    .from('atnm_sys_audit_log')
    .select('action, resource_id, created_at')
    .eq('org_id', TEST_ORG_ID)
    .order('created_at', { ascending: false })
    .limit(50)

  const actions = (auditRows ?? []).map((r: { action: string }) => r.action)

  // Workflow trigger and session start must be in the recent audit log
  expect(actions).toContain('workflow_run_triggered')
  expect(actions).toContain('agent_session_start')
})

// ═══════════════════════════════════════════════════════════════════════════════
// M14 — Revoke API key and confirm rejection
// ═══════════════════════════════════════════════════════════════════════════════
test('M14 — revoke API key and confirm rejection', async ({ page }) => {
  // Revoke via browser session (key management requires user auth)
  await page.goto('/')
  await page.waitForURL(url => !url.pathname.match(/^\/(login|auth|sign-?in)?$/), { timeout: 30_000 })

  const revokeResp = await page.evaluate(async (keyId: string) => {
    const res = await fetch(`/api/agent/keys/${keyId}/revoke`, { method: 'POST' })
    return { status: res.status }
  }, apiKeyId)

  expect(revokeResp.status).toBe(200)

  // Verify revoked key is now rejected
  const { status: rejectedStatus } = await agentRequest('GET', '/api/agent/context')
  expect(rejectedStatus).toBe(401)

  console.log('API key revoked — confirmed 401 on subsequent request')
})
