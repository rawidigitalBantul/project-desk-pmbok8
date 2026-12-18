/* Project Desk browser client. Only the publishable Supabase key is used here. */
(() => {
  const SUPABASE_URL = 'https://xbbxsvryptuwrxmcatdf.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_JL2862pWEJMiZcyReYkuaQ_lmBfFS2s';
  const SESSION_KEY = 'projectDesk.supabase.session';
  const state = { session:null, user:null, role:null, project:null, memberships:[], members:[], invitations:[], sprints:[], baseline:null, data:null, onLoad:null };
  const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clone = x => JSON.parse(JSON.stringify(x));
  const url = (path,query={}) => { const u=new URL(`${SUPABASE_URL}${path}`); for(const [k,v] of Object.entries(query))u.searchParams.set(k,v); return u; };
  function token(){return state.session?.access_token || ''}
  async function http(path,{method='GET',body,query={},prefer,auth=true}={}){
    const headers={apikey:SUPABASE_KEY,'Content-Type':'application/json'};
    if(auth&&token())headers.Authorization=`Bearer ${token()}`;
    else if(!auth)headers.Authorization=`Bearer ${SUPABASE_KEY}`;
    if(prefer)headers.Prefer=prefer;
    let res=await fetch(url(path,query),{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    if(res.status===401&&auth&&state.session?.refresh_token){await refresh();headers.Authorization=`Bearer ${token()}`;res=await fetch(url(path,query),{method,headers,body:body===undefined?undefined:JSON.stringify(body)});}
    const text=await res.text();let value=null;try{value=text?JSON.parse(text):null}catch{value=text}
    if(!res.ok)throw new Error(value?.message||value?.msg||value?.error_description||`Supabase request failed (${res.status})`);
    return value;
  }
  function storeSession(session){state.session=session;if(session)localStorage.setItem(SESSION_KEY,JSON.stringify(session));else localStorage.removeItem(SESSION_KEY)}
  async function refresh(){
    const old=state.session;if(!old?.refresh_token)throw new Error('Sesi masuk sudah berakhir. Silakan masuk lagi.');
    const value=await http('/auth/v1/token',{method:'POST',query:{grant_type:'refresh_token'},body:{refresh_token:old.refresh_token},auth:false});storeSession(value);return value;
  }
  function readHashSession(){
    if(!location.hash.includes('access_token='))return;
    const p=new URLSearchParams(location.hash.slice(1));const session={access_token:p.get('access_token'),refresh_token:p.get('refresh_token'),token_type:p.get('token_type')||'bearer',expires_in:Number(p.get('expires_in')||3600),expires_at:Math.floor(Date.now()/1000)+Number(p.get('expires_in')||3600)};
    storeSession(session);history.replaceState(null,'',location.pathname+location.search);
  }
  function addGate(){
    if(document.getElementById('pdAuthGate'))return;
    const el=document.createElement('div');el.id='pdAuthGate';el.className='modal show';el.style.zIndex='20';el.innerHTML=`<section class="dialog" style="max-width:520px"><div class="eyebrow">Project Desk · Supabase</div><h2 id="pdGateTitle">Masuk ke workspace</h2><p id="pdGateText" class="sub">Gunakan magic link lewat email. Data proyek hanya terlihat oleh anggota yang diundang.</p><form id="pdLoginForm"><label class="field full">Email<input id="pdEmail" type="email" required autocomplete="email" placeholder="nama@perusahaan.com"></label><div class="modal-actions"><button class="primary">Kirim magic link</button></div></form><div id="pdGateMessage" class="sub" style="margin-top:12px"></div><form id="pdCreateForm" class="hidden"><label class="field full">Nama proyek<input id="pdProjectName" required maxlength="160" value="ERP-Cloud · Implementasi"></label><label class="field full">Pendekatan<select id="pdMethod"><option value="hybrid">Hybrid</option><option value="scrum">Scrum</option><option value="kanban">Kanban</option><option value="agile">Agile</option><option value="predictive">Predictive</option></select></label><div class="modal-actions"><button class="primary">Buat workspace</button></div></form><div id="pdInvites"></div><div id="pdProjectList"></div></section>`;
    document.body.append(el);
    el.querySelector('#pdLoginForm').onsubmit=async e=>{e.preventDefault();const email=el.querySelector('#pdEmail').value.trim();const msg=el.querySelector('#pdGateMessage');msg.textContent='Mengirim magic link…';try{await http('/auth/v1/otp',{method:'POST',query:{redirect_to:location.href.split('#')[0]},body:{email,create_user:true},auth:false});msg.textContent='Magic link masuk sudah dikirim. Periksa Inbox dan Spam. Jika email belum muncul, kirim magic link lagi lewat formulir ini.'}catch(err){msg.textContent=err.message}};
    el.querySelector('#pdCreateForm').onsubmit=async e=>{e.preventDefault();try{await createProject(el.querySelector('#pdProjectName').value.trim(),el.querySelector('#pdMethod').value)}catch(err){el.querySelector('#pdGateMessage').textContent=err.message}};
  }
  function showGate(title,text){addGate();const el=document.getElementById('pdAuthGate');el.querySelector('#pdGateTitle').textContent=title;el.querySelector('#pdGateText').textContent=text;el.classList.add('show')}
  function hideGate(){document.getElementById('pdAuthGate')?.classList.remove('show')}
  async function getUser(){if(!token())return null;try{return await http('/auth/v1/user')}catch{return null}}
  function friendlyRole(r){return ({owner:'Owner',pm:'Project Manager',product_owner:'Product Owner',sponsor:'Sponsor',member:'Anggota Tim',viewer:'Viewer'})[r]||r}
  function localTasks(d){return (d.tasks||[]).map(t=>({...t,id:String(t.id),assignee_id:t.assignee_id||null}))}
  function localRisks(d){return (d.risks||[]).map(r=>({...r,id:String(r.id),prob:Number(r.prob??r.probability??3),impact:Number(r.impact??3),response:r.response||'',owner_id:r.owner_id||null}))}
  function localGates(d){return (d.gates||[]).map(g=>({...g,id:String(g.id||g.name)}))}
  function localPir(d){return (d.pir||[]).map(p=>({...p,id:p.id||crypto.randomUUID()}))}
  async function list(table,query){return await http(`/rest/v1/${table}`,{query:{select:'*',project_id:`eq.${state.project.id}`,...query}})||[]}
  async function loadProject(projectId){
    const m=state.memberships.find(x=>x.project_id===projectId);if(!m)throw new Error('Anda bukan anggota proyek ini.');
    const p=m.project||await http('/rest/v1/pd_projects',{query:{select:'*',id:`eq.${projectId}`}}).then(r=>r?.[0]);
    if(!p)throw new Error('Proyek tidak ditemukan.');state.project=p;state.role=m.role;
    const [members,tasks,risks,gates,pir,curve,sprints]=await Promise.all([
      list('pd_project_members'),list('pd_tasks'),list('pd_risks'),list('pd_gates'),list('pd_pir_notes'),list('pd_s_curve_snapshots'),list('pd_sprints')
    ]);
    state.members=members;state.sprints=sprints;state.baselineSprints=clone(sprints);
    const sprintName=new Map(sprints.map(x=>[x.id,x.name]));
    const person=new Map(members.map(x=>[x.user_id,x.display_name||x.email]));
    const loaded={tasks:tasks.map(t=>({id:t.id,parent_id:t.parent_id,wbs:t.wbs,title:t.title,owner:person.get(t.assignee_id)||'',priority:t.priority,status:t.status,start:t.start_date||'',finish:t.due_date||'',effort:Number(t.effort_hours||0),progress:Number(t.progress||0),method:t.delivery_mode,sprint:sprintName.get(t.sprint_id)||'Backlog',assignee_id:t.assignee_id,description:t.description,done:t.acceptance_criteria})),risks:risks.map(r=>({id:r.id,title:r.title,description:r.description,owner:person.get(r.owner_id)||'',owner_id:r.owner_id,prob:r.probability,impact:r.impact,response:r.response,status:r.status})),gates:gates.map(g=>({id:g.id,name:g.name,date:g.planned_date||'',owner:g.decision_owner,state:g.state,evidence:g.evidence,decision_note:g.decision_note,decided_by:g.decided_by})),pir:pir.map(x=>({id:x.id,q:x.question,a:x.answer,owner_id:x.owner_id})),curve:curve};
    state.data=loaded;state.baseline={tasks:clone(tasks),risks:clone(risks),gates:clone(gates),pir:clone(pir)};localStorage.setItem('projectDesk.currentProject',projectId);mountHeader();hideGate();state.onLoad?.({data:clone(loaded),role:m.role,project:p,user:state.user,members});
  }
  async function listMemberships(){return await http('/rest/v1/pd_project_members',{query:{select:'project_id,user_id,email,display_name,role,project:pd_projects(id,name,methodology,start_date,target_end_date)',user_id:`eq.${state.user.id}`,order:'added_at.asc'}})||[]}
  async function listInvitations(){return await http('/rest/v1/pd_invitations',{query:{select:'*',email:`ilike.${state.user.email}`,status:'eq.pending',order:'created_at.desc'}})||[]}
  async function acceptInvite(inv){
    await http('/rest/v1/pd_project_members',{method:'POST',body:{project_id:inv.project_id,user_id:state.user.id,email:state.user.email,display_name:state.user.user_metadata?.full_name||state.user.email,role:inv.role},prefer:'return=minimal'});
    await http('/rest/v1/pd_invitations',{method:'PATCH',query:{id:`eq.${inv.id}`},body:{status:'accepted',accepted_by:state.user.id,accepted_at:new Date().toISOString()},prefer:'return=minimal'});
    await afterLogin();
  }
  function gateProjectPicker(){
    const el=document.getElementById('pdAuthGate');const panel=el.querySelector('#pdProjectList');panel.innerHTML='';
    el.querySelector('#pdLoginForm').classList.add('hidden');
    el.querySelector('#pdCreateForm').classList.add('hidden');
    if(state.memberships.length){const canCreate=state.memberships.some(m=>['owner','pm'].includes(m.role));panel.innerHTML=`<h3 style="margin:18px 0 8px">Pilih proyek</h3>${state.memberships.map(m=>`<button class="pickProject" data-id="${esc(m.project_id)}" style="display:block;width:100%;margin:7px 0;text-align:left">${esc(m.project?.name||'Project')} · ${esc(friendlyRole(m.role))}</button>`).join('')}${canCreate?'<button id="pdNewProject" class="ghost" style="margin-top:8px">＋ Buat proyek baru</button>':'<p class="sub" style="margin-top:12px">Untuk membuat proyek baru, minta Owner menunjuk Anda sebagai Project Manager.</p>'}`;panel.querySelectorAll('.pickProject').forEach(b=>b.onclick=()=>loadProject(b.dataset.id).catch(err=>showMessage(err.message)));const create=panel.querySelector('#pdNewProject');if(create)create.onclick=()=>{el.querySelector('#pdCreateForm').classList.remove('hidden');el.querySelector('#pdProjectName').focus()}}
    else {el.querySelector('#pdGateTitle').textContent='Belum ada akses proyek';el.querySelector('#pdGateText').textContent=`Email ${state.user.email} sudah diverifikasi, tetapi belum terdaftar sebagai anggota proyek.`;el.querySelector('#pdGateMessage').textContent='Undangan proyek tidak mengirim email terpisah. Jika Owner/PM baru saja mengundang Anda, periksa lagi dengan tombol di bawah. Pastikan Anda masuk memakai alamat email yang diundang. Cek Inbox/Spam untuk magic link; jika belum ada email, minta link masuk baru dari formulir login.';panel.innerHTML='<div class="empty" style="padding:12px 0">Proyek akan muncul setelah undangan diterima.<br><button id="refreshInvites" class="ghost" style="margin-top:12px">↻ Periksa undangan lagi</button></div>';panel.querySelector('#refreshInvites').onclick=()=>afterLogin().catch(err=>showMessage(err.message))}
  }
  function showMessage(msg){const node=document.querySelector('#pdGateMessage');if(node)node.textContent=msg}
  async function createProject(name,methodology){
    if(!state.memberships.some(m=>['owner','pm'].includes(m.role)))throw new Error('Hanya Owner atau Project Manager yang dapat membuat proyek. Minta Owner mengundang Anda dengan role yang sesuai.');
    const [p]=await http('/rest/v1/pd_projects',{method:'POST',body:{name,methodology,created_by:state.user.id},prefer:'return=representation'});
    await http('/rest/v1/pd_project_members',{method:'POST',body:{project_id:p.id,user_id:state.user.id,email:state.user.email,display_name:state.user.user_metadata?.full_name||state.user.email,role:'owner'},prefer:'return=minimal'});
    state.memberships=await listMemberships();state.memberships[0]??={project_id:p.id,role:'owner',project:p};
    const fresh=clone(state.initial||{tasks:[],risks:[],gates:[],pir:[],curve:[]});
    const prefix=p.id.slice(0,8);fresh.tasks=localTasks(fresh).map(t=>({...t,id:`${prefix}-${t.id}`,assignee_id:t.assignee_id||state.members.find(m=>m.display_name===t.owner||m.email===t.owner)?.user_id||state.user.id}));fresh.risks=localRisks(fresh).map(r=>({...r,id:`${prefix}-${r.id}`,owner_id:r.owner_id||state.user.id}));fresh.gates=localGates(fresh).map(g=>({...g,id:`${prefix}-${g.id}`}));fresh.pir=localPir(fresh);fresh.curve=[];
    state.project=p;state.role='owner';state.members=[{project_id:p.id,user_id:state.user.id,email:state.user.email,display_name:state.user.user_metadata?.full_name||state.user.email,role:'owner'}];
    state.data={tasks:[],risks:[],gates:[],pir:[],curve:[]};state.baseline=clone(state.data);
    await syncData(fresh);
    await loadProject(p.id);
  }
  function mountHeader(){
    const ownerSelect=document.querySelector('#taskForm select[name=owner]');if(ownerSelect)ownerSelect.innerHTML=state.members.map(m=>`<option value="${esc(m.user_id)}">${esc(m.display_name||m.email)}</option>`).join('');
    const select=document.getElementById('projectPick');if(select){select.innerHTML=state.memberships.map(m=>`<option value="${esc(m.project_id)}" ${m.project_id===state.project?.id?'selected':''}>${esc(m.project?.name||state.project?.name||'Project')}</option>`).join('');select.onchange=()=>loadProject(select.value).catch(err=>showMessage(err.message))}
    const badge=document.getElementById('accountBadge');if(badge)badge.textContent=`${state.user.email} · ${friendlyRole(state.role)}`;
    const avatar=document.getElementById('avatar');if(avatar)avatar.textContent=(state.user.user_metadata?.full_name||state.user.email||'PD').split(/[ @._-]/).filter(Boolean).slice(0,2).map(x=>x[0]).join('').toUpperCase();
    const add=document.getElementById('quickAdd'),create=document.getElementById('newBtn');const manager=['owner','pm','product_owner'].includes(state.role);if(add)add.classList.toggle('hidden',!manager);if(create)create.classList.toggle('hidden',!manager);const capture=document.getElementById('captureCurve');if(capture)capture.classList.toggle('hidden',!['owner','pm'].includes(state.role));
  }
  async function afterLogin(){
    state.user=await getUser();if(!state.user){storeSession(null);showGate('Masuk ke workspace','Masukkan email untuk menerima magic link.');return}
    state.memberships=await listMemberships();state.invitations=await listInvitations();
    const inviteBox=document.querySelector('#pdInvites');if(inviteBox){inviteBox.innerHTML=state.invitations.length?`<h3 style="margin:18px 0 8px">Undangan proyek</h3>${state.invitations.map(i=>`<div class="listitem"><div><strong>${esc(i.role)}</strong><small>${esc(i.email)}</small></div><button class="primary acceptInvite" data-id="${esc(i.id)}">Terima</button></div>`).join('')}`:'';inviteBox.querySelectorAll('.acceptInvite').forEach(b=>b.onclick=()=>{const inv=state.invitations.find(x=>x.id===b.dataset.id);acceptInvite(inv).catch(err=>showMessage(err.message))})}
    if(state.memberships.length){const last=localStorage.getItem('projectDesk.currentProject');const choice=state.memberships.find(x=>x.project_id===last)||state.memberships[0];await loadProject(choice.project_id)}else showGate('Belum ada akses proyek',`Email ${state.user.email} sudah terverifikasi, tetapi belum terdaftar sebagai anggota proyek. Minta Owner atau Project Manager mengundang email ini.`);
    gateProjectPicker();
  }
  function rowsFor(data){
    const sprintNames=[...new Set((data.tasks||[]).map(t=>t.sprint).filter(n=>n&&n!=='Done'&&n!=='Backlog'))];
    return {sprintNames,tasks:localTasks(data),risks:localRisks(data),gates:localGates(data),pir:localPir(data)};
  }
  function equal(a,b){return JSON.stringify(a)===JSON.stringify(b)}
  async function writeChanged(table,rows,baselineRows,primary='id'){
    const before=new Map((baselineRows||[]).map(r=>[String(r[primary]),r]));const now=new Map(rows.map(r=>[String(r[primary]),r]));
    for(const [key,row] of now){if(!before.has(key)||!Object.keys(row).every(k=>String(row[k]??'')===String(before.get(key)[k]??''))){await http(`/rest/v1/${table}`,{method:'POST',query:{on_conflict:primary},body:row,prefer:'resolution=merge-duplicates,return=minimal'})}}
    for(const [key,row] of before){if(!now.has(key)){await http(`/rest/v1/${table}`,{method:'DELETE',query:{[primary]:`eq.${key}`,project_id:`eq.${state.project.id}`},prefer:'return=minimal'})}}
  }
  async function syncData(data){
    if(!state.project||!state.user)throw new Error('Pilih proyek terlebih dahulu.');const r=rowsFor(data),byName=new Map(state.sprints.map(x=>[x.name,x]));
    for(const name of r.sprintNames){let sprint=byName.get(name);if(!sprint){sprint={id:crypto.randomUUID(),project_id:state.project.id,name,goal:'',status:'planned'};byName.set(name,sprint)}}const sprintRows=[...byName.values()];
    await writeChanged('pd_sprints',sprintRows,state.baselineSprints||[]);
    state.sprints=[...byName.values()];const sprintId=new Map(state.sprints.map(x=>[x.name,x.id]));
    const taskRows=r.tasks.map(t=>({id:String(t.id),project_id:state.project.id,sprint_id:sprintId.get(t.sprint)||null,parent_id:t.parent_id||null,wbs:t.wbs||'',title:t.title,description:t.description||'',acceptance_criteria:t.done||'',status:t.status,priority:t.priority,delivery_mode:t.method||'Hybrid',start_date:t.start||null,due_date:t.finish||null,effort_hours:Number(t.effort||0),progress:Number(t.progress||0),assignee_id:t.assignee_id||state.members.find(m=>m.display_name===t.owner||m.email===t.owner)?.user_id||null}));
    const riskRows=r.risks.map(x=>({id:String(x.id),project_id:state.project.id,title:x.title,description:x.description||'',probability:Number(x.prob),impact:Number(x.impact),response:x.response||'',owner_id:x.owner_id||state.members.find(m=>m.display_name===x.owner||m.email===x.owner)?.user_id||null,status:x.status||'Open'}));
    const gateRows=r.gates.map(x=>({id:String(x.id),project_id:state.project.id,name:x.name,planned_date:x.date||null,decision_owner:x.owner||'',state:x.state,evidence:x.evidence||'',decision_note:x.decision_note||'',decided_by:x.decided_by||null}));
    const pirRows=r.pir.map(x=>({id:x.id,project_id:state.project.id,question:x.q,answer:x.a||'',owner_id:x.owner_id||null}));
    const baseline=state.baseline||{tasks:[],risks:[],gates:[],pir:[]};
    await writeChanged('pd_tasks',taskRows,baseline.tasks||[]);
    await writeChanged('pd_risks',riskRows,baseline.risks||[]);
    await writeChanged('pd_gates',gateRows,baseline.gates||[]);
    await writeChanged('pd_pir_notes',pirRows,baseline.pir||[]);
    state.baseline={tasks:clone(taskRows),risks:clone(riskRows),gates:clone(gateRows),pir:clone(pirRows)};state.baselineSprints=clone(sprintRows);state.data=data;
    localStorage.setItem('projectDesk.cache',JSON.stringify({projectId:state.project.id,data}));
  }
  function attachTeamPanel(){
    const host=document.getElementById('view-team');if(!host||!state.project)return;host.querySelector('#teamAccessPanel')?.remove();
    const canInvite=['owner','pm'].includes(state.role);const el=document.createElement('div');el.id='teamAccessPanel';el.className='panel';el.style.marginTop='14px';el.innerHTML=`<h2>Anggota & role Supabase</h2><p class="sub">RLS memeriksa role setiap permintaan. Undang email; anggota harus masuk dengan email yang sama untuk menerima akses.</p>${canInvite?`<form id="pdInviteForm" class="toolbar"><input name="email" type="email" required placeholder="email anggota"><select name="role"><option value="member">Anggota Tim</option><option value="product_owner">Product Owner</option><option value="sponsor">Sponsor</option><option value="viewer">Viewer</option><option value="pm">Project Manager</option></select><button class="primary">Undang</button></form>`:''}<div class="list">${state.members.map(m=>`<div class="listitem"><div><strong>${esc(m.display_name||m.email)}</strong><small>${esc(m.email)}</small></div><span class="pill">${esc(friendlyRole(m.role))}</span></div>`).join('')}</div><div id="pdInviteStatus" class="sub" style="margin-top:10px"></div>`;
    host.prepend(el);const form=el.querySelector('#pdInviteForm');if(form)form.onsubmit=async e=>{e.preventDefault();const fd=new FormData(form);try{await http('/rest/v1/pd_invitations',{method:'POST',body:{project_id:state.project.id,email:String(fd.get('email')).trim(),role:fd.get('role'),invited_by:state.user.id},prefer:'return=minimal'});el.querySelector('#pdInviteStatus').textContent='Undangan tersimpan di aplikasi; email undangan tidak dikirim otomatis. Beri tahu anggota untuk membuka Project Desk dan masuk dengan email ini. Magic link masuk bisa ada di Inbox atau Spam. Jika link lama sudah dipakai/kedaluwarsa, minta magic link baru dari formulir masuk. Setelah masuk, anggota perlu menerima undangan di aplikasi.';form.reset()}catch(err){el.querySelector('#pdInviteStatus').textContent=err.message}};
  }
  async function recordSnapshot(data){
    const total=data.tasks.reduce((s,t)=>s+Number(t.effort||0),0)||1;const earned=data.tasks.reduce((s,t)=>s+Number(t.effort||0)*Number(t.progress||0)/100,0);const now=new Date(),today=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
    const [row]=await http('/rest/v1/pd_s_curve_snapshots',{method:'POST',query:{on_conflict:'project_id,snapshot_date'},body:{project_id:state.project.id,snapshot_date:today,planned_percent:plannedPercent(data,today),actual_percent:earned/total*100,earned_value:earned,recorded_by:state.user.id},prefer:'resolution=merge-duplicates,return=representation'});
    data.curve=data.curve||[];const i=data.curve.findIndex(x=>x.snapshot_date===today);if(i>=0)data.curve[i]=row;else data.curve.push(row);state.baseline=clone({...state.baseline,curve:data.curve});return row;
  }
  function plannedPercent(data,day){const tasks=data.tasks||[];let total=0,planned=0;for(const t of tasks){const e=Number(t.effort||0);total+=e;if(!t.start||!t.finish)continue;const a=new Date(`${t.start}T00:00:00Z`),b=new Date(`${t.finish}T00:00:00Z`),d=new Date(`${day}T00:00:00Z`);planned+=d<=a?0:d>=b?e:e*(d-a)/(b-a||1)}return total?planned/total*100:0}
  async function initialize(initial,onLoad){
    state.initial=clone(initial);state.onLoad=onLoad;readHashSession();addGate();
    document.getElementById('pdAuthGate').querySelector('#pdCreateForm').classList.add('hidden');
    const cached=localStorage.getItem(SESSION_KEY);
    if(!state.session&&cached){try{storeSession(JSON.parse(cached))}catch{localStorage.removeItem(SESSION_KEY)}}
    const signout=document.getElementById('signOut');
    if(signout)signout.onclick=async()=>{document.body.classList.add('auth-pending');try{if(token())await http('/auth/v1/logout',{method:'POST'})}catch{}storeSession(null);state.user=null;state.project=null;state.memberships=[];state.members=[];showGate('Masuk ke workspace','Masukkan email untuk menerima magic link.')};
    await afterLogin();
  }
  window.ProjectDeskBackend={initialize,loadProject,sync:syncData,recordSnapshot,attachTeamPanel,get user(){return state.user},get role(){return state.role},get project(){return state.project},get userId(){return state.user?.id},get members(){return state.members},friendlyRole};
})();
