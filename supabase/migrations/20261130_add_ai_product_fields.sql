-- Add AI-generated product fields to the existing products table.
-- Run this in the Supabase SQL Editor (or via supabase db push).

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS short_description TEXT,
  ADD COLUMN IF NOT EXISTS brand TEXT,
  ADD COLUMN IF NOT EXISTS specifications JSONB,
  ADD COLUMN IF NOT EXISTS seo_title TEXT,
  ADD COLUMN IF NOT EXISTS seo_description TEXT;

-- Ensure RLS already covers admin writes (existing policy products_admin_write). No new policies needed.
