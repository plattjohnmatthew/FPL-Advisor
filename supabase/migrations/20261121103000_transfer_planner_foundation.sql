-- Private planning state. No public-reader grants and no FPL credentials.
create table public.fpl_rule_sets (
  season text primary key, rules jsonb not null, updated_at timestamptz not null default now()
);
create table public.fpl_events (
  season text not null references public.fpl_rule_sets(season), event_id integer not null check(event_id between 1 and 38),
  deadline_time timestamptz not null, primary key(season,event_id)
);
create table public.fpl_manager_state (
  id uuid primary key default gen_random_uuid(), entry_id bigint not null check(entry_id>0),
  squad_snapshot_id uuid references public.fpl_squad_snapshots(id), season text not null references public.fpl_rule_sets(season),
  snapshot_gameweek integer not null check(snapshot_gameweek between 1 and 38), bank integer not null check(bank>=0),
  free_transfers integer not null check(free_transfers between 0 and 5), previous_free_hit_gameweek integer,
  chips jsonb not null, squad_confirmed boolean not null check(squad_confirmed),
  source text not null default 'MANUAL' check(source='MANUAL'), updated_at timestamptz not null default now()
);
create index fpl_manager_state_entry_date on public.fpl_manager_state(entry_id,updated_at desc);
create table public.fpl_squad_financials (
  manager_state_id uuid not null references public.fpl_manager_state(id), fpl_player_id bigint not null references public.fpl_players(fpl_player_id),
  purchase_price integer check(purchase_price>=0), selling_price integer not null check(selling_price>=0),
  current_market_price integer not null check(current_market_price>=0), player_data jsonb not null,
  source text not null default 'MANUAL' check(source='MANUAL'), market_source text not null default 'API' check(market_source='API'),
  updated_at timestamptz not null default now(), primary key(manager_state_id,fpl_player_id)
);
create table public.transfer_plans (
  id uuid primary key default gen_random_uuid(), entry_id bigint not null check(entry_id>0), name text not null check(length(trim(name)) between 1 and 100),
  base_squad_snapshot_id uuid references public.fpl_squad_snapshots(id), manager_state_id uuid not null references public.fpl_manager_state(id),
  starting_gameweek integer not null check(starting_gameweek between 1 and 38), baseline jsonb not null, rules jsonb not null,
  actions jsonb not null default '[]' check(jsonb_typeof(actions)='array'),
  archived boolean not null default false, active_ai boolean not null default false,
  revision integer not null default 1 check(revision>0), revalidation jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check(not archived or not active_ai)
);
create unique index one_ai_plan_per_entry on public.transfer_plans(entry_id) where active_ai and not archived;
create table public.transfer_plan_revisions (
  plan_id uuid not null references public.transfer_plans(id), revision integer not null,
  document jsonb not null, created_at timestamptz not null default now(), primary key(plan_id,revision)
);
create function public.record_transfer_plan_revision() returns trigger language plpgsql set search_path=public as $$
begin
  if TG_OP='UPDATE' then
    if new.baseline is distinct from old.baseline or new.rules is distinct from old.rules or new.manager_state_id<>old.manager_state_id or new.entry_id<>old.entry_id or new.starting_gameweek<>old.starting_gameweek or new.base_squad_snapshot_id is distinct from old.base_squad_snapshot_id then
      raise exception 'Plan baseline is immutable; create a new scenario to rebase';
    end if;
    if new.revision=old.revision then return new; end if;
  end if;
  insert into public.transfer_plan_revisions(plan_id,revision,document) values(new.id,new.revision,jsonb_build_object('name',new.name,'actions',new.actions,'archived',new.archived,'activeAi',new.active_ai));
  return new;
end $$;
create trigger transfer_plan_history after insert or update on public.transfer_plans for each row execute function public.record_transfer_plan_revision();

