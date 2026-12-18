import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;

// Circuit breaker so an unreachable/paused Supabase instance never stalls live requests
let dbBackoffUntil = 0;

const fastFetch = async (input, init = {}) => {
  if (Date.now() < dbBackoffUntil) {
    throw new Error('Supabase temporarily unreachable (fast backoff)');
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(input, { ...init, signal: controller.signal });
    return res;
  } catch (err) {
    // If DNS ENOTFOUND or network down, back off for 60s
    dbBackoffUntil = Date.now() + 60000;
    throw err;
  } finally {
    clearTimeout(timeout);
  }
};

export const isSupabaseConfigured = () => {
  if (Date.now() < dbBackoffUntil) return false;
  return Boolean(
    supabaseUrl &&
    supabaseKey &&
    supabaseUrl.startsWith('http') &&
    !supabaseUrl.includes('your-project-ref') &&
    !supabaseUrl.includes('rpalsmczwimzvwyqqtcc')
  );
};

export const supabase = (
  supabaseUrl &&
  supabaseKey &&
  supabaseUrl.startsWith('http') &&
  !supabaseUrl.includes('your-project-ref') &&
  !supabaseUrl.includes('rpalsmczwimzvwyqqtcc')
)
  ? createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false },
      global: { fetch: fastFetch },
    })
  : null;

if (isSupabaseConfigured()) {
  console.log('✅ Supabase connected successfully for backend persistence & real-time.');
} else {
  console.log('ℹ️  Supabase credentials not configured in .env. Running in in-memory scrape fallback mode.');
}
