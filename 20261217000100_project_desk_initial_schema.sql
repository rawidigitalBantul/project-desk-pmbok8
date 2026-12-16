-- Project Desk schema. All objects use pd_ names to isolate this app
-- from the existing application tables in the selected Supabase project.
create schema if not exists pd_private;
revoke all on schema pd_private from public, anon;
grant usage on schema pd_private to authenticated;

create table public.pd_projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 160),
  methodology text not null default 'hybrid' check (methodology in ('scrum','kanban','agile','hybrid','predictive')),
  start_date date,
  target_end_date date,
  baseline_budget numeric(14,2),
  created_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (target_end_date is null or start_date is null or target_end_date >= start_date)
);

create table public.pd_project_members (
  project_id uuid not null references public.pd_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null default '',
  role text not null check (role in ('owner','pm','product_owner','sponsor','member','viewer')),
  added_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

create table public.pd_invitations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.pd_projects(id) on delete cascade,
  email text not null check (position('@' in email) > 1),
  role text not null check (role in ('pm','product_owner','sponsor','member','viewer')),
  status text not null default 'pending' check (status in ('pending','accepted','cancelled')),
  invited_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  accepted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  unique (project_id, email)
);

create table public.pd_sprints (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.pd_projects(id) on delete cascade,
  name text not null,
  goal text not null default '',
  start_date date,
  end_date date,
  status text not null default 'planned' check (status in ('planned','active','review','completed')),
  created_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  created_at timestamptz not null default now(),
  unique (project_id, name),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table public.pd_tasks (
  id text primary key,
  project_id uuid not null references public.pd_projects(id) on delete cascade,
  sprint_id uuid references public.pd_sprints(id) on delete set null,
  parent_id text,
  wbs text not null default '',
  title text not null,
  description text not null default '',
  acceptance_criteria text not null default '',
  status text not null default 'To Do' check (status in ('To Do','In Progress','In Review','Blocked','QA','Completed')),
  priority text not null default 'Medium' check (priority in ('Low','Medium','High','Urgent')),
  delivery_mode text not null default 'Hybrid' check (delivery_mode in ('Scrum','Kanban','Agile','Hybrid','Predictive')),
  start_date date,
  due_date date,
  effort_hours numeric(10,2) not null default 0 check (effort_hours >= 0),
  progress smallint not null default 0 check (progress between 0 and 100),
  assignee_id uuid references auth.users(id) on delete set null,
  created_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (due_date is null or start_date is null or due_date >= start_date)
);

create table public.pd_risks (
  id text primary key,
  project_id uuid not null references public.pd_projects(id) on delete cascade,
  title text not null,
  description text not null default '',
  probability smallint not null check (probability between 1 and 5),
  impact smallint not null check (impact between 1 and 5),
  response text not null default '',
  owner_id uuid references auth.users(id) on delete set null,
  status text not null default 'Open' check (status in ('Open','Mitigating','Accepted','Closed')),
  created_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.pd_gates (
  id text primary key,
  project_id uuid not null references public.pd_projects(id) on delete cascade,
  name text not null,
  planned_date date,
  decision_owner text not null default '',
  state text not null default 'Terencana' check (state in ('Terencana','Menunggu','Lulus','Ditolak','Dilewati')),
  evidence text not null default '',
  decision_note text not null default '',
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, name)
);

create table public.pd_pir_notes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.pd_projects(id) on delete cascade,
  question text not null,
  answer text not null default '',
  owner_id uuid references auth.users(id) on delete set null,
  created_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.pd_s_curve_snapshots (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.pd_projects(id) on delete cascade,
  snapshot_date date not null,
  planned_percent numeric(5,2) not null check (planned_percent between 0 and 100),
  actual_percent numeric(5,2) not null check (actual_percent between 0 and 100),
  planned_value numeric(14,2),
  earned_value numeric(14,2),
  note text not null default '',
  recorded_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  created_at timestamptz not null default now(),
  unique (project_id, snapshot_date)
);

create index pd_members_user_idx on public.pd_project_members(user_id, project_id);
create index pd_tasks_project_status_idx on public.pd_tasks(project_id, status);
create index pd_tasks_project_assignee_idx on public.pd_tasks(project_id, assignee_id);
create index pd_risks_project_status_idx on public.pd_risks(project_id, status);
create index pd_gates_project_date_idx on public.pd_gates(project_id, planned_date);
create index pd_s_curve_project_date_idx on public.pd_s_curve_snapshots(project_id, snapshot_date);

-- Internal role checks bypass membership-table RLS only inside this narrowly
-- scoped helper. The helper always binds the lookup to auth.uid().
create or replace function pd_private.has_project_role(target_project uuid, allowed_roles text[] default null)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1 from public.pd_project_members m
    where m.project_id = target_project
      and m.user_id = auth.uid()
      and (allowed_roles is null or m.role = any(allowed_roles))
  );
$$;

