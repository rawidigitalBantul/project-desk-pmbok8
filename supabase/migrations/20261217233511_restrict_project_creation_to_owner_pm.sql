-- Only established project Owners and PMs may create additional projects.
-- New authenticated users must first receive and accept a project invitation.
drop policy if exists pd_projects_insert on public.pd_projects;

create policy pd_projects_insert
on public.pd_projects
for insert
to authenticated
with check (
  created_by = auth.uid()
  and exists (
    select 1
    from public.pd_project_members m
    where m.user_id = auth.uid()
      and m.role in ('owner', 'pm')
  )
);
