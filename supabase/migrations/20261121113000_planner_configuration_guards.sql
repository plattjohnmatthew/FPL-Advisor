-- The season configuration, rather than a hard-coded column bound, limits FTs.
alter table public.fpl_manager_state drop constraint fpl_manager_state_free_transfers_check;
alter table public.fpl_manager_state add constraint fpl_manager_state_free_transfers_check check(free_transfers between 0 and 38);
create unique index transfer_plan_unique_live_name on public.transfer_plans(entry_id,lower(name)) where not archived;
