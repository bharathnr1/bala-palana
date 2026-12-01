-- M8-02: v_yearly_trends (design § 7, D15, D21).
--
-- One row per academic year with the year-on-year counts the Trends report
-- shows: assessments and their average, concerns (and how many are closed),
-- staff-visible achievements, and the duty cycles served. Only staff-visible
-- achievements feed the aggregate, as with v_achievements, so every reader
-- sees the same rows (D13). Academic years follow the configured start month.
--
-- v_admissions_funnel gains the stage key and its terminal flag at the end,
-- so the funnel report can compute a conversion rate from the same view the
-- board already reads.

create or replace view v_yearly_trends as
with cfg as (
  select coalesce(((select value from setting where key = 'academic_year_start_month') #>> '{}')::int, 6)
    as start_month
),
year_of as (
  select
    case
      when extract(month from e.occurred_at)::int >= (select start_month from cfg)
        then extract(year from e.occurred_at)::int
      else extract(year from e.occurred_at)::int - 1
    end as academic_start
  from entry e
  where e.deleted_at is null
  union
  select
    case
      when extract(month from c.start_on)::int >= (select start_month from cfg)
        then extract(year from c.start_on)::int
      else extract(year from c.start_on)::int - 1
    end
  from cycle c
  where c.status <> 'skipped'
  union
  select split_part(academic_year, '-', 1)::int from assessment
  union
  select
    case
      when extract(month from now())::int >= (select start_month from cfg)
        then extract(year from now())::int
      else extract(year from now())::int - 1
    end
),
years as (
  select distinct academic_start
  from year_of
),
entry_counts as (
  select
    case
      when extract(month from e.occurred_at)::int >= (select start_month from cfg)
        then extract(year from e.occurred_at)::int
      else extract(year from e.occurred_at)::int - 1
    end as academic_start,
    count(*) filter (where cat.key = 'concern') as concerns,
    count(*) filter (where cat.key = 'concern' and e.status = 'closed') as concerns_closed,
    count(*) filter (where cat.key = 'achievement' and e.visibility = 'staff') as achievements
  from entry e
  join lookup cat on cat.id = e.category_id
  where e.deleted_at is null
  group by 1
),
assessment_counts as (
  select
    split_part(academic_year, '-', 1)::int as academic_start,
    count(*) as assessments,
    round(avg(marks * 100.0 / nullif(max_marks, 0)), 1) as assessment_avg_pct
  from assessment
  group by 1
),
duty_counts as (
  select
    case
      when extract(month from c.start_on)::int >= (select start_month from cfg)
        then extract(year from c.start_on)::int
      else extract(year from c.start_on)::int - 1
    end as academic_start,
    count(*) as duty_cycles
  from team_member tm
  join team t on t.id = tm.team_id
  join cycle c on c.id = t.cycle_id
  where c.status <> 'skipped'
  group by 1
)
select
  y.academic_start::text || '-' || lpad(((y.academic_start + 1) % 100)::text, 2, '0') as academic_year,
  cast(coalesce(a.assessments, 0) as int) as assessments,
  a.assessment_avg_pct,
  cast(coalesce(e.concerns, 0) as int) as concerns,
  cast(coalesce(e.concerns_closed, 0) as int) as concerns_closed,
  cast(coalesce(e.achievements, 0) as int) as achievements,
  cast(coalesce(d.duty_cycles, 0) as int) as duty_cycles
from years y
left join assessment_counts a on a.academic_start = y.academic_start
left join entry_counts e on e.academic_start = y.academic_start
left join duty_counts d on d.academic_start = y.academic_start
order by y.academic_start;

create or replace view v_admissions_funnel as
select
  s.label as status,
  cast(count(a.id) filter (where ch.anonymised_at is null) as int) as count,
  cast(
    count(a.id) filter (
      where ch.anonymised_at is null
        and coalesce((s.meta ->> 'terminal')::boolean, false) = false
        and a.follow_up_on <= (now() at time zone 'Asia/Kolkata')::date
    ) as int
  ) as follow_ups_due,
  s.sort as sort,
  s.key as status_key,
  coalesce((s.meta ->> 'terminal')::boolean, false) as terminal
from lookup s
left join admission a on a.status_id = s.id
left join child ch on ch.id = a.child_id
where s.kind = 'admission_status'
  and s.active
group by s.id, s.key, s.label, s.sort, s.meta
order by s.sort;
