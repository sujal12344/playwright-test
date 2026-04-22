import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function assertRow(
  table: string,
  match: Record<string, unknown>,
  expected: Record<string, unknown>
): Promise<void> {
  const { data, error } = await supabase.from(table).select('*').match(match).maybeSingle();
  if (error) throw new Error(`DB query failed on ${table}: ${error.message}`);
  if (!data) throw new Error(`No row found in ${table} matching ${JSON.stringify(match)}`);
  for (const [key, value] of Object.entries(expected)) {
    if (data[key] !== value) {
      throw new Error(`${table}.${key}: expected "${value}", got "${data[key]}"`);
    }
  }
}

export async function assertNoRow(
  table: string,
  match: Record<string, unknown>
): Promise<void> {
  const { data, error } = await supabase.from(table).select('id').match(match).maybeSingle();
  if (error) throw new Error(`DB query failed on ${table}: ${error.message}`);
  if (data) throw new Error(`Expected no row in ${table} matching ${JSON.stringify(match)}, but found one`);
}

export async function assertRlsEnabled(tables: string[]): Promise<void> {
  for (const table of tables) {
    const { data } = await supabase.rpc('check_rls_enabled', { table_name: table });
    if (!data) throw new Error(`RLS not enabled on table: ${table}`);
  }
}

export { supabase };
