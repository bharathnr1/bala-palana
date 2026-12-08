-- M6-04: keep follow-up notes out of v_achievements.
--
-- A follow-up note inherits its parent's category. Before the M2 guard, one
-- could be added under an achievement or skill, and the view counted it as a
-- second achievement/skill with no level, result or area. Only top-level
-- entries are achievements and skills.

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
    and e.parent_id is null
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