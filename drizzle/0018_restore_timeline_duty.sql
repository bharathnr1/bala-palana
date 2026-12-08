-- M2-03: restore duty stints to v_child_timeline.
--
-- 0010 added the duty branch, but 0013 re-created the view for admissions from
-- an older copy and dropped it, so the Journey tab silently lost duty rows.
-- Re-create the view with every source; columns, order and types are unchanged.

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
  (c.start_on::timestamp at time zone 'Asia/Kolkata') as at,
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