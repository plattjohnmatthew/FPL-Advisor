create function public.reject_financial_snapshot_update() returns trigger language plpgsql set search_path=public as $$
begin
  raise exception 'Financial snapshots are immutable; append a newly confirmed snapshot';
end $$;
create trigger manager_snapshot_immutable before update on public.fpl_manager_state for each row execute function public.reject_financial_snapshot_update();
create trigger player_financial_snapshot_immutable before update on public.fpl_squad_financials for each row execute function public.reject_financial_snapshot_update();
revoke all on function public.reject_financial_snapshot_update() from public,anon,authenticated;
