import { createClient } from '@supabase/supabase-js';

const DASH = '5207ca91-013c-477a-af41-e499e8f505e2';
const sb = createClient(
  'https://kdjsdihrwacyixlaszqh.supabase.co',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtkanNkaWhyd2FjeWl4bGFzenFoIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc0ODMzNTM4MCwiZXhwIjoyMDYzOTExMzgwfQ.sKsy6BlObVtkBTeQoAuu5KuqhJBclLq4GjJ_0WomfrU'
);

// 1. Check dashboard current state
const { data: dash, error: dashErr } = await sb
  .from('atnm_user_dashboard')
  .select('id, lifecycle_state, user_id, user_project_id, published_by, published_at, updated_at')
  .eq('id', DASH)
  .maybeSingle();
console.log('Dashboard:', JSON.stringify(dash), dashErr?.message ?? '');

// 2. Try to update it directly (simulating the admin update in submit-for-review)
const now = new Date().toISOString();
const { data: updated, error: updErr } = await sb
  .from('atnm_user_dashboard')
  .update({ lifecycle_state: 'published', published_at: now, published_by: dash?.user_id ?? 1, updated_at: now })
  .eq('id', DASH)
  .select('id, lifecycle_state, published_at');
console.log('Update result:', JSON.stringify(updated), updErr?.message ?? 'OK');

// 3. Reset back to draft
await sb.from('atnm_user_dashboard').update({ lifecycle_state: 'draft', published_at: null, published_by: null, updated_at: now }).eq('id', DASH);
console.log('Reset to draft done');
