// Simulates EXACTLY what submit-for-review route does with the admin client
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://kdjsdihrwacyixlaszqh.supabase.co';
const ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtkanNkaWhyd2FjeWl4bGFzenFoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDgzMzUzODAsImV4cCI6MjA2MzkxMTM4MH0.vor1HecrdloKE0EUav3hX9CVegjy6HuYpcOVr8XbJJ4';
const SRK = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtkanNkaWhyd2FjeWl4bGFzenFoIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc0ODMzNTM4MCwiZXhwIjoyMDYzOTExMzgwfQ.sKsy6BlObVtkBTeQoAuu5KuqhJBclLq4GjJ_0WomfrU';
const DASH_ID = '5207ca91-013c-477a-af41-e499e8f505e2';

const admin = createClient(SUPABASE_URL, SRK, { auth: { persistSession: false } });

// 1. Sign in as analyst (simulates supabase server client in route)
const userSb = createClient(SUPABASE_URL, ANON_KEY);
const { data: authData, error: authError } = await userSb.auth.signInWithPassword({
  email: 'abhranshu.bagchi@gmail.com', password: '123456',
});
console.log('Auth error?', authError?.message ?? 'none');
const userId = authData?.user?.id;
console.log('Auth UUID:', userId);

// 2. Get registration record (simulates getAutonomisUser)
const { data: regData } = await userSb.from('atnm_user_registration').select('id, user_id').eq('user_id', userId).limit(1);
const registrationId = regData?.[0]?.id;
console.log('Registration ID (user.id in route):', registrationId);

// 3. Fetch dashboard via user client (RLS check)
const { data: dash, error: dashErr } = await userSb
  .from('atnm_user_dashboard')
  .select('id, name, user_id, lifecycle_state, notebook_id, user_project_id, aggregated_metrics, distributed_metrics, card_metrics')
  .eq('id', DASH_ID)
  .maybeSingle();
console.log('Dashboard fetch error?', dashErr?.message ?? 'none');
console.log('Dashboard:', JSON.stringify({ id: dash?.id, lifecycle_state: dash?.lifecycle_state, user_id: dash?.user_id }));

// 4. Ownership check (route logic)
const ownerMatch = String(dash?.user_id) === String(registrationId);
console.log('Ownership check passes?', ownerMatch, `(dash.user_id=${dash?.user_id}, reg.id=${registrationId})`);

// 5. Attempt admin update EXACTLY as route does
const now = new Date().toISOString();
const { data: updateData, error: updateError } = await admin
  .from('atnm_user_dashboard')
  .update({
    lifecycle_state: 'published',
    published_at: now,
    published_by: registrationId,
    updated_at: now,
  })
  .eq('id', DASH_ID);
console.log('Update error?', updateError?.message ?? 'none', updateError?.details ?? '', updateError?.hint ?? '');
console.log('Update data:', JSON.stringify(updateData));

// 6. Reset
await admin.from('atnm_user_dashboard').update({ lifecycle_state: 'draft', published_at: null, published_by: null }).eq('id', DASH_ID);
console.log('Reset done');
