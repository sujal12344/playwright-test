import { createClient } from '@supabase/supabase-js';

const DASHBOARD_ID = '5207ca91-013c-477a-af41-e499e8f505e2';
const state = process.argv[2] ?? 'draft'; // pass 'draft' or 'published'

const sb = createClient(
  'https://kdjsdihrwacyixlaszqh.supabase.co',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtkanNkaWhyd2FjeWl4bGFzenFoIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc0ODMzNTM4MCwiZXhwIjoyMDYzOTExMzgwfQ.sKsy6BlObVtkBTeQoAuu5KuqhJBclLq4GjJ_0WomfrU'
);

const now = new Date().toISOString();

const update = {
  lifecycle_state: state,
  updated_at: now,
};
if (state === 'draft') {
  update.published_at = null;
  update.published_by = null;
}

const { data, error } = await sb
  .from('atnm_user_dashboard')
  .update(update)
  .eq('id', DASHBOARD_ID)
  .select('id, lifecycle_state');

if (error) {
  console.error('Reset failed:', error.message);
  process.exit(1);
}
console.log('Dashboard reset →', JSON.stringify(data));
