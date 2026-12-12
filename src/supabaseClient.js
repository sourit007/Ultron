import { createClient } from "@supabase/supabase-js";

// Paste your Supabase project URL and public (anon/publishable) key below
const SUPABASE_URL = "https://jiumvdhspgtmjvxnfwwj.supabase.co";
const SUPABASE_PUBLIC_KEY = "sb_publishable_z4psbO0FJ7482DsJZ-K3Fw_nAJFP5i6";

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY);
