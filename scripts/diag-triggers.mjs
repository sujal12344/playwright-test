// Check triggers and constraints on atnm_user_dashboard
const SUPABASE_URL = 'https://kdjsdihrwacyixlaszqh.supabase.co';
const SRK = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtkanNkaWhyd2FjeWl4bGFzenFoIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc0ODMzNTM4MCwiZXhwIjoyMDYzOTExMzgwfQ.sKsy6BlObVtkBTeQoAuu5KuqhJBclLq4GjJ_0WomfrU';

const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/query_triggers`, {
  method: 'POST',
  headers: { 'apikey': SRK, 'Authorization': `Bearer ${SRK}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({})
}).catch(() => null);

// Use pg_trigger catalog via raw SQL
const sql = `SELECT trigger_name, event_manipulation, action_timing, action_statement 
             FROM information_schema.triggers 
             WHERE event_object_table = 'atnm_user_dashboard'`;

const res2 = await fetch(`${SUPABASE_URL}/rest/v1/rpc/exec_sql`, {
  method: 'POST', 
  headers: { 'apikey': SRK, 'Authorization': `Bearer ${SRK}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ sql })
}).catch(() => null);

console.log('Triggers query:', res2?.status, await res2?.text().catch(() => 'err'));

// Check RLS policies on atnm_user_dashboard
const policyRes = await fetch(`${SUPABASE_URL}/rest/v1/rpc/exec_sql`, {
  method: 'POST',
  headers: { 'apikey': SRK, 'Authorization': `Bearer ${SRK}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ sql: "SELECT policyname, cmd, permissive, qual FROM pg_policies WHERE tablename = 'atnm_user_dashboard'" })
}).catch(() => null);

console.log('Policies query:', policyRes?.status, await policyRes?.text().catch(() => 'err'));
