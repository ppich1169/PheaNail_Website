-- Set up salons table with RLS for brands

BEGIN;

-- Drop and recreate salons table
DROP TABLE IF EXISTS public.salons CASCADE;

CREATE TABLE public.salons (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Enable Row Level Security
ALTER TABLE public.salons ENABLE ROW LEVEL SECURITY;

-- Policy: Allow public read access to all salons
CREATE POLICY "Public read access for salons"
  ON public.salons
  FOR SELECT
  TO public
  USING (true);

-- Policy: Allow authenticated users to insert salons (for admin operations)
CREATE POLICY "Authenticated users can insert salons"
  ON public.salons
  FOR INSERT
  TO authenticated
  WITH CHECK (true);

-- Policy: Allow authenticated users to update salons
CREATE POLICY "Authenticated users can update salons"
  ON public.salons
  FOR UPDATE
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Policy: Allow authenticated users to delete salons
CREATE POLICY "Authenticated users can delete salons"
  ON public.salons
  FOR DELETE
  TO authenticated
  USING (true);

-- Insert the three brands as salons
INSERT INTO public.salons (id, name, created_at) VALUES
  ('5e6e2b4d-6b5a-4d5c-8ac0-6f6f2e6b7c21', 'DND', '2025-12-25T21:00:00Z'),
  ('0f3c72d1-2a0e-4c88-9c1b-1d88f8d3e6a5', 'DC', '2025-12-25T21:00:00Z'),
  ('c7f6f8d3-4a2e-4d2d-8e1a-1f6b2d5c7e9a', 'DIVA', '2025-12-25T21:00:00Z')
ON CONFLICT (name) DO NOTHING;

COMMIT;
