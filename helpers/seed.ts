import { createClient } from '@supabase/supabase-js'

// Direct DB access using service role — used to set up and tear down test fixtures
const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// Org and user IDs for the test account (analyst user)
export const TEST_ORG_ID = 4
export const TEST_USER_ID = 1  // analyst user — abhranshu.bagchi@gmail.com

/**
 * Create a minimal SQL notebook owned by the test user.
 * Returns the new notebook UUID.
 */
export async function seedTestNotebook(name: string): Promise<string> {
  const { data, error } = await supabase
    .from('atnm_user_notebook')
    .insert({
      user_id: TEST_USER_ID,
      name,
      content: JSON.stringify({
        cells: [
          {
            id: 'cell-1',
            type: 'sql',
            content: 'SELECT 1 AS health_check',
          },
        ],
      }),
      user_project_id: process.env.TEST_PROJECT_ID!,
      environment: 'dev',
      published: false,
      isDummy: false,
      isAiGen: false,
      pinned: false,
    })
    .select('id')
    .single()

  if (error || !data) throw new Error(`seedTestNotebook failed: ${JSON.stringify(error)}`)
  return data.id
}

/**
 * Delete a test notebook.
 */
export async function teardownNotebook(id: string): Promise<void> {
  await supabase.from('atnm_user_notebook').delete().eq('id', id)
}

/**
 * Delete a test workflow DAG and all its runs (cascade handles step_runs and runs).
 */
export async function teardownWorkflow(dagId: string): Promise<void> {
  await supabase.from('atnm_user_proj_workflow_dag').delete().eq('id', dagId)
}

/**
 * Delete an agent session (cascade removes session steps).
 */
export async function teardownAgentSession(sessionId: string): Promise<void> {
  await supabase.from('atnm_agent_session').delete().eq('id', sessionId)
}

/**
 * Delete an API key by its record ID.
 */
export async function teardownApiKey(keyId: string): Promise<void> {
  await supabase.from('atnm_sys_agent_api_key').delete().eq('id', keyId)
}

/**
 * Poll a Supabase table for a row matching a condition.
 * Useful for async assertions where DB writes happen after an API call.
 */
export async function pollSupabase<T>(
  table: string,
  filter: Record<string, string>,
  options: { timeoutMs?: number; intervalMs?: number } = {}
): Promise<T> {
  const { timeoutMs = 30_000, intervalMs = 1_000 } = options
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    let query = supabase.from(table).select('*')
    for (const [key, value] of Object.entries(filter)) {
      query = query.eq(key, value)
    }
    const { data } = await (query as any).single()
    if (data) return data as T
    await new Promise(r => setTimeout(r, intervalMs))
  }

  throw new Error(`pollSupabase timeout: ${table} with filter ${JSON.stringify(filter)}`)
}
