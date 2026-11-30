-- v_achievements (02-schema § Views and functions, M6-04): skills and
-- achievements recorded as entries, one row per entry, labelled for reading
-- and grouped into the academic year the entry falls in (D15).
--
-- Skills carry an area; achievements carry a level and a result (D6). Only
-- staff-visible entries feed the view, as with v_needs_attention, so every
-- role reads the same rows (D13). Lookup ids are compared as text, so a
-- malformed id can never make the view fail.

create or replace view v_achievements as
with cfg as (
  select coalesce(((select value from setting where key = 'academic_year_start_month') #>> '{}')::int, 6)
    as start_month
),
recorded as (
  select
    e.child_id,
    e.occurred_at,
    cat.key as category_key,
    e.details->>'areaId' as area_id,
    e.details->>'levelId' as level_id,
    e.details->>'resultId' as result_id
  from entry e
  join lookup cat on cat.id = e.category_id
  where e.deleted_at is null
    and e.visibility = 'staff'
    and cat.key in ('skill', 'achievement')
),
labelled as (
  select
    r.child_id,
    r.occurred_at,
    area.label as area,
    level.label as level,
    result.label as result
  from recorded r
  left join lookup area on area.id::text = r.area_id
  left join lookup level on level.id::text = r.level_id
  left join lookup result on result.id::text = r.result_id
),
dated as (
  select
    l.child_id,
    l.area,
    l.level,
    l.result,
    case
      when extract(month from l.occurred_at)::int >= (select start_month from cfg)
        then extract(year from l.occurred_at)::int
      else extract(year from l.occurred_at)::int - 1
    end as academic_start
  from labelled l
)
select
  child_id,
  academic_start::text || '-' || lpad(((academic_start + 1) % 100)::text, 2, '0') as academic_year,
  area,
  level,
  result
from dated;