create or replace function pd_private.has_pending_invite(target_project uuid, target_role text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1 from public.pd_invitations i
    where i.project_id = target_project
      and lower(i.email) = lower(coalesce(auth.jwt() ->> 'email',''))
      and i.role = target_role
      and i.status = 'pending'
  );
$$;

revoke all on function pd_private.has_project_role(uuid,text[]) from public, anon;
revoke all on function pd_private.has_pending_invite(uuid,text) from public, anon;
grant execute on function pd_private.has_project_role(uuid,text[]) to authenticated;
grant execute on function pd_private.has_pending_invite(uuid,text) to authenticated;

create or replace function pd_private.guard_task_update()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if pd_private.has_project_role(old.project_id, array['owner','pm','product_owner']) then
    return new;
  end if;
  if pd_private.has_project_role(old.project_id, array['member'])
     and old.assignee_id = auth.uid()
     and (to_jsonb(new) - 'status' - 'progress' - 'updated_at') = (to_jsonb(old) - 'status' - 'progress' - 'updated_at') then
    return new;
  end if;
  raise exception 'Role cannot make this task change' using errcode = '42501';
end;
$$;

create or replace function pd_private.guard_gate_update()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if pd_private.has_project_role(old.project_id, array['owner','pm']) then
    return new;
  end if;
  if pd_private.has_project_role(old.project_id, array['sponsor'])
     and (to_jsonb(new) - 'state' - 'evidence' - 'decision_note' - 'decided_by' - 'decided_at' - 'updated_at')
       = (to_jsonb(old) - 'state' - 'evidence' - 'decision_note' - 'decided_by' - 'decided_at' - 'updated_at') then
    return new;
  end if;
  raise exception 'Role cannot make this gate change' using errcode = '42501';
end;
$$;

revoke all on function pd_private.guard_task_update() from public, anon, authenticated;
revoke all on function pd_private.guard_gate_update() from public, anon, authenticated;

create trigger pd_tasks_role_guard before update on public.pd_tasks
for each row execute function pd_private.guard_task_update();
create trigger pd_gates_role_guard before update on public.pd_gates
for each row execute function pd_private.guard_gate_update();

alter table public.pd_projects enable row level security;
alter table public.pd_project_members enable row level security;
alter table public.pd_invitations enable row level security;
alter table public.pd_sprints enable row level security;
alter table public.pd_tasks enable row level security;
alter table public.pd_risks enable row level security;
alter table public.pd_gates enable row level security;
alter table public.pd_pir_notes enable row level security;
alter table public.pd_s_curve_snapshots enable row level security;

create policy pd_projects_select on public.pd_projects for select to authenticated
using (created_by = auth.uid() or pd_private.has_project_role(id, null));
create policy pd_projects_insert on public.pd_projects for insert to authenticated
with check (created_by = auth.uid());
create policy pd_projects_update on public.pd_projects for update to authenticated
using (pd_private.has_project_role(id, array['owner','pm']))
with check (pd_private.has_project_role(id, array['owner','pm']));
create policy pd_projects_delete on public.pd_projects for delete to authenticated
using (pd_private.has_project_role(id, array['owner']));

create policy pd_members_select on public.pd_project_members for select to authenticated
using (pd_private.has_project_role(project_id, null));
create policy pd_members_insert on public.pd_project_members for insert to authenticated
with check (
  (user_id = auth.uid() and role = 'owner' and exists (
    select 1 from public.pd_projects p where p.id = project_id and p.created_by = auth.uid()
  ))
  or (user_id = auth.uid() and pd_private.has_pending_invite(project_id, role))
  or (pd_private.has_project_role(project_id, array['owner']) and role in ('pm','product_owner','sponsor','member','viewer'))
  or (pd_private.has_project_role(project_id, array['pm']) and role in ('product_owner','sponsor','member','viewer'))
);
create policy pd_members_delete on public.pd_project_members for delete to authenticated
using (pd_private.has_project_role(project_id, array['owner','pm']) and role <> 'owner');

create policy pd_invites_select on public.pd_invitations for select to authenticated
using (pd_private.has_project_role(project_id, null) or lower(email) = lower(coalesce(auth.jwt() ->> 'email','')));
create policy pd_invites_insert on public.pd_invitations for insert to authenticated
with check (invited_by = auth.uid() and pd_private.has_project_role(project_id, array['owner','pm']));
create policy pd_invites_update on public.pd_invitations for update to authenticated
using (pd_private.has_project_role(project_id, array['owner','pm']) or lower(email) = lower(coalesce(auth.jwt() ->> 'email','')))
with check (
  (pd_private.has_project_role(project_id, array['owner','pm']))
  or (lower(email) = lower(coalesce(auth.jwt() ->> 'email','')) and status = 'accepted' and accepted_by = auth.uid())
);
create policy pd_invites_delete on public.pd_invitations for delete to authenticated
using (pd_private.has_project_role(project_id, array['owner','pm']));

