import { createClient } from '@supabase/supabase-js';

const BASE_URL = 'https://autonmis-frontend.wonderfulcliff-3c03efc6.eastus.azurecontainerapps.io';
const SUPABASE_URL = 'https://kdjsdihrwacyixlaszqh.supabase.co';
const ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtkanNkaWhyd2FjeWl4bGFzenFoIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDgzMzUzODAsImV4cCI6MjA2MzkxMTM4MH0.vor1HecrdloKE0EUav3hX9CVegjy6HuYpcOVr8XbJJ4';
const DASH_ID = '5207ca91-013c-477a-af41-e499e8f505e2';

// Step 1: Sign in as analyst to get session cookies
const sb = createClient(SUPABASE_URL, ANON_KEY);
const { data: authData, error: authError } = await sb.auth.signInWithPassword({
  email: 'abhranshu.bagchi@gmail.com',
  password: '123456',
});

if (authError || !authData.session) {
  console.error('Auth failed:', authError?.message);
  process.exit(1);
}

const accessToken = authData.session.access_token;
console.log('Signed in as analyst, access_token prefix:', accessToken.slice(0, 40));

// Step 2: Reset dashboard to draft
const SRK = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtkanNkaWhyd2FjeWl4bGFzenFoIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc0ODMzNTM4MCwiZXhwIjoyMDYzOTExMzgwfQ.sKsy6BlObVtkBTeQoAuu5KuqhJBclLq4GjJ_0WomfrU';
const admin = createClient(SUPABASE_URL, SRK);
await admin.from('atnm_user_dashboard').update({ lifecycle_state: 'draft', published_at: null, published_by: null }).eq('id', DASH_ID);
console.log('Reset to draft');

// Step 3: Call submit-for-review directly with Authorization header
const res = await fetch(`${BASE_URL}/api/dashboard/${DASH_ID}/submit-for-review`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Cookie': `sb-kdjsdihrwacyixlaszqh-auth-token=${accessToken}`,
    'Authorization': `Bearer ${accessToken}`,
  },
  body: JSON.stringify({ review_type: 'self' }),
});

const text = await res.text();
console.log('API response:', res.status, text);

// Step 4: Reset back
await admin.from('atnm_user_dashboard').update({ lifecycle_state: 'draft', published_at: null, published_by: null }).eq('id', DASH_ID);
console.log('Reset back to draft after test');
