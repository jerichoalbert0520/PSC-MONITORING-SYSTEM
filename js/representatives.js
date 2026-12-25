const REP_AVATAR_SVG=`<svg class="rep-ph-svg" viewBox="0 0 240 220" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="No photo"><rect width="240" height="220" fill="#efede8"/><path d="M40 220c8-48 40-72 80-72s72 24 80 72z" fill="#5e5d5a"/><path d="M96 149l24 22 24-22-10-12h-28z" fill="#e6dcc6"/><path d="M114 166l6 28 6-28-6-7z" fill="#cf5761"/><circle cx="120" cy="88" r="44" fill="#fff" stroke="#666" stroke-width="2.5"/></svg>`;

PSC.register('representatives',{title:'Representatives',one:'representative',title1:'name',cols:['code','name','position','office','phone','email','status'],
 fields:[F('code','Representative ID',R),F('name','Full Name',R),F('position','Position / Designation',{req:1,options:POSITIONS}),F('office','Office',{options:OFFICES}),F('district','Committee',{options:COMMITTEES}),F('phone','Contact Number',{type:'tel',req:1}),F('email','Email Address',{type:'email',req:1}),F('photo','Representative Photo',{type:'file',accept:'image/*'}),F('status','Status',{req:1,options:['Active','Inactive']})],
 check:(r,o)=>o.some(x=>x.code===r.code)&&'Representative ID already exists.',
 renderGrid:(rows,canMod)=>{
  const e=PSC.esc;
  if(!rows.length)return '<div class="rep-empty">No representatives found.</div>';
  return `<div class="rep-cards">${rows.map(r=>{
   const hasImg=r.photo?.data?.startsWith('data:image/');
   const img=hasImg?`<img class="rep-card-img" src="${e(r.photo.data)}" alt="${e(r.name)}">`:REP_AVATAR_SVG;
   const roleLine=[r.position,r.office].filter(Boolean).join(' &middot; ');
   return `<article class="rep-card">
    <div class="rep-card-top">
     ${img}
     <span class="badge rep-card-st ${e(r.status)}">${e(r.status)}</span>
    </div>
    <div class="rep-card-body">
     <h3 class="rep-card-name">${e(r.name)}</h3>
     <p class="rep-card-desc">${roleLine?e(r.position)+(r.office?` &mdash; <strong>${e(r.office)}</strong>`:''):'PSC Representative'}${r.district?`<br><small>${e(r.district)}</small>`:''}</p>
     <div class="rep-card-meta">
      ${r.code?`<span>ID: ${e(r.code)}</span>`:''}
      ${r.email?`<span>${e(r.email)}</span>`:''}
     </div>
     <div class="rep-card-act" data-id="${e(r.id)}">
      <button type="button" class="rep-profile-btn" data-a="view">See Profile</button>
      ${canMod?'<button type="button" class="del" data-a="del">Delete</button>':''}
     </div>
    </div>
   </article>`;
  }).join('')}</div>`;
 },
 viewHtml:r=>{
  const e=PSC.esc,m=PSC.mods.representatives,u=PSC.user;
  const isOwn=Boolean(u&&((u.repId&&r.id===u.repId)||(r.userId&&r.userId===u.id)||((r.name||'').trim().toLowerCase()===(u.name||'').trim().toLowerCase())));
  const canToggle=PSC.isAdmin()||(u?.role==='Staff'&&isOwn);
  const active=r.status==='Active';
  const items=m.fields.filter(f=>f.k!=='photo'&&f.k!=='phone').map(f=>{
   const val=f.k==='status'
    ?(canToggle
      ?`<button type="button" id="rep-st-toggle" class="st-toggle${active?' on':''}" role="switch" aria-checked="${active}"><span class="st-track"><span class="st-knob"></span></span><span class="st-lbl">${active?'Active':'Inactive'}</span></button>`
      :`<span class="badge ${e(r.status)}">${e(r.status)}</span>`)
    :(e(PSC.text(f,r))||'-');
   return `<div class="rep-det-item"><div class="rep-det-lbl">${e(f.label)}</div><div class="rep-det-val">${val}</div></div>`;
  }).join('');
  return `<h3>Representative Details</h3><div class="rep-det-grid">${items}</div>${m.extra(r)}`;
 },
 onView:r=>{
  const btn=document.getElementById('rep-st-toggle'),u=PSC.user;
  const isOwn=Boolean(u&&((u.repId&&r.id===u.repId)||(r.userId&&r.userId===u.id)||((r.name||'').trim().toLowerCase()===(u.name||'').trim().toLowerCase())));
  if(!btn||(!PSC.isAdmin()&&!(u?.role==='Staff'&&isOwn)))return;
  btn.onclick=()=>{
   const all=DB.get('representatives');
   const idx=all.findIndex(x=>x.id===r.id);
   if(idx<0)return;
   const next=all[idx].status==='Active'?'Inactive':'Active';
   all[idx]={...all[idx],status:next};
   if(!DB.set('representatives',all))return;
   PSC.log(`Changed status of ${all[idx].name} to ${next}`);
   PSC.toast(`Status updated to ${next}.`);
   PSC.render();
   PSC.view('representatives',all[idx]);
  };
 },
 extra:r=>{const a=DB.get('attendance').filter(x=>x.member===r.id);return `<h3>Attendance record (${rate(a)})</h3>${a.map(x=>`<div>${PSC.esc(PSC.name('sessions',x.session))}: ${PSC.esc(x.status)}</div>`).join('')||'No attendance yet.'}`}});
