ALTER TABLE public.charts
  ADD COLUMN source_names jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN source_y_fields jsonb NOT NULL DEFAULT '{}'::jsonb;
