/**
 * Test suite 10 — Executive experience
 *
 * Covers the read-only executive workflow:
 *   E1  Exec sidebar contains "Reviews" entry
 *   E2  /hub/executive-review renders the review list (no 404)
 *   E3  ExecPendingReviews card is visible on /home for an exec with pending reviews
 *   E4  Exec can navigate from the review list to an individual review page
 *   E5  Analyst dashboard shows the amber reviewer-notes callout when lifecycle = changes_requested
 *   E6  Exec InsightsWorkspace only shows org-scoped (visibility_scope = 'org') dashboards
 *
 * Env vars required (all optional — tests skip gracefully when absent):
 *   TEST_EXECUTIVE_EMAIL / TEST_EXECUTIVE_PASSWORD
 *   TEST_ANALYST_EMAIL   / TEST_ANALYST_PASSWORD
 *   TEST_ORG_ID          (numeric organisation id)
 *   TEST_DASHBOARD_ID    (a dashboard that is in changes_requested state with reviewer_notes set)
 *   TEST_REVIEW_ID       (a known review_id in atnm_sys_dashboard_executive_reviews)
 */

import { test, expect } from '@playwright/test'
import path from 'path'

const executiveState = path.join(__dirname, '../.auth/executive.json')
const analystState   = path.join(__dirname, '../.auth/analyst.json')

// ---------------------------------------------------------------------------
// E1 — Executive sidebar contains a "Reviews" navigation entry
// ---------------------------------------------------------------------------
test('E1 — exec sidebar has "Reviews" entry pointing to /hub/executive-review', async ({ browser }) => {
  if (!process.env.TEST_EXECUTIVE_EMAIL) test.skip()

  const ctx  = await browser.newContext({ storageState: executiveState })
  const page = await ctx.newPage()

  await page.goto('/home')
  await expect(page.getByRole('link', { name: /reviews/i })).toBeVisible({ timeout: 15_000 })

  const href = await page.getByRole('link', { name: /reviews/i }).getAttribute('href')
  expect(href).toMatch(/\/hub\/executive-review/)

  await ctx.close()
})

// ---------------------------------------------------------------------------
// E2 — /hub/executive-review renders without 404
// ---------------------------------------------------------------------------
test('E2 — /hub/executive-review list page renders without 404', async ({ browser }) => {
  if (!process.env.TEST_EXECUTIVE_EMAIL) test.skip()

  const ctx  = await browser.newContext({ storageState: executiveState })
  const page = await ctx.newPage()

  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/hub/executive-review') && r.status() !== 302),
    page.goto('/hub/executive-review'),
  ])
  expect(response.status()).not.toBe(404)

  // Heading rendered — either "Dashboard Reviews" heading or "No review requests yet"
  const heading = page.getByRole('heading', { name: /dashboard reviews/i })
    .or(page.getByText(/no review requests yet/i))
  await expect(heading.first()).toBeVisible({ timeout: 15_000 })

  await ctx.close()
})

// ---------------------------------------------------------------------------
// E3 — ExecPendingReviews card appears on /home when pending reviews exist
// ---------------------------------------------------------------------------
test('E3 — ExecPendingReviews card visible on /home for exec with pending reviews', async ({ browser }) => {
  if (!process.env.TEST_EXECUTIVE_EMAIL || !process.env.TEST_REVIEW_ID) test.skip()

  const ctx  = await browser.newContext({ storageState: executiveState })
  const page = await ctx.newPage()

  await page.goto('/home')

  // The card shows "Awaiting your review" heading
  await expect(page.getByText(/awaiting your review/i)).toBeVisible({ timeout: 20_000 })

  await ctx.close()
})

// ---------------------------------------------------------------------------
// E4 — Exec can navigate from review list to individual review page
// ---------------------------------------------------------------------------
test('E4 — clicking "Review" on list navigates to /hub/executive-review/:id', async ({ browser }) => {
  if (!process.env.TEST_EXECUTIVE_EMAIL || !process.env.TEST_REVIEW_ID) test.skip()
  test.setTimeout(30_000)

  const ctx  = await browser.newContext({ storageState: executiveState })
  const page = await ctx.newPage()

  await page.goto('/hub/executive-review')
  await page.waitForLoadState('networkidle')

  // Click the first "Review" or "View" link in the list
  const reviewLink = page.getByRole('link', { name: /^(review|view)$/i }).first()
  await expect(reviewLink).toBeVisible({ timeout: 15_000 })
  await reviewLink.click()

  // Should land on /hub/executive-review/<uuid>
  await page.waitForURL(/\/hub\/executive-review\/[0-9a-f-]+/, { timeout: 15_000 })
  expect(page.url()).toMatch(/\/hub\/executive-review\/[0-9a-f-]+/)

  await ctx.close()
})

// ---------------------------------------------------------------------------
// E5 — Analyst dashboard shows amber reviewer-notes callout when changes_requested
// ---------------------------------------------------------------------------
test('E5 — reviewer-notes callout visible on analyst dashboard when lifecycle = changes_requested', async ({ browser }) => {
  if (!process.env.TEST_ANALYST_EMAIL || !process.env.TEST_DASHBOARD_ID) test.skip()
  test.setTimeout(30_000)

  const ctx  = await browser.newContext({ storageState: analystState })
  const page = await ctx.newPage()

  await page.goto(`/dashboard/${process.env.TEST_DASHBOARD_ID}`)
  await page.waitForLoadState('networkidle')

  // The callout is rendered only when lifecycle_state === 'changes_requested' AND reviewer_notes set
  const callout = page.getByTestId('reviewer-notes-callout')
  await expect(callout).toBeVisible({ timeout: 20_000 })
  await expect(callout.getByText(/changes requested by reviewer/i)).toBeVisible()

  await ctx.close()
})

// ---------------------------------------------------------------------------
// E6 — Exec InsightsWorkspace only surfaces org-scoped dashboards
// ---------------------------------------------------------------------------
test('E6 — executive Insights workspace does not surface restricted-scope dashboards', async ({ browser }) => {
  if (!process.env.TEST_EXECUTIVE_EMAIL) test.skip()
  test.setTimeout(30_000)

  const ctx  = await browser.newContext({ storageState: executiveState })
  const page = await ctx.newPage()

  // Intercept the Supabase REST call for dashboards and assert visibility_scope filter is applied
  const dashboardRequests: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('atnm_user_dashboard') && req.url().includes('visibility_scope')) {
      dashboardRequests.push(req.url())
    }
  })

  await page.goto('/insights')
  await page.waitForLoadState('networkidle')

  // At least one request with visibility_scope=eq.org should have been made
  const hasOrgFilter = dashboardRequests.some((url) => url.includes('visibility_scope=eq.org'))
  expect(hasOrgFilter).toBe(true)

  await ctx.close()
})
