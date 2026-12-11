ALTER TABLE public.charts
  ALTER COLUMN source_names SET DEFAULT '{}'::jsonb,
  ALTER COLUMN source_y_fields SET DEFAULT '{}'::jsonb;

UPDATE public.charts AS chart
SET source_names = COALESCE(
  (
    SELECT jsonb_object_agg(
      chart.source_ids ->> (entry.ordinality - 1)::int,
      entry.value
    )
    FROM jsonb_array_elements_text(chart.source_names)
      WITH ORDINALITY AS entry(value, ordinality)
    WHERE chart.source_ids ->> (entry.ordinality - 1)::int IS NOT NULL
  ),
  '{}'::jsonb
)
WHERE jsonb_typeof(chart.source_names) = 'array';

UPDATE public.charts AS chart
SET source_y_fields = COALESCE(
  (
    SELECT jsonb_object_agg(
      chart.source_ids ->> (entry.ordinality - 1)::int,
      entry.value
    )
    FROM jsonb_array_elements_text(chart.source_y_fields)
      WITH ORDINALITY AS entry(value, ordinality)
    WHERE chart.source_ids ->> (entry.ordinality - 1)::int IS NOT NULL
  ),
  '{}'::jsonb
)
WHERE jsonb_typeof(chart.source_y_fields) = 'array';

UPDATE public.charts
SET source_names = '{}'::jsonb
WHERE jsonb_typeof(source_names) <> 'object';

UPDATE public.charts
SET source_y_fields = '{}'::jsonb
WHERE jsonb_typeof(source_y_fields) <> 'object';
