-- M3 review: a cycle counts in the academic year the stint actually started.
--
-- v_duty_counts labelled every stint with the cycle's start month. That is
-- the same month for generated half-month cycles, but D8 lets a coordinator
-- edit a cycle across a month boundary (for example 25 May–10 June). A child
-- whose from_on is in June was counted in the academic year that ended in May.
-- Use the same effective start as the future-stint filter and the timeline.

create or replace view v_duty_counts as
with cfg as (
  select coalesce(((select value from setting where key = 'academic_year_start_month') #>> '{}')::int, 6)
    as start_month
),
served as (
  select
    tm.child_id,
    t.duty_id,
    extract(year from coalesce(tm.from_on, c.start_on))::int as start_year,
    extract(month from coalesce(tm.from_on, c.start_on))::int as start_month,
    c.id as cycle_id
  from team_member tm
  join team t on t.id = tm.team_id
  join cycle c on c.id = t.cycle_id
  where t.duty_id is not null
    and c.status <> 'skipped'
    and coalesce(tm.from_on, c.start_on) <= (now() at time zone 'Asia/Kolkata')::date
),
labelled as (
  select
    served.child_id,
    served.duty_id,
    served.cycle_id,
    case
      when served.start_month >= (select start_month from cfg)
        then served.start_year
      else served.start_year - 1
    end as academic_start
  from served
)
select
  child_id,
  duty_id,
  academic_start::text || '-' || lpad(((academic_start + 1) % 100)::text, 2, '0') as academic_year,
  count(distinct cycle_id)::int as cycles_served
from labelled
group by child_id, duty_id, academic_start;
