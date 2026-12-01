-- M7-01: v_fee_balance (02-schema § Fees, D11, D27).
--
-- One row per live fee with what has been paid against it and what remains,
-- in integer paise. Soft-deleted fees and payments are excluded, so voiding a
-- payment restores the balance without touching the original row (D12).
-- Anonymised children are left out, as they are everywhere else.

create or replace view v_fee_balance as
select
  f.id as fee_id,
  f.child_id,
  ch.full_name as child_name,
  f.academic_year,
  f.description,
  f.amount_due_paise,
  f.due_on,
  coalesce(sum(p.amount_paise), 0)::bigint as paid_paise,
  (f.amount_due_paise - coalesce(sum(p.amount_paise), 0))::bigint as balance_paise
from fee f
join child ch on ch.id = f.child_id
left join payment p on p.fee_id = f.id and p.deleted_at is null
where f.deleted_at is null
  and ch.anonymised_at is null
group by f.id, ch.full_name;
