-- M3 review: duty stints are history, not plans.
--
-- v_duty_counts and v_child_timeline counted/showed cycles the board had
-- auto-generated for the next two months as if the child had already served
-- them. A stint now counts from the day the child actually starts it
-- (`from_on`, defaulting to the cycle's first day), and future stints stay out
-- of "duties served" and the Journey timeline until that day arrives.

create or replace view v_duty_counts as
with cfg as (
  select coalesce(((select value from setting where key = 'academic_year_start_month') #>> '{}')::int, 6)
    as start_month
),
served as (
  select
    tm.child_id,
    t.duty_id,
    extract(year from c.start_on)::int as start_year,
    extract(month from c.start_on)::int as start_month,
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

create or replace view v_child_timeline as
select
  e.child_id,
  e.occurred_at as at,
  'entry'::text as kind,
  coalesce(nullif(btrim(e.note), ''), c.label) as title,
  'entry'::text as ref_table,
  e.id as ref_id,
  e.visibility,
  c.key as category_key
from entry e
join lookup c on c.id = e.category_id
where e.deleted_at is null
union all
select
  en.child_id,
  en.created_at as at,
  'enrolment'::text as kind,
  coalesce(g.label, en.academic_year) as title,
  'enrolment'::text as ref_table,
  en.id as ref_id,
  'staff'::visibility as visibility,
  null::text as category_key
from enrolment en
left join lookup g on g.id = en.grade_id
union all
select
  a.child_id,
  a.created_at as at,
  'assessment'::text as kind,
  concat_ws(' · ', s.label, t.label) as title,
  'assessment'::text as ref_table,
  a.id as ref_id,
  'staff'::visibility as visibility,
  null::text as category_key
from assessment a
left join lookup s on s.id = a.subject_id
left join lookup t on t.id = a.term_id
union all
select
  tm.child_id,
  (coalesce(tm.from_on, c.start_on)::timestamp at time zone 'Asia/Kolkata') as at,
  'duty'::text as kind,
  coalesce(d.label, 'Duty') as title,
  'team_member'::text as ref_table,
  tm.id as ref_id,
  'staff'::visibility as visibility,
  null::text as category_key
from team_member tm
join team t on t.id = tm.team_id
join cycle c on c.id = t.cycle_id
left join lookup d on d.id = t.duty_id
where c.status <> 'skipped'
  and coalesce(tm.from_on, c.start_on) <= (now() at time zone 'Asia/Kolkata')::date
union all
select
  ad.child_id,
  (ev.occurred_on::timestamp at time zone 'Asia/Kolkata') as at,
  'admission'::text as kind,
  coalesce(
    nullif(concat_ws(' · ', sl.label, nullif(btrim(ev.note), '')), ''),
    ev.kind::text
  ) as title,
  'admission_event'::text as ref_table,
  ev.id as ref_id,
  'staff'::visibility as visibility,
  null::text as category_key
from admission_event ev
join admission ad on ad.id = ev.admission_id
left join lookup sl on sl.id = ev.status_id;