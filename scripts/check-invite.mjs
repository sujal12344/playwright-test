import { createClient } from '@supabase/supabase-js';

const sb = createClient(
  'https://kdjsdihrwacyixlaszqh.supabase.co',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtkanNkaWhyd2FjeWl4bGFzenFoIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc0ODMzNTM4MCwiZXhwIjoyMDYzOTExMzgwfQ.sKsy6BlObVtkBTeQoAuu5KuqhJBclLq4GjJ_0WomfrU'
);

// 1. Check org tier column and plan_id
const { data: org, error: orgErr } = await sb.from('atnm_org').select('id,org_name,plan_id,tier').eq('id', 4).maybeSingle();
console.log('org (with tier col):', JSON.stringify(org), 'err:', orgErr?.message);

// 2. Check if plan_id row exists anywhere in product plans
const { data: plans } = await sb.from('atnm_sys_product_plans').select('id,plan_tier,plan_name').limit(5);
console.log('sample plans:', JSON.stringify(plans));

// 3. Try a direct insert into atnm_sys_invite with service role
const testEmail = `test-direct-insert-${Date.now()}@autonmis-test.com`;
const { data: inserted, error: insertErr } = await sb.from('atnm_sys_invite').insert({
  created_at: new Date().toISOString(),
  created_by: 152,
  invite_link: 'https://example.com/invite?token=test',
  org_id: 4,
  sent_to: testEmail,
  status: 'pending',
  verification_code: 'test-code-' + Date.now(),
  role: 'executive',
}).select();
console.log('direct insert result:', JSON.stringify(inserted), 'err:', insertErr?.message);

// 4. Cleanup
if (inserted?.[0]) {
  await sb.from('atnm_sys_invite').delete().eq('id', inserted[0].id);
  console.log('cleanup done');
}
