import { createClient } from '@supabase/supabase-js';

// Yalnızca herkese açık Supabase URL ve Publishable Key kullanılır (Gizli anahtar ASLA istemciye konulmaz)
export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://fodikrynhxjxlwchgyvs.supabase.co';

export const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  'sb_publishable_KGDBX251nuYMsnuVq8bN-Q_C03rjKWF';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    storage: typeof window !== 'undefined' ? window.sessionStorage : undefined,
  },
});
