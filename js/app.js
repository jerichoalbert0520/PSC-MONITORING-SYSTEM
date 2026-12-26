const PSC={mods:{},user:null,state:{},
 register(k,c){this.mods[k]=c},
 esc:v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),
 isAdmin(){return this.user?.role==='Administrator'},
 canEdit(k){if(this.mods[k]?.readOnly)return false;return (k==='users'||k==='sessions'||k==='representatives'||k==='attendance')?this.isAdmin():this.user.role!=='Viewer'},
 canModify(k){return (k==='resolutions'||k==='motions')?this.isAdmin():this.canEdit(k)},
 toast(m,bad){const d=document.createElement('div');d.textContent=m;if(bad)d.className='bad';toast.append(d);setTimeout(()=>d.remove(),3000)},
 log(t){DB.set('activity',[{t,by:this.user.name,at:new Date().toLocaleString()},...DB.get('activity')].slice(0,30))},
 name(ref,id){const r=DB.get(ref).find(x=>x.id===id);return r?r[this.mods[ref].title1]:id?'(removed)':''},
 text(f,r){if(f.format)return f.format(r);if(f.k==='date'&&f.type==='date')return String(r[f.k]??'').slice(0,10);if(f.k==='startTime'&&!r[f.k]&&String(r.date||'').includes('T'))return String(r.date).slice(11,16);return f.ref?this.name(f.ref,r[f.k]):f.type==='file'?(r[f.k]?.name||''):f.type==='datetime-local'?String(r[f.k]??'').replace('T',' '):String(r[f.k]??'')},
 modal(html,noClose){dlg.classList.toggle('dlg-wide',/res-det-modal|two-col-form/.test(html));dlg.innerHTML=html+(noClose?'':'<p><button type="button" class="alt" onclick="dlg.close()">Close</button></p>');if(!dlg.open)dlg.showModal()},
 form(k,row={},done){if(!(row.id?this.canModify(k):this.canEdit(k)))return this.toast('Only Administrators can perform this action.',1);const m=this.mods[k],e=this.esc;
  const input=f=>{let v=row[f.k]??f.def??'';if(f.type==='date'&&v)v=String(v).slice(0,10);if(f.k==='startTime'&&!v&&String(row.date||'').includes('T'))v=String(row.date).slice(11,16);const a=`name="${f.k}" ${f.req&&!(f.type==='password'&&row.id)&&!(f.type==='file'&&v)?'required':''}`;
   if(f.options||f.ref){const raw=f.ref?DB.get(f.ref).map(x=>[x.id,x[this.mods[f.ref].title1]]):(typeof f.options==='function'?f.options():f.options).map(x=>[x,x]);const o=v&&!f.ref&&!raw.some(([i])=>String(i)===String(v))?[...raw,[v,v]]:raw;return `<select ${a}><option value="">Select</option>${o.map(([i,t])=>`<option value="${e(i)}" ${String(v)===String(i)?'selected':''}>${e(t)}</option>`).join('')}</select>`}
   if(f.type==='textarea')return `<textarea ${a} rows="3">${e(v)}</textarea>`;
   if(f.type==='file')return `<input type="file" ${a} accept="${f.accept||''}">${v?`<small>Current: ${e(v.name)}</small>`:''}`;
   return `<input type="${f.type||'text'}" ${a} value="${f.type==='password'?'':e(v)}">`};
  const cls=[m.upperForm?'upper-lbl':'',m.twoColForm?'two-col-form':''].filter(Boolean).join(' ');
  const fieldsHtml=m.fields.map(f=>`<label>${f.label}${f.req?' *':''}${input(f)}</label>`).join('');
  this.modal(`<form id="ff" class="${cls}"><h3>${row.id?'Edit':'Add'} ${m.one}</h3>${m.twoColForm?`<div class="ff-grid2">${fieldsHtml}</div>`:fieldsHtml}<div class="prof-act"><button>Save</button><button type="button" class="alt" onclick="dlg.close()">Close</button></div></form>`,true);
  ff.onsubmit=async ev=>{ev.preventDefault();const r={...row,id:row.id||DB.id()};
   for(const f of m.fields){const el=ff.elements[f.k];
    if(f.type==='file'){const file=el.files[0];if(!file)continue;if(file.size>500000)return this.toast('File must be under 500 KB.',1);
     r[f.k]=await new Promise(ok=>{const rd=new FileReader();rd.onload=()=>ok({name:file.name,data:rd.result});rd.readAsDataURL(file)})}
    else if(f.type==='password'){if(el.value){if(el.value.length<8)return this.toast('Password needs at least 8 characters.',1);r[f.k]=await DB.hash(el.value)}}
    else{r[f.k]=el.value.trim();if(f.req&&!r[f.k])return this.toast(f.label+' is required.',1)}}
   const all=DB.get(k),err=m.check?.(r,all.filter(x=>x.id!==r.id));if(err)return this.toast(err,1);
   const i=all.findIndex(x=>x.id===r.id);i<0?all.push(r):all[i]=r;
   if(!DB.set(k,all))return;this.log(`${row.id?'Updated':'Added'} ${m.one}`);dlg.close();this.toast('Saved.');done?done():this.render()}},
 view(k,r){const m=this.mods[k],e=this.esc;if(m.viewHtml){this.modal(m.viewHtml(r));m.onView?.(r);return}this.modal(`<h3>${m.one} details</h3><dl>${m.fields.filter(f=>f.type!=='password').map(f=>{const v=r[f.k];return `<dt>${f.label}</dt><dd>${f.type==='file'&&v?.data?.startsWith('data:')?(v.data.startsWith('data:image/')?`<img class="ph" src="${e(v.data)}" alt="">`:`<a download="${e(v.name)}" href="${e(v.data)}">${e(v.name)}</a>`):e(this.text(f,r))||'-'}</dd>`}).join('')}</dl>${m.extra?.(r)||''}`)},
 list(k){const m=this.mods[k],e=this.esc,sk=m.source||k,s=this.state[k]||={q:'',f:{},p:1,sort:null,dir:1},cols=m.fields.filter(f=>m.cols.includes(f.k)),dk=m.fields.find(f=>f.type?.startsWith('date'))?.k;
  if(m.noList){main.innerHTML=`<h1>${m.title}</h1>${m.top?.()||''}`;return m.after?.()}
  main.innerHTML=`<h1>${m.title}</h1>${m.top?.()||''}<div class="bar">${this.canEdit(k)&&!m.noAdd?`<button id="add">Add ${m.one}</button>`:''}<input id="q" placeholder="Search" value="${e(s.q)}">${m.fields.filter(f=>f.options||f.ref).map(f=>{const opts=f.ref?DB.get(f.ref).map(x=>[x.id,x[this.mods[f.ref].title1]]):(typeof f.options==='function'?f.options():f.options).map(x=>[x,x]);return `<select data-f="${f.k}" aria-label="${f.label}"><option value="">${m.upper?'ALL: ':'All: '}${f.label}</option>${opts.map(([i,t])=>`<option value="${e(i)}" ${s.f[f.k]===String(i)?'selected':''}>${e(t)}</option>`).join('')}</select>`}).join('')}${dk?`<input type="date" id="from" aria-label="Filter by date" value="${s.from||''}">`:''}${this.user.role!=='Staff'?'<button class="alt" id="csv">Export CSV</button><button class="alt" onclick="print()">Print</button>':''}</div><div id="tb"></div>`;
  const draw=()=>{let rows=DB.get(sk).filter(r=>m.fields.some(f=>f.type!=='password'&&this.text(f,r).toLowerCase().includes(s.q.toLowerCase()))&&Object.entries(s.f).every(([a,b])=>!b||String(r[a])===b)&&(!s.from||r[dk]?.slice(0,10)===s.from));
   const sf=cols.find(f=>f.k===s.sort);if(sf)rows.sort((a,b)=>this.text(sf,a).localeCompare(this.text(sf,b),undefined,{numeric:true})*s.dir);
   const pages=Math.ceil(rows.length/10)||1;s.p=Math.min(s.p,pages);
   const showAct=!(typeof m.hideActions==='function'?m.hideActions():m.hideActions);
   const body=m.renderGrid?m.renderGrid(rows.slice((s.p-1)*10,s.p*10),this.canModify(k)):`<div class="scroll"><table><tr>${cols.map(f=>`<th data-s="${f.k}">${f.label}${s.sort===f.k?(s.dir>0?' ▲':' ▼'):''}</th>`).join('')}${showAct?`<th class="act">${m.upper?'ACTIONS':'Actions'}</th>`:''}</tr>${rows.map((r,i)=>`<tr ${i<(s.p-1)*10||i>=s.p*10?'class="off"':''}>${cols.map(f=>{const val=r[f.k]??f.def??'';return `<td>${f.options&&!['office','district','position','officer'].includes(f.k)?`<span class="badge ${e(val)}">${e(val)}</span>`:e(this.text(f,r))}</td>`}).join('')}${showAct?`<td class="act" data-id="${e(r.id)}">${m.rowActions?m.rowActions(r)+' ':''}<button class="alt" data-a="view">View</button> ${this.canModify(k)?'<button data-a="edit">Edit</button> <button class="del" data-a="del">Delete</button>':''}</td>`:''}</tr>`).join('')||`<tr><td colspan="${cols.length+(showAct?1:0)}">No records found.</td></tr>`}</table></div>`;
   tb.innerHTML=`${body}<p class="pager">${rows.length} record(s), page ${s.p} of ${pages} <button class="alt" data-p="-1">Previous</button> <button class="alt" data-p="1">Next</button></p><style>@media screen{tr.off{display:none}}</style>`;this.rows=rows};
  draw();
  q.oninput=()=>{s.q=q.value;s.p=1;draw()};
  main.querySelectorAll('[data-f]').forEach(x=>x.onchange=()=>{s.f[x.dataset.f]=x.value;s.p=1;draw()});
  if(dk)from.onchange=()=>{s.from=from.value;s.p=1;draw()};
  const addBtn=document.getElementById('add');if(addBtn&&this.canEdit(k))addBtn.onclick=()=>this.form(k);
  const csvBtn=document.getElementById('csv');if(csvBtn)csvBtn.onclick=()=>{const cell=v=>'"'+(/^[=+\-@]/.test(v)?"'":'')+v.replace(/"/g,'""')+'"',fs=m.fields.filter(f=>f.type!=='password');
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+[fs.map(f=>cell(f.label)),...this.rows.map(r=>fs.map(f=>cell(this.text(f,r))))].join('\r\n')],{type:'text/csv'}));a.download=k+'.csv';a.click()};
  tb.onclick=ev=>{const t=ev.target,d=t.dataset;if(d.s){s.dir=s.sort===d.s?-s.dir:1;s.sort=d.s;return draw()}if(d.p){s.p=Math.max(1,s.p+ +d.p);return draw()}
   if(!d.a)return;const all=DB.get(sk),r=all.find(x=>x.id===t.closest('[data-id]')?.dataset.id);
   if(d.a==='view')this.view(k,r);else if(m.onAction?.(d.a,r,draw))return;else if(!this.canModify(k))return;else if(d.a==='edit')this.form(k,r);
   else if(k==='users'&&r.id===this.user.id)this.toast('You cannot delete your own account.',1);
   else if(confirm('Delete this record?')){DB.set(k,all.filter(x=>x!==r));this.log('Deleted '+m.one);this.toast('Deleted.');draw()}};
  m.after?.()},
 render(){this.stopScanner?.();const k=(location.hash.slice(1).split('?')[0])||'dashboard';nav.querySelectorAll('a').forEach(a=>a.classList.toggle('on',a.hash==='#'+k));
  if(k==='voting'&&this.voting)this.voting();
  else if(k==='scan-qr'&&this.isAdmin()&&this.scanQR)this.scanQR();
  else if(this.mods[k]&&!(k==='users'&&this.user.role!=='Administrator')&&!(k==='sessions'&&this.user.role==='Staff'))this.list(k);else this.dashboard()},
 async start(){await DB.seed();this.user=DB.get('users').find(u=>u.id===sessionStorage.psc);if(!this.user)return location='login.html';
  const ic=p=>`<svg class="nav-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
  const I={
   dash:ic('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/>'),
   res:ic('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>'),
   off:ic('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>'),
   rep:ic('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M15 9h3M15 13h3M6 16c.8-1.5 2-2 3-2s2.2.5 3 2"/>'),
   con:ic('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 11h8M8 15h8"/>'),
   att:ic('<path d="M20 6 9 17l-5-5"/>'),
   qr:ic('<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="4" height="4"/><rect x="13" y="7" width="4" height="4"/><rect x="7" y="13" width="4" height="4"/><path d="M13 13h4v4h-4"/>'),
   ses:ic('<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/>'),
   vote:ic('<path d="M5 13l4 4L19 7"/><rect x="3" y="3" width="18" height="18" rx="3"/>'),
   mot:ic('<path d="M17 4l3 3-3 3"/><path d="M4 7h16"/><path d="M7 20l-3-3 3-3"/><path d="M20 17H4"/>'),
   ev:ic('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 16V10M12 16V8M17 16v-4"/>'),
   usr:ic('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>')
  };
  const l=(k,i,t)=>`<a href="#${k}">${i}<span>${t}</span></a>`;
  const parlMenu=this.isAdmin()
   ?`<details open><summary>${I.ses}<span>Parliamentary System</span></summary><div class="nav-sub">${l('sessions',I.ses,'Sessions')}${l('scan-qr',I.qr,'Scan QR')}${l('voting',I.vote,'Voting Results')}${l('motions',I.mot,'Second the Motion')}</div></details>`
   :(this.user.role!=='Staff'?l('sessions',I.ses,'Parliamentary System'):'')+`<details open><summary>${I.vote}<span>Voting</span></summary><div class="nav-sub">${l('voting',I.vote,'Cast Vote')}${l('motions',I.mot,'Second the Motion')}</div></details>`;
  nav.innerHTML=l('dashboard',I.dash,'Dashboard')+l('resolutions',I.res,'Resolutions Passed')+`<details open><summary>${I.off}<span>PSC Members Office</span></summary><div class="nav-sub">${l('representatives',I.rep,'Representatives')}${l('contacts',I.con,'Contact Details')}</div></details>`+l('attendance',I.att,'Attendance Tracker')+parlMenu+l('evaluations',I.ev,'Meeting Evaluation')+(this.user.role==='Administrator'?l('users',I.usr,'Users'):'');
  const findMyRep=()=>{
   const reps=DB.get('representatives'),u=this.user;
   return reps.find(r=>(u.repId&&r.id===u.repId)||(r.userId&&r.userId===u.id)||(r.name||'').trim().toLowerCase()===(u.name||'').trim().toLowerCase())||null;
  };
  const drawUser=()=>{
   const rep=findMyRep();
   const pic=this.user.photo?.data||rep?.photo?.data||'';
   me.innerHTML=`${pic?`<img class="me-av" src="${this.esc(pic)}" alt="">`:'👤 '}<span>${this.esc(this.user.name)}</span><span class="me-caret">▾</span>`;
   me.title='Account options';
   const su=document.getElementById('side-user');
   if(su){const init=(this.user.name||this.user.role||'U').trim()[0].toUpperCase();const sub=this.user.role==='Administrator'?'System manager':(rep?.position||this.user.role);su.innerHTML=`<span class="side-av">${pic?`<img src="${this.esc(pic)}" alt="">`:this.esc(init)}</span><span class="side-uinfo"><b>${this.esc(this.user.name)}</b><small>${this.esc(sub)}</small></span>`}
  };
  drawUser();
  const up=DB.get('sessions').filter(x=>new Date(x.date+(x.startTime&&!String(x.date||'').includes('T')?'T'+x.startTime:''))>new Date()).length,pend=DB.get('resolutions').filter(x=>x.status==='Pending Implementation').length;
  bell.textContent='🔔 '+(up+pend);bell.onclick=()=>this.modal(`<h3>Notifications</h3><p>${up} upcoming meeting(s)<br>${pend} resolution(s) pending implementation</p>`);
  burger.onclick=()=>document.body.classList.toggle('closed');nav.onclick=e=>{if(e.target.closest('a')&&innerWidth<=800)document.body.classList.remove('closed')};
  out.onclick=()=>{delete sessionStorage.psc;location='login.html'};
  const EYE1='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE0='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-7 0-11-7-11-7a21.8 21.8 0 0 1 5.06-5.94M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 11 7 11 7a21.8 21.8 0 0 1-3.17 4.49"/><path d="M1 1l22 22"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/></svg>';

  const openEditProfile=()=>{
   const e=this.esc,u=this.user,rep=findMyRep();
   const curPhoto=u.photo?.data||rep?.photo?.data||'';
   const init=(u.name||u.role||'U').trim()[0].toUpperCase();
   this.modal(`<form id="pf" class="prof-form">
    <h3>Edit Profile</h3>
    <div class="prof-top">
     <div class="prof-av" id="pf-av">${curPhoto?`<img src="${e(curPhoto)}" alt="">`:`<span>${e(init)}</span>`}</div>
     <div class="prof-pic-ctl">
      <label>Profile Picture (max 500 KB)<input type="file" name="photo" accept="image/*"></label>
      ${curPhoto?'<label class="att-inline-chk"><input type="checkbox" name="rmphoto"> Remove current photo</label>':''}
     </div>
    </div>
    <div class="pf-grid2">
     <label>Full Name *<input name="name" required value="${e(u.name)}"></label>
     <label>Username *<input name="username" required value="${e(u.username)}"></label>
    </div>
    <div class="pf-grid2">
     <label>Position / Designation<select name="position"><option value="">Select Position / Designation</option>${[...new Set([...POSITIONS,...(rep?.position||u.position?[rep?.position||u.position]:[])])].map(p=>`<option value="${e(p)}" ${(rep?.position||u.position||'')===p?'selected':''}>${e(p)}</option>`).join('')}</select></label>
     <label>Office<select name="office"><option value="">Select Office</option>${[...new Set([...OFFICES,...(rep?.office||u.office?[rep?.office||u.office]:[])])].map(o=>`<option value="${e(o)}" ${(rep?.office||u.office||'')===o?'selected':''}>${e(o)}</option>`).join('')}</select></label>
    </div>
    <div class="pf-grid2">
     <label>Committee<select name="district"><option value="">Select Committee</option>${[...new Set([...COMMITTEES,...(rep?.district||u.district?[rep?.district||u.district]:[])])].map(c=>`<option value="${e(c)}" ${(rep?.district||u.district||'')===c?'selected':''}>${e(c)}</option>`).join('')}</select></label>
     <label>Contact Number<input name="phone" type="tel" value="${e(rep?.phone||u.phone||'')}" placeholder="e.g. 09171234567"></label>
    </div>
    <label>Email Address<input name="email" type="email" value="${e(rep?.email||u.email||'')}" placeholder="e.g. name@example.com"></label>
    <div class="prof-act">
     <button type="submit">Save Profile</button>
     <button type="button" class="alt" onclick="dlg.close()">Close</button>
    </div>
   </form>`,true);
   pf.photo.onchange=()=>{const f=pf.photo.files[0];if(!f)return;if(f.size>500000)return this.toast('Photo must be under 500 KB.',1);const rd=new FileReader();rd.onload=()=>{document.getElementById('pf-av').innerHTML=`<img src="${rd.result}" alt="">`};rd.readAsDataURL(f)};
   pf.onsubmit=async ev=>{
    ev.preventDefault();
    const name=pf.name.value.trim(),username=pf.username.value.trim();
    const position=pf.position.value.trim(),office=pf.office.value.trim(),district=pf.district.value.trim(),phone=pf.phone.value.trim(),email=pf.email.value.trim();
    if(!name||!username)return this.toast('Full Name and Username are required.',1);
    if(/\s/.test(username))return this.toast('Username cannot contain spaces.',1);
    const users=DB.get('users');
    if(users.some(x=>x.id!==u.id&&x.username.toLowerCase()===username.toLowerCase()))return this.toast('Username already exists.',1);
    let photo=pf.rmphoto?.checked?null:(u.photo||rep?.photo||null);
    const file=pf.photo.files[0];
    if(file){
     if(file.size>500000)return this.toast('Photo must be under 500 KB.',1);
     photo=await new Promise(ok=>{const rd=new FileReader();rd.onload=()=>ok({name:file.name,data:rd.result});rd.readAsDataURL(file)});
    }
    const updatedUser={...u,name,username,position,office,district,phone,email,photo};
    if(!DB.set('users',users.map(x=>x.id===u.id?updatedUser:x)))return;
    this.user=updatedUser;
    if(rep){
     const reps=DB.get('representatives').map(r=>r.id===rep.id?{...r,name,position:position||r.position,office,district,phone:phone||r.phone,email:email||r.email,photo}:r);
     DB.set('representatives',reps);
    }
    this.log('Updated profile for '+name);
    drawUser();
    dlg.close();
    this.toast('Profile saved.');
    this.render();
   };
  };

  const openChangePassword=()=>{
   this.modal(`<form id="pwf" class="prof-form">
    <h3>Change Password</h3>
    <label>Current Password *<span class="pw-wrap"><input name="o" type="password" required autocomplete="current-password" placeholder="Enter current password"><button type="button" class="pw-eye" aria-label="Show password">${EYE1}</button></span></label>
    <label>New Password *<span class="pw-wrap"><input name="p" type="password" required minlength="8" autocomplete="new-password" placeholder="At least 8 characters"><button type="button" class="pw-eye" aria-label="Show password">${EYE1}</button></span></label>
    <label>Confirm New Password *<span class="pw-wrap"><input name="p2" type="password" required minlength="8" autocomplete="new-password" placeholder="Re-enter new password"><button type="button" class="pw-eye" aria-label="Show password">${EYE1}</button></span></label>
    <div class="prof-act">
     <button type="submit">Update Password</button>
     <button type="button" class="alt" onclick="dlg.close()">Close</button>
    </div>
   </form>`,true);
   dlg.querySelectorAll('.pw-eye').forEach(btn=>btn.onclick=()=>{const inp=btn.previousElementSibling,show=inp.type==='password';inp.type=show?'text':'password';btn.innerHTML=show?EYE0:EYE1});
   pwf.onsubmit=async ev=>{
    ev.preventDefault();
    if(await DB.hash(pwf.o.value)!==this.user.password)return this.toast('Current password is wrong.',1);
    if(pwf.p.value.length<8)return this.toast('New password needs at least 8 characters.',1);
    if(pwf.p.value!==pwf.p2.value)return this.toast('New passwords do not match.',1);
    const updatedUser={...this.user,password:await DB.hash(pwf.p.value)};
    if(!DB.set('users',DB.get('users').map(x=>x.id===this.user.id?updatedUser:x)))return;
    this.user=updatedUser;
    this.log('Changed password');
    dlg.close();
    this.toast('Password updated.');
   };
  };

  const meMenu=document.getElementById('me-menu');
  const closeMenu=()=>{if(meMenu){meMenu.hidden=true;me.setAttribute('aria-expanded','false')}};
  me.onclick=ev=>{ev.stopPropagation();const open=meMenu.hidden;meMenu.hidden=!open;me.setAttribute('aria-expanded',String(open))};
  document.getElementById('m-prof').onclick=()=>{closeMenu();openEditProfile()};
  document.getElementById('m-pw').onclick=()=>{closeMenu();openChangePassword()};
  document.addEventListener('click',ev=>{if(meMenu&&!meMenu.hidden&&!ev.target.closest('.user-dd'))closeMenu()});
  document.addEventListener('keydown',ev=>{if(ev.key==='Escape')closeMenu()});
  document.getElementById('side-user')?.addEventListener('click',openEditProfile);
  onhashchange=()=>this.render();this.render()}
};
// field helper: key, label, extra settings
const F=(k,label,o={})=>({k,label,...o}),R={req:1};
PSC.register('users',{title:'Users',one:'user',title1:'name',cols:['name','username','role'],
 fields:[F('name','Name',R),F('username','Username',R),F('role','Role',{req:1,options:['Administrator','Staff','Viewer']}),F('password','Password',{type:'password',req:1})],
 check:(r,o)=>o.some(x=>x.username===r.username)&&'Username already exists.'});