create policy pd_sprints_select on public.pd_sprints for select to authenticated
using (pd_private.has_project_role(project_id, null));
create policy pd_sprints_insert on public.pd_sprints for insert to authenticated
with check (created_by = auth.uid() and pd_private.has_project_role(project_id, array['owner','pm','product_owner']));
create policy pd_sprints_update on public.pd_sprints for update to authenticated
using (pd_private.has_project_role(project_id, array['owner','pm','product_owner']))
with check (pd_private.has_project_role(project_id, array['owner','pm','product_owner']));
create policy pd_sprints_delete on public.pd_sprints for delete to authenticated
using (pd_private.has_project_role(project_id, array['owner','pm']));

create policy pd_tasks_select on public.pd_tasks for select to authenticated
using (pd_private.has_project_role(project_id, null));
create policy pd_tasks_insert on public.pd_tasks for insert to authenticated
with check (created_by = auth.uid() and pd_private.has_project_role(project_id, array['owner','pm','product_owner']));
create policy pd_tasks_update on public.pd_tasks for update to authenticated
using (pd_private.has_project_role(project_id, array['owner','pm','product_owner']) or (assignee_id = auth.uid() and pd_private.has_project_role(project_id, array['member'])))
with check (pd_private.has_project_role(project_id, array['owner','pm','product_owner']) or (assignee_id = auth.uid() and pd_private.has_project_role(project_id, array['member'])));
create policy pd_tasks_delete on public.pd_tasks for delete to authenticated
using (pd_private.has_project_role(project_id, array['owner','pm']));

create policy pd_risks_select on public.pd_risks for select to authenticated
using (pd_private.has_project_role(project_id, null));
create policy pd_risks_insert on public.pd_risks for insert to authenticated
with check (created_by = auth.uid() and pd_private.has_project_role(project_id, array['owner','pm','product_owner']));
create policy pd_risks_update on public.pd_risks for update to authenticated
using (pd_private.has_project_role(project_id, array['owner','pm','product_owner']))
with check (pd_private.has_project_role(project_id, array['owner','pm','product_owner']));
create policy pd_risks_delete on public.pd_risks for delete to authenticated
using (pd_private.has_project_role(project_id, array['owner','pm']));

create policy pd_gates_select on public.pd_gates for select to authenticated
using (pd_private.has_project_role(project_id, null));
create policy pd_gates_insert on public.pd_gates for insert to authenticated
with check (pd_private.has_project_role(project_id, array['owner','pm']));
create policy pd_gates_update on public.pd_gates for update to authenticated
using (pd_private.has_project_role(project_id, array['owner','pm','sponsor']))
with check (pd_private.has_project_role(project_id, array['owner','pm','sponsor']));
create policy pd_gates_delete on public.pd_gates for delete to authenticated
using (pd_private.has_project_role(project_id, array['owner','pm']));

create policy pd_pir_select on public.pd_pir_notes for select to authenticated
using (pd_private.has_project_role(project_id, null));
create policy pd_pir_insert on public.pd_pir_notes for insert to authenticated
with check (created_by = auth.uid() and pd_private.has_project_role(project_id, array['owner','pm','product_owner','member']));
create policy pd_pir_update on public.pd_pir_notes for update to authenticated
using (created_by = auth.uid() or pd_private.has_project_role(project_id, array['owner','pm']))
with check (created_by = auth.uid() or pd_private.has_project_role(project_id, array['owner','pm']));
create policy pd_pir_delete on public.pd_pir_notes for delete to authenticated
using (pd_private.has_project_role(project_id, array['owner','pm']));

create policy pd_curve_select on public.pd_s_curve_snapshots for select to authenticated
using (pd_private.has_project_role(project_id, null));
create policy pd_curve_insert on public.pd_s_curve_snapshots for insert to authenticated
with check (recorded_by = auth.uid() and pd_private.has_project_role(project_id, array['owner','pm']));
create policy pd_curve_update on public.pd_s_curve_snapshots for update to authenticated
using (pd_private.has_project_role(project_id, array['owner','pm']))
with check (pd_private.has_project_role(project_id, array['owner','pm']));
create policy pd_curve_delete on public.pd_s_curve_snapshots for delete to authenticated
using (pd_private.has_project_role(project_id, array['owner']));

grant select, insert, update, delete on public.pd_projects, public.pd_project_members,
  public.pd_invitations, public.pd_sprints, public.pd_tasks, public.pd_risks,
  public.pd_gates, public.pd_pir_notes, public.pd_s_curve_snapshots to authenticated;
-- Invitation acceptance changes only these columns; role/email/project cannot be rewritten by invitees.
revoke update on public.pd_invitations from authenticated;
grant update (status, accepted_by, accepted_at) on public.pd_invitations to authenticated;
-- No client may change membership roles directly after a member has joined.
revoke update, delete on public.pd_project_members from authenticated;
grant delete on public.pd_project_members to authenticated;