create function public.save_manager_finances(document jsonb) returns uuid language plpgsql security definer set search_path=public as $$
declare state_id uuid; player jsonb;
begin
  if jsonb_array_length(document->'players')<>15 then raise exception 'Exactly 15 financial records required'; end if;
  if document->>'squadSnapshotId' is not null and not exists(select 1 from public.fpl_squad_snapshots where id=(document->>'squadSnapshotId')::uuid and entry_id=(document->>'entryId')::bigint) then raise exception 'Squad snapshot belongs to another entry'; end if;
  insert into public.fpl_manager_state(entry_id,squad_snapshot_id,season,snapshot_gameweek,bank,free_transfers,previous_free_hit_gameweek,chips,squad_confirmed)
    values((document->>'entryId')::bigint,(document->>'squadSnapshotId')::uuid,document->>'season',(document->>'gameweek')::integer,(document->>'bank')::integer,(document->>'freeTransfers')::integer,(document->>'previousFreeHitGameweek')::integer,document->'chips',(document->>'confirmed')::boolean) returning id into state_id;
  for player in select value from jsonb_array_elements(document->'players') loop
    insert into public.fpl_squad_financials(manager_state_id,fpl_player_id,purchase_price,selling_price,current_market_price,player_data)
      values(state_id,(player->>'id')::bigint,(player->>'purchasePrice')::integer,(player->>'sellingPrice')::integer,(player->>'marketPrice')::integer,player);
  end loop;
  return state_id;
end $$;

create function public.save_transfer_plan(target_id uuid, expected_revision integer, document jsonb) returns jsonb language plpgsql security definer set search_path=public as $$
declare result public.transfer_plans; existing public.transfer_plans;
begin
  -- Entry-level lock serializes active-plan changes, even across distinct plans.
  perform pg_advisory_xact_lock((document->>'entryId')::bigint);
  if expected_revision>0 then
    select * into existing from public.transfer_plans where id=target_id and entry_id=(document->>'entryId')::bigint for update;
    if not found or existing.revision<>expected_revision then raise exception 'PLAN_CONFLICT: reload the latest saved plan'; end if;
  end if;
  if coalesce((document->>'activeAi')::boolean,false) then
    update public.transfer_plans set active_ai=false,revision=revision+1,updated_at=now() where entry_id=(document->>'entryId')::bigint and active_ai and id<>target_id;
  end if;
  if expected_revision=0 then
    if not exists(select 1 from public.fpl_manager_state where id=(document->'baseline'->>'id')::uuid and entry_id=(document->>'entryId')::bigint) then raise exception 'Manager baseline not found'; end if;
    insert into public.transfer_plans(id,entry_id,name,base_squad_snapshot_id,manager_state_id,starting_gameweek,baseline,rules,actions,archived,active_ai)
      values(target_id,(document->>'entryId')::bigint,document->>'name',(document->'baseline'->>'squadSnapshotId')::uuid,(document->'baseline'->>'id')::uuid,(document->>'startingGameweek')::integer,document->'baseline',document->'rules',document->'actions',false,coalesce((document->>'activeAi')::boolean,false)) returning * into result;
  else
    update public.transfer_plans set name=document->>'name',actions=document->'actions',archived=coalesce((document->>'archived')::boolean,false),active_ai=coalesce((document->>'activeAi')::boolean,false),revision=revision+1,updated_at=now() where id=target_id returning * into result;
  end if;
  return to_jsonb(result);
end $$;

alter table public.fpl_rule_sets enable row level security;
alter table public.fpl_events enable row level security;
alter table public.fpl_manager_state enable row level security;
alter table public.fpl_squad_financials enable row level security;
alter table public.transfer_plans enable row level security;
alter table public.transfer_plan_revisions enable row level security;
revoke all on public.fpl_rule_sets,public.fpl_events,public.fpl_manager_state,public.fpl_squad_financials,public.transfer_plans,public.transfer_plan_revisions from anon,authenticated;
grant all on public.fpl_rule_sets,public.fpl_events,public.fpl_manager_state,public.fpl_squad_financials,public.transfer_plans,public.transfer_plan_revisions to service_role;
revoke all on function public.save_manager_finances(jsonb),public.save_transfer_plan(uuid,integer,jsonb),public.record_transfer_plan_revision() from public,anon,authenticated;
grant execute on function public.save_manager_finances(jsonb),public.save_transfer_plan(uuid,integer,jsonb) to service_role;
