// Late counts as attended; Excused is left out of the percentage.
function rate(a){const n=a.filter(x=>x.status!=='Excused').length;return n?Math.round(a.filter(x=>x.status==='Present'||x.status==='Late').length/n*100)+'%':'n/a'}
const STATUSES=['Present','Absent','Late','Excused'];
const QUARTERS=[1,2,3,4];

const AttBoard=(()=>{
  const st=()=>PSC.state.attBoard||={office:'',year:2027,quarter:1,session:''};
  const qOf=d=>{if(!d)return 0;const m=parseInt(String(d).slice(5,7),10);return m>=1&&m<=12?Math.ceil(m/3):0};
  const yOf=d=>d?parseInt(String(d).slice(0,4),10):0;
  const initials=name=>(name||'OF').trim().split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'OF';

  function getOffices(){
    const saved=DB.get('offices');
    const byKey=new Map();
    for(const o of saved){
      const k=(o.name||'').trim().toLowerCase();
      if(k)byKey.set(k,{...o,name:o.name.trim()});
    }
    for(const nm of OFFICES){
      const k=nm.toLowerCase();
      if(!byKey.has(k))byKey.set(k,{id:'def_'+k,name:nm,subtitle:'',logo:null,derived:true});
    }
    for(const r of DB.get('representatives')){
      const nm=(r.office||'').trim();
      const k=nm.toLowerCase();
      if(nm&&!byKey.has(k))byKey.set(k,{id:'rep_'+k,name:nm,subtitle:'',logo:null,derived:true});
    }
    return [...byKey.values()].sort((a,b)=>a.name.localeCompare(b.name));
  }

  function ensureQuarterSession(year,q){
    const ses=DB.get('sessions');
    const existing=ses.find(s=>yOf(s.date)===year&&qOf(s.date)===q);
    if(existing)return existing;
    const m=String((q-1)*3+1).padStart(2,'0');
    const created={
      id:DB.id(),
      number:`Q${q}-${year}`,
      title:`Q${q} ${year} Regular Meeting`,
      type:'Regular',
      date:`${year}-${m}-15`,
      startTime:'09:00',
      venue:'PSC Conference Hall',
      officer:'',
      secretary:'',
      sessionStatus:'Scheduled'
    };
    ses.push(created);
    DB.set('sessions',ses);
    return created;
  }

  function buildQrUrl(officeName,year,q,sessionId){
    const base=location.href.split('#')[0];
    const params=new URLSearchParams({qr:'1',office:officeName||'',year:String(year),q:String(q)});
    if(sessionId)params.set('session',sessionId);
    const full=`${base}#attendance?${params.toString()}`;
    return full.length<=220?full:`PSC-ATTEND|${officeName||''}|Q${q}|${year}|${sessionId||''}`;
  }

  function recordStatus(memberId,year,q,status,sessionId){
    const ses=sessionId?DB.get('sessions').find(s=>s.id===sessionId):ensureQuarterSession(year,q);
    if(!ses)return;
    const date=ses.date.slice(0,10);
    let all=DB.get('attendance');
    all=all.filter(x=>!(x.session===ses.id&&x.member===memberId));
    all.push({id:DB.id(),date,session:ses.id,member:memberId,status});
    DB.set('attendance',all);
    PSC.log(`Marked ${PSC.name('representatives',memberId)} as ${status} (Q${q} ${year})`);
  }

  function openOfficeModal(office){
    const e=PSC.esc;
    const isEdit=Boolean(office&&!office.placeholder);
    PSC.modal(`<form id="of">
      <h3>${isEdit?'Edit Office & Logo':'Add Office'}</h3>
      <label>Office Name *<input name="name" required value="${e(office?.name||'')}" placeholder="e.g. Office of the Secretariat"></label>
      <label>Office Description / Division<input name="subtitle" value="${e(office?.subtitle||'')}" placeholder="e.g. Parliamentary Support Division"></label>
      <label>Office Logo (Image, max 500 KB)<input type="file" name="logo" accept="image/*">${office?.logo?.data?`<div class="att-logo-prev"><img src="${e(office.logo.data)}" alt="Current logo"><label class="att-inline-chk"><input type="checkbox" name="rmlogo"> Remove current logo</label></div>`:''}</label>
      <div class="att-modal-act"><button>Save Office</button>${isEdit&&!office.derived?'<button type="button" class="del" id="del-office">Delete Office</button>':''}</div>
    </form>`);
    const delBtn=document.getElementById('del-office');
    if(delBtn)delBtn.onclick=()=>{
      if(!confirm(`Remove office "${office.name}" from saved offices?`))return;
      DB.set('offices',DB.get('offices').filter(x=>x.id!==office.id));
      if(st().office===office.name)st().office='';
      PSC.log('Deleted office '+office.name);
      dlg.close();PSC.toast('Office removed.');PSC.render();
    };
    of.onsubmit=async ev=>{
      ev.preventDefault();
      const name=of.name.value.trim(),subtitle=of.subtitle.value.trim();
      if(!name)return PSC.toast('Office Name is required.',1);
      let logo=of.rmlogo?.checked?null:(office?.logo||null);
      const file=of.logo.files[0];
      if(file){
        if(file.size>500000)return PSC.toast('Logo image must be under 500 KB.',1);
        logo=await new Promise(ok=>{const rd=new FileReader();rd.onload=()=>ok({name:file.name,data:rd.result});rd.readAsDataURL(file)});
      }
      const list=DB.get('offices');
      const oldName=isEdit?office.name:null;
      const idx=list.findIndex(x=>(office&&!office.derived&&x.id===office.id)||x.name.toLowerCase()===name.toLowerCase());
      const entry={id:idx>=0?list[idx].id:DB.id(),name,subtitle,logo};
      if(idx>=0)list[idx]=entry;else list.push(entry);
      if(!DB.set('offices',list))return;
      if(oldName&&oldName!==name){
        const reps=DB.get('representatives').map(r=>(r.office||'').trim().toLowerCase()===oldName.toLowerCase()?{...r,office:name}:r);
        DB.set('representatives',reps);
      }
      st().office=name;
      PSC.log(`${isEdit?'Updated':'Added'} office ${name}`);
      dlg.close();PSC.toast('Office saved.');PSC.render();
    };
  }

  function openQrPoster(office,year,q,sessionId){
    const e=PSC.esc;
    const ses=DB.get('sessions').find(s=>s.id===sessionId);
    const url=buildQrUrl(office?.name||'',year,q,sessionId);
    const logoHtml=office?.logo?.data
      ?`<img src="${e(office.logo.data)}" alt="${e(office.name)} logo">`
      :`<span>${e(initials(office?.name||'PSC'))}</span>`;
    PSC.modal(`<div class="att-qr-poster">
      <div class="att-logo att-logo-sm">${logoHtml}</div>
      <h3>${e(office?.name||'PSC Attendance')}</h3>
      <p class="att-muted">QR Code for Attendance &middot; Q${q} ${year}${ses?` &middot; ${e(ses.title)}`:''}</p>
      <div class="att-qr-big">${QRCode.svg(url,230)}</div>
      <p class="att-qr-url"><input id="qr-link-val" readonly value="${e(url)}"></p>
      <div class="att-modal-act">
        <button type="button" id="qr-copy">Copy Link</button>
        <button type="button" class="alt" id="qr-print">Print QR</button>
        ${PSC.canEdit('attendance')?'<button type="button" id="qr-open-ci">Open Check-In</button>':''}
      </div>
    </div>`);
    document.getElementById('qr-copy').onclick=()=>{
      const inp=document.getElementById('qr-link-val');
      inp.select();
      navigator.clipboard?.writeText(inp.value).catch(()=>{});
      PSC.toast('Attendance link copied.');
    };
    document.getElementById('qr-print').onclick=()=>{
      const w=window.open('','_blank','width=460,height=600');
      if(!w)return print();
      w.document.write(`<!doctype html><html><head><title>Attendance QR - ${e(office?.name||'PSC')}</title><style>body{font-family:'Source Sans 3',sans-serif;text-align:center;padding:32px;color:#12284b}h1{margin:8px 0 4px}p{color:#4b5a73;margin:0 0 18px}.logo{width:76px;height:76px;border-radius:50%;margin:0 auto 10px;border:3px solid #c59d3f;overflow:hidden;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:24px;background:#f3f5f8}.logo img{width:100%;height:100%;object-fit:cover}.box{display:inline-block;padding:16px;border:2px solid #12284b;border-radius:12px}</style></head><body><div class="logo">${logoHtml}</div><h1>${e(office?.name||'PSC Attendance')}</h1><p>Q${q} ${year}${ses?' &mdash; '+e(ses.title):''}</p><div class="box">${QRCode.svg(url,260)}</div><p style="margin-top:16px">Scan QR Code for Attendance</p><script>onload=()=>{print();close()}<\/script></body></html>`);
      w.document.close();
    };
    const ci=document.getElementById('qr-open-ci');
    if(ci)ci.onclick=()=>{dlg.close();openCheckInModal(office?.name||'',year,q,sessionId)};
  }

  function openCheckInModal(officeName,year,q,sessionId){
    const e=PSC.esc;
    const allReps=DB.get('representatives').filter(r=>r.status==='Active');
    const officeReps=officeName?allReps.filter(r=>(r.office||'').trim().toLowerCase()===officeName.trim().toLowerCase()):allReps;
    const reps=officeReps.length?officeReps:allReps;
    const qSessions=DB.get('sessions').filter(s=>yOf(s.date)===year&&qOf(s.date)===q);
    PSC.modal(`<form id="qci">
      <h3>QR Attendance Check-In</h3>
      <p class="att-muted">${e(officeName||'All Offices')} &middot; <strong>Q${q} ${year}</strong></p>
      ${reps.length?`
        <label>Representative *
          <select name="member" required>
            <option value="">Select representative</option>
            ${reps.map(r=>`<option value="${e(r.id)}">${e(r.name)}${r.code?` (${e(r.code)})`:''}</option>`).join('')}
          </select>
        </label>
        <label>Or Enter Representative ID
          <input name="code" placeholder="Optional: match by Representative ID">
        </label>
        <label>Meeting / Session (Q${q} ${year})
          <select name="session">
            <option value="">Auto: Q${q} ${year} Regular Meeting</option>
            ${qSessions.map(s=>`<option value="${e(s.id)}" ${s.id===sessionId?'selected':''}>${e(s.title)} (${e(s.date.slice(0,10))})</option>`).join('')}
          </select>
        </label>
        <label>Attendance Status
          <select name="status">${STATUSES.map(s=>`<option value="${s}">${s}</option>`).join('')}</select>
        </label>
        <button>Confirm Check-In</button>
      `:`<p>No active representatives found yet. Add a representative first under <strong>Representatives</strong>.</p>`}
    </form>`);
    if(!reps.length)return;
    qci.code.oninput=()=>{
      const val=qci.code.value.trim().toLowerCase();
      if(!val)return;
      const found=allReps.find(r=>(r.code||'').trim().toLowerCase()===val);
      if(found)qci.member.value=found.id;
    };
    qci.onsubmit=ev=>{
      ev.preventDefault();
      let mid=qci.member.value;
      if(!mid&&qci.code.value.trim()){
        const found=allReps.find(r=>(r.code||'').trim().toLowerCase()===qci.code.value.trim().toLowerCase());
        if(found)mid=found.id;
      }
      if(!mid)return PSC.toast('Please select a representative.',1);
      recordStatus(mid,year,q,qci.status.value,qci.session.value||null);
      dlg.close();
      PSC.toast('QR Attendance recorded.');
      if(location.hash.includes('?qr='))history.replaceState(null,'','#attendance');
      PSC.render();
    };
  }

  function renderHtml(){
    const e=PSC.esc,s=st(),canEdit=PSC.canEdit('attendance');
    const offices=getOffices();
    if(s.office&&!offices.some(o=>o.name===s.office))s.office='';
    if(!s.office&&offices.length)s.office=offices[0].name;
    const activeOffice=offices.find(o=>o.name===s.office)||{name:'Name of Office',subtitle:'Add an office or assign offices to representatives',logo:null,placeholder:true};

    const allReps=DB.get('representatives');
    const officeReps=activeOffice.placeholder
      ?allReps
      :allReps.filter(r=>(r.office||'').trim().toLowerCase()===activeOffice.name.toLowerCase());
    const repIds=new Set(officeReps.map(r=>r.id));
    const allAtt=DB.get('attendance');
    const officeAtt=allAtt.filter(a=>yOf(a.date)===s.year&&(activeOffice.placeholder||repIds.has(a.member)));
    const qAtt=q=>officeAtt.filter(a=>qOf(a.date)===q);
    const activeQAtt=qAtt(s.quarter);

    const presentCnt=activeQAtt.filter(a=>a.status==='Present').length;
    const absentCnt=activeQAtt.filter(a=>a.status==='Absent').length;
    const lateCnt=activeQAtt.filter(a=>a.status==='Late').length;
    const excusedCnt=activeQAtt.filter(a=>a.status==='Excused').length;

    const qSessions=DB.get('sessions').filter(x=>yOf(x.date)===s.year&&qOf(x.date)===s.quarter);
    if(s.session&&!qSessions.some(x=>x.id===s.session))s.session='';
    const qrPayload=buildQrUrl(activeOffice.placeholder?'':activeOffice.name,s.year,s.quarter,s.session);

    const years=[2025,2026,2027,2028,2029];
    const logoInner=activeOffice.logo?.data
      ?`<img src="${e(activeOffice.logo.data)}" alt="${e(activeOffice.name)} logo">`
      :`<span class="att-logo-txt">${activeOffice.placeholder?'OFFICE<br>LOGO':e(initials(activeOffice.name))}</span>`;

    const repRows=officeReps.map(rep=>{
      const cells=QUARTERS.map(q=>{
        const recs=officeAtt.filter(a=>a.member===rep.id&&qOf(a.date)===q);
        const p=recs.filter(a=>a.status==='Present').length;
        const ab=recs.filter(a=>a.status==='Absent').length;
        const lt=recs.filter(a=>a.status==='Late').length;
        const ex=recs.filter(a=>a.status==='Excused').length;
        const latest=recs[recs.length-1]?.status||'';
        const statusView=recs.length===0
          ?`<span class="att-none">&mdash;</span>`
          :recs.length===1
            ?`<span class="badge ${e(latest)}">${e(latest)}</span>`
            :`<span class="badge Present">P: ${p}</span> <span class="badge Absent">A: ${ab}</span>${lt?` <span class="badge">L: ${lt}</span>`:''}${ex?` <span class="badge">E: ${ex}</span>`:''}`;
        const quick=canEdit?`<div class="att-q-acts"><button type="button" class="att-qbtn p${latest==='Present'?' on':''}" data-mark="Present" data-m="${e(rep.id)}" data-q="${q}" title="Mark Present for Q${q} ${s.year}">P</button><button type="button" class="att-qbtn a${latest==='Absent'?' on':''}" data-mark="Absent" data-m="${e(rep.id)}" data-q="${q}" title="Mark Absent for Q${q} ${s.year}">A</button></div>`:'';
        return `<td class="${q===s.quarter?'att-col-on':''}"><div class="att-cell">${statusView}${quick}</div></td>`;
      }).join('');
      return `<tr><td><strong>${e(rep.name)}</strong>${rep.position?`<div class="att-sub">${e(rep.position)}</div>`:''}</td>${cells}</tr>`;
    }).join('');

    return `<section class="att-board" aria-label="Office Quarterly Attendance Tracker">
      <div class="att-side">
        <div class="att-office-head">
          <button type="button" class="att-logo" id="att-logo-btn" title="${canEdit?'Click to upload or change Office Logo':'Office Logo'}" ${canEdit?'':'disabled'}>
            ${logoInner}
            ${canEdit?'<span class="att-logo-edit">Edit</span>':''}
          </button>
          <h2 class="att-office-name">${e(activeOffice.name)}</h2>
          <p class="att-office-sub">${e(activeOffice.subtitle||`${officeReps.length} representative(s)`)}</p>
          ${canEdit?`<div class="att-office-btns"><button type="button" class="alt att-xs" id="att-edit-office">${activeOffice.placeholder?'Set Office & Logo':'Edit Office'}</button><button type="button" class="att-xs" id="att-add-office">+ Add Office</button></div>`:''}
        </div>
        <hr class="att-div">
        <div class="att-office-list-wrap">
          <div class="att-list-lbl">Offices (${offices.length})</div>
          <div class="att-office-list" id="att-office-list">
            ${offices.length?offices.map(o=>{
              const cnt=allReps.filter(r=>(r.office||'').trim().toLowerCase()===o.name.toLowerCase()).length;
              return `<button type="button" class="att-office-item${o.name===activeOffice.name?' on':''}" data-office="${e(o.name)}">
                <span class="att-mini-logo">${o.logo?.data?`<img src="${e(o.logo.data)}" alt="">`:e(initials(o.name))}</span>
                <span class="att-oi-txt"><b>${e(o.name)}</b><small>${cnt} rep${cnt===1?'':'s'}</small></span>
              </button>`;
            }).join(''):'<p class="att-empty-list">No offices yet. Add an office above or assign an office to a representative.</p>'}
          </div>
        </div>
        <div class="att-qr-box">
          <div class="att-qr-title">QR Code for Attendance</div>
          <div class="att-qr-svg" id="att-qr-preview" title="Click to enlarge or print QR code">${QRCode.svg(qrPayload,142)}</div>
          <div class="att-qr-meta">Q${s.quarter} ${s.year}${activeOffice.placeholder?'':' &middot; '+e(activeOffice.name)}</div>
          ${qSessions.length?`<select id="att-qr-ses" class="att-qr-ses" aria-label="Session for QR Code"><option value="">Auto: Q${s.quarter} ${s.year} Meeting</option>${qSessions.map(x=>`<option value="${e(x.id)}" ${x.id===s.session?'selected':''}>${e(x.title)}</option>`).join('')}</select>`:''}
          <div class="att-qr-btns">
            <button type="button" class="alt att-xs" id="att-qr-enlarge">Enlarge / Print</button>
            ${canEdit?'<button type="button" class="att-xs" id="att-qr-checkin">QR Check-In</button>':''}
          </div>
        </div>
      </div>

      <div class="att-main">
        <div class="att-q-bar">
          <div class="att-q-tabs" id="att-q-tabs">
            ${QUARTERS.map(q=>`<button type="button" class="att-q-tab${q===s.quarter?' on':''}" data-q="${q}">Q${q}${q===1?` ${s.year}`:''}</button>`).join('')}
          </div>
          <label class="att-year-wrap"><span>Year</span><select id="att-year" aria-label="Attendance Year">${years.map(y=>`<option value="${y}" ${y===s.year?'selected':''}>${y}</option>`).join('')}</select></label>
        </div>

        <div class="att-status-strip">
          <div class="att-stat present">
            <span class="att-stat-lbl">Present</span>
            <strong>${presentCnt}</strong>
            <small>Q${s.quarter} ${s.year}</small>
          </div>
          <div class="att-stat absent">
            <span class="att-stat-lbl">Absent</span>
            <strong>${absentCnt}</strong>
            <small>Q${s.quarter} ${s.year}</small>
          </div>
          <div class="att-stat rate">
            <span class="att-stat-lbl">Attendance Rate</span>
            <strong>${rate(activeQAtt)}</strong>
            <small>${lateCnt?`Late: ${lateCnt}`:''}${lateCnt&&excusedCnt?' &middot; ':''}${excusedCnt?`Excused: ${excusedCnt}`:''}${!lateCnt&&!excusedCnt?`${activeQAtt.length} record(s)`:''}</small>
          </div>
        </div>

        <div class="att-q-overview">
          ${QUARTERS.map(q=>{
            const qa=qAtt(q);
            const p=qa.filter(a=>a.status==='Present').length;
            const ab=qa.filter(a=>a.status==='Absent').length;
            return `<button type="button" class="att-q-mini${q===s.quarter?' on':''}" data-q="${q}">
              <b>Q${q} ${s.year}</b>
              <span><i class="dot-p"></i>Present: ${p}</span>
              <span><i class="dot-a"></i>Absent: ${ab}</span>
            </button>`;
          }).join('')}
        </div>

        <div class="att-matrix-wrap">
          <div class="att-matrix-head">
            <h3>Quarterly Attendance &mdash; ${e(activeOffice.placeholder?'All Representatives':activeOffice.name)} (${s.year})</h3>
            ${canEdit?'<small class="att-muted">Click <b>P</b> (Present) or <b>A</b> (Absent) in any quarter to update</small>':''}
          </div>
          <div class="scroll att-matrix-scroll">
            <table class="att-matrix">
              <thead>
                <tr>
                  <th>Representative</th>
                  ${QUARTERS.map(q=>`<th class="${q===s.quarter?'att-col-on':''}">Q${q}${q===1?` ${s.year}`:''}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${repRows||`<tr><td colspan="5" class="att-empty-row">No representatives assigned to ${e(activeOffice.placeholder?'any office':activeOffice.name)} yet. ${canEdit?'Add representatives under <a href="#representatives">Representatives</a> with this office name, or use <strong>Record attendance for a meeting</strong> below.':''}</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>`;
  }

  function bind(){
    const s=st(),offices=getOffices();
    const activeOffice=offices.find(o=>o.name===s.office)||{name:'',subtitle:'',logo:null,placeholder:true};

    document.getElementById('att-add-office')?.addEventListener('click',()=>openOfficeModal(null));
    document.getElementById('att-edit-office')?.addEventListener('click',()=>openOfficeModal(activeOffice.placeholder?null:activeOffice));
    document.getElementById('att-logo-btn')?.addEventListener('click',()=>{if(PSC.canEdit('attendance'))openOfficeModal(activeOffice.placeholder?null:activeOffice)});

    document.getElementById('att-office-list')?.addEventListener('click',ev=>{
      const btn=ev.target.closest('[data-office]');
      if(!btn)return;
      s.office=btn.dataset.office;
      PSC.render();
    });

    const setQ=ev=>{
      const btn=ev.target.closest('[data-q]');
      if(!btn)return;
      s.quarter=parseInt(btn.dataset.q,10);
      s.session='';
      PSC.render();
    };
    document.getElementById('att-q-tabs')?.addEventListener('click',setQ);
    document.querySelector('.att-q-overview')?.addEventListener('click',setQ);

    document.getElementById('att-year')?.addEventListener('change',ev=>{
      s.year=parseInt(ev.target.value,10);
      s.session='';
      PSC.render();
    });

    document.getElementById('att-qr-ses')?.addEventListener('change',ev=>{
      s.session=ev.target.value;
      PSC.render();
    });

    const openPoster=()=>openQrPoster(activeOffice.placeholder?{name:'PSC Attendance',logo:null}:activeOffice,s.year,s.quarter,s.session);
    document.getElementById('att-qr-enlarge')?.addEventListener('click',openPoster);
    document.getElementById('att-qr-preview')?.addEventListener('click',openPoster);
    document.getElementById('att-qr-checkin')?.addEventListener('click',()=>openCheckInModal(activeOffice.placeholder?'':activeOffice.name,s.year,s.quarter,s.session));

    document.querySelector('.att-matrix')?.addEventListener('click',ev=>{
      const btn=ev.target.closest('[data-mark]');
      if(!btn||!PSC.canEdit('attendance'))return;
      const q=parseInt(btn.dataset.q,10);
      recordStatus(btn.dataset.m,s.year,q,btn.dataset.mark,q===s.quarter?s.session||null:null);
      PSC.toast(`Marked ${btn.dataset.mark} for Q${q} ${s.year}.`);
      PSC.render();
    });

    document.getElementById('ended-pager')?.addEventListener('click',ev=>{
      const btn=ev.target.closest('[data-ep]');
      if(!btn||btn.disabled)return;
      s.endedPage=parseInt(btn.dataset.ep,10)||1;
      PSC.render();
    });

    const endedSearch=document.getElementById('ended-search');
    if(endedSearch)endedSearch.oninput=()=>{
      s.endedQ=endedSearch.value;
      s.endedPage=1;
      const pos=endedSearch.selectionStart;
      PSC.render();
      const ni=document.getElementById('ended-search');
      if(ni){ni.focus();try{ni.setSelectionRange(pos,pos)}catch{}}
    };
    document.getElementById('ended-status')?.addEventListener('change',ev=>{
      s.endedStatus=ev.target.value;
      s.endedPage=1;
      PSC.render();
    });
    document.getElementById('ended-date')?.addEventListener('change',ev=>{
      s.endedDate=ev.target.value;
      s.endedPage=1;
      PSC.render();
    });
    document.getElementById('ended-clear')?.addEventListener('click',()=>{
      s.endedQ='';s.endedStatus='';s.endedDate='';s.endedPage=1;
      PSC.render();
    });
    document.getElementById('ended-csv')?.addEventListener('click',()=>{
      const cell=v=>'"'+(/^[=+\-@]/.test(String(v||''))?"'":'')+String(v??'').replace(/"/g,'""')+'"';
      const rows=s._endedExport||[];
      const header=['Session Number','Session Title','Date','Representative','Position','Office','Attendance','Participation'];
      const lines=[header.map(cell).join(','),...rows.map(r=>r.map(cell).join(','))].join('\r\n');
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob(['\ufeff'+lines],{type:'text/csv'}));
      a.download='ended-sessions-attendance.csv';
      a.click();
    });

    // Handle direct QR code scan navigation (#attendance?qr=1&office=...&year=...&q=...)
    const qIdx=location.hash.indexOf('?');
    if(qIdx!==-1){
      const p=new URLSearchParams(location.hash.slice(qIdx+1));
      if(p.get('qr')==='1'&&!s._qrHandled){
        const office=p.get('office')||'';
        const year=parseInt(p.get('year')||'2027',10)||2027;
        const q=parseInt(p.get('q')||'1',10)||1;
        const ses=p.get('session')||'';
        s._qrHandled=true;
        if(office)s.office=office;
        s.year=year;s.quarter=q;s.session=ses;
        if(PSC.canEdit('attendance'))setTimeout(()=>{s._qrHandled=false;openCheckInModal(office,year,q,ses)},50);
        else{s._qrHandled=false;PSC.toast('Log in as Staff or Administrator to record QR attendance.',1)}
      }
    }
  }

  // ---- Admin Attendance QR Scanner ----
  let scanStream=null,scanRaf=0;

  function stopScanner(){
    if(scanRaf){cancelAnimationFrame(scanRaf);scanRaf=0}
    if(scanStream){scanStream.getTracks().forEach(t=>t.stop());scanStream=null}
  }

  function parseQrPayload(raw){
    const text=String(raw||'').trim();
    if(!text)return null;
    if(text.includes('#attendance?')){
      const p=new URLSearchParams(text.slice(text.indexOf('#attendance?')+12));
      if(p.get('qr')==='1'){
        return {type:'office',office:p.get('office')||'',year:parseInt(p.get('year')||'2027',10)||2027,q:parseInt(p.get('q')||'1',10)||1,session:p.get('session')||'',raw:text};
      }
    }
    if(text.startsWith('PSC-ATTEND|')){
      const [,office='',qStr='Q1',yStr='2027',session='']=text.split('|');
      return {type:'office',office,year:parseInt(yStr,10)||2027,q:parseInt(qStr.replace(/^Q/i,''),10)||1,session,raw:text};
    }
    const rep=DB.get('representatives').find(r=>(r.code||'').trim().toLowerCase()===text.toLowerCase()||r.id===text);
    if(rep){
      const cur=st();
      return {type:'rep',repId:rep.id,office:rep.office||'',year:cur.year||2027,q:cur.quarter||1,session:'',raw:text};
    }
    return null;
  }

  async function decodeCanvas(canvas,ctx){
    if(window.BarcodeDetector){
      try{
        const det=new BarcodeDetector({formats:['qr_code']});
        const found=await det.detect(canvas);
        if(found.length&&found[0].rawValue)return found[0].rawValue;
      }catch(e){}
    }
    if(window.jsQR){
      const img=ctx.getImageData(0,0,canvas.width,canvas.height);
      const res=jsQR(img.data,img.width,img.height,{inversionAttempts:'dontInvert'});
      if(res?.data)return res.data;
    }
    return null;
  }

  function renderScanner(){
    stopScanner();
    const e=PSC.esc;
    const sc=PSC.state.qrScan||={decoded:null,recent:[],camErr:'',sessionId:''};
    const dec=sc.decoded;
    const allSessions=DB.get('sessions');
    const ongoingSessions=allSessions.filter(x=>x.sessionStatus==='Ongoing'||x.sessionStatus==='Started');
    if(ongoingSessions.length){
      if(!sc.sessionId||!ongoingSessions.some(x=>x.id===sc.sessionId))sc.sessionId=ongoingSessions[0].id;
    }else if(sc.sessionId&&!allSessions.some(x=>x.id===sc.sessionId)){
      sc.sessionId='';
    }
    const targetSession=ongoingSessions.find(x=>x.id===sc.sessionId)||null;
    const offices=getOffices();
    const matchedOffice=dec?.office?offices.find(o=>o.name.toLowerCase()===dec.office.toLowerCase()):null;
    const allReps=DB.get('representatives').filter(r=>r.status==='Active');
    const officeReps=dec?.office?allReps.filter(r=>(r.office||'').trim().toLowerCase()===dec.office.trim().toLowerCase()):allReps;
    const targetReps=officeReps.length?officeReps:allReps;
    const sesAttCount=targetSession?DB.get('attendance').filter(a=>a.session===targetSession.id&&(a.status==='Present'||a.status==='Late')).length:0;
    const sesDateStr=s=>{const d=(s?.date||'').slice(0,10),t=s?.startTime||((s?.date||'').includes('T')?s.date.slice(11,16):'');return [d,t].filter(Boolean).join(' ')};

    const logoHtml=matchedOffice?.logo?.data
      ?`<img src="${e(matchedOffice.logo.data)}" alt="">`
      :`<span>${e(initials(dec?.office||'PSC'))}</span>`;

    const ongoingBanner=targetSession?`
      <div class="sip-banner qr-ongoing-bar" aria-label="Currently Ongoing Session">
        <div class="sip-top">
          <span class="sip-live"><i class="sip-dot"></i>CURRENTLY ONGOING SESSION</span>
          <span class="badge Ongoing">Ongoing</span>
          ${targetSession.type?`<span class="badge ${e(targetSession.type)}">${e(targetSession.type)}</span>`:''}
          ${ongoingSessions.length>1?`<select id="qr-ongoing-sel" class="qr-ongoing-sel" aria-label="Select Ongoing Session">${ongoingSessions.map(x=>`<option value="${e(x.id)}" ${x.id===targetSession.id?'selected':''}>#${e(x.number)} — ${e(x.title)}</option>`).join('')}</select>`:''}
        </div>
        <div class="sip-grid">
          <div><small>SESSION</small><strong>#${e(targetSession.number)} &mdash; ${e(targetSession.title)}</strong></div>
          <div><small>DATE &amp; START</small><strong>${e(targetSession.actualStart||sesDateStr(targetSession))}</strong></div>
          <div><small>VENUE</small><strong>${e(targetSession.venue||'-')}</strong></div>
          <div><small>PRESIDING OFFICER</small><strong>${e(targetSession.officer||'-')}</strong></div>
          <div><small>RECORDED PRESENT</small><strong>${sesAttCount} / ${allReps.length} Active Reps</strong></div>
        </div>
        <div class="qr-ongoing-note">All scanned attendance check-ins will be recorded automatically to <strong>#${e(targetSession.number)} &mdash; ${e(targetSession.title)}</strong>.</div>
      </div>
    `:`
      <div class="pf-alert pf-alert-warn qr-no-ongoing">
        <div><strong>No Session Currently Ongoing.</strong> Start a session in <a href="#sessions">Parliamentary System</a> so scanned attendance is recorded to the active ongoing session.</div>
        ${allSessions.length?`<label class="qr-fallback-ses">Or target a Scheduled Session:
          <select id="qr-fallback-sel">
            <option value="">Auto-create quarterly meeting</option>
            ${allSessions.filter(x=>x.sessionStatus!=='Ended').map(x=>`<option value="${e(x.id)}" ${x.id===sc.sessionId?'selected':''}>#${e(x.number)} — ${e(x.title)} [${e(x.sessionStatus||'Scheduled')}]</option>`).join('')}
          </select>
        </label>`:''}
      </div>
    `;

    const effectiveSession=targetSession||allSessions.find(x=>x.id===sc.sessionId)||null;

    main.innerHTML=`<h1>Scan Attendance QR</h1>
      ${ongoingBanner}
      <div class="qr-scan-grid">
        <section class="qr-card">
          <div class="qr-card-head">
            <h3>Camera Scanner</h3>
            <div class="qr-cam-btns">
              <button type="button" id="qr-start-cam">Start Camera</button>
              <button type="button" class="alt" id="qr-stop-cam" hidden>Stop Camera</button>
            </div>
          </div>
          <div class="qr-viewport" id="qr-viewport">
            <video id="qr-video" playsinline muted hidden></video>
            <div class="qr-frame" id="qr-frame" hidden><span class="qr-scanline"></span></div>
            <div class="qr-placeholder" id="qr-placeholder">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="4" height="4"/><rect x="13" y="7" width="4" height="4"/><rect x="7" y="13" width="4" height="4"/><path d="M13 13h4v4h-4"/></svg>
              <p>Click <strong>Start Camera</strong> to scan an Attendance QR Code</p>
            </div>
          </div>
          ${sc.camErr?`<p class="qr-err">${e(sc.camErr)}</p>`:''}
          <div class="qr-alt-box">
            <label class="qr-file-lbl">Or Upload QR Code Image
              <input type="file" id="qr-img-file" accept="image/*,.svg">
            </label>
            <form id="qr-manual-form" class="qr-manual-form">
              <label>Or Paste / USB Scanner Input
                <div class="qr-manual-row">
                  <input name="code" placeholder="Paste Attendance QR link, PSC-ATTEND code, or Rep ID..." required>
                  <button type="submit">Process</button>
                </div>
              </label>
            </form>
          </div>
        </section>

        <section class="qr-card">
          <h3>Scanned Attendance Check-In</h3>
          ${dec?`
            <div class="qr-dec-banner">
              <div class="att-logo att-logo-sm">${logoHtml}</div>
              <div>
                <strong>${e(dec.office||'All Offices')}</strong>
                <div class="att-muted">Quarter: <strong>Q${dec.q} ${dec.year}</strong>${dec.repId?` &middot; Matched Rep: <strong>${e(PSC.name('representatives',dec.repId))}</strong>`:''}</div>
              </div>
              <button type="button" class="alt att-xs" id="qr-clear-dec">Clear</button>
            </div>
            ${targetReps.length?`
              <form id="qr-rec-form">
                <div class="qr-target-ses">
                  <span>Recording To Session:</span>
                  <strong>${effectiveSession?`#${e(effectiveSession.number)} — ${e(effectiveSession.title)} (${e(effectiveSession.sessionStatus||'Scheduled')})`:`Auto: Q${dec.q} ${dec.year} Regular Meeting`}</strong>
                </div>
                <label>Representative *
                  <select name="member" required>
                    <option value="">Select representative</option>
                    ${targetReps.map(r=>`<option value="${e(r.id)}" ${dec.repId===r.id?'selected':''}>${e(r.name)}${r.code?` (${e(r.code)})`:''}${r.office?` — ${e(r.office)}`:''}</option>`).join('')}
                  </select>
                </label>
                <label>Attendance Status
                  <select name="status">${STATUSES.map(x=>`<option value="${x}">${x}</option>`).join('')}</select>
                </label>
                <div class="att-modal-act">
                  <button type="submit">Record Attendance</button>
                  ${dec.office&&officeReps.length>1?`<button type="button" class="alt" id="qr-mark-all">Mark All ${officeReps.length} Office Reps Present</button>`:''}
                </div>
              </form>
            `:'<p class="att-muted">No active representatives found. Add representatives first under <a href="#representatives">Representatives</a>.</p>'}
          `:`
            <div class="qr-wait">
              <p>Scan an office Attendance QR code (from <a href="#attendance">Attendance Tracker</a>) using your camera, upload a QR image, or paste a check-in code on the left.</p>
            </div>
          `}
          <div class="qr-recent">
            <h4>Recent QR Check-Ins (${sc.recent.length})</h4>
            ${sc.recent.length?sc.recent.slice(0,8).map(x=>`<div class="qr-rec-row">
              <div><strong>${e(x.name)}</strong><div class="att-muted">${e(x.sessionTitle||`Q${x.q} ${x.year}`)} &middot; ${e(x.office||'PSC')} &middot; ${e(x.at)}</div></div>
              <span class="badge ${e(x.status)}">${e(x.status)}</span>
            </div>`).join(''):'<p class="att-muted">No QR check-ins recorded in this session yet.</p>'}
          </div>
        </section>
      </div>`;

    document.getElementById('qr-ongoing-sel')?.addEventListener('change',ev=>{sc.sessionId=ev.target.value;renderScanner()});
    document.getElementById('qr-fallback-sel')?.addEventListener('change',ev=>{sc.sessionId=ev.target.value;renderScanner()});

    const handleDecoded=raw=>{
      const parsed=parseQrPayload(raw);
      if(!parsed)return PSC.toast('Unrecognized QR code. Please scan an Attendance Tracker QR code.',1);
      stopScanner();
      sc.decoded=parsed;
      sc.camErr='';
      if(parsed.office){st().office=parsed.office;st().year=parsed.year;st().quarter=parsed.q}
      PSC.toast(`QR decoded: ${parsed.office||'Attendance'}${effectiveSession?` → ${effectiveSession.title}`:` (Q${parsed.q} ${parsed.year})`}.`);
      renderScanner();
    };

    const startBtn=document.getElementById('qr-start-cam');
    const stopBtn=document.getElementById('qr-stop-cam');
    const video=document.getElementById('qr-video');
    const frame=document.getElementById('qr-frame');
    const ph=document.getElementById('qr-placeholder');

    stopBtn.onclick=()=>{stopScanner();video.hidden=true;frame.hidden=true;ph.hidden=false;startBtn.hidden=false;stopBtn.hidden=true};

    startBtn.onclick=async()=>{
      if(!navigator.mediaDevices?.getUserMedia){
        sc.camErr='Camera access is unavailable in this browser or context. Use Upload QR Image or Paste Input below.';
        return renderScanner();
      }
      if(!window.BarcodeDetector&&!window.jsQR){
        sc.camErr='QR decoder library unavailable offline. Use Paste / USB Scanner Input below.';
        return renderScanner();
      }
      try{
        sc.camErr='';
        scanStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}});
        video.srcObject=scanStream;
        await video.play();
        video.hidden=false;frame.hidden=false;ph.hidden=true;
        startBtn.hidden=true;stopBtn.hidden=false;
        const canvas=document.createElement('canvas');
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        let busy=false;
        const tick=()=>{
          if(!scanStream)return;
          if(video.readyState===video.HAVE_ENOUGH_DATA&&!busy){
            busy=true;
            canvas.width=video.videoWidth;canvas.height=video.videoHeight;
            ctx.drawImage(video,0,0,canvas.width,canvas.height);
            decodeCanvas(canvas,ctx).then(val=>{
              busy=false;
              if(val)handleDecoded(val);
              else if(scanStream)scanRaf=requestAnimationFrame(tick);
            }).catch(()=>{busy=false;if(scanStream)scanRaf=requestAnimationFrame(tick)});
          }else{
            scanRaf=requestAnimationFrame(tick);
          }
        };
        scanRaf=requestAnimationFrame(tick);
      }catch(err){
        stopScanner();
        sc.camErr='Could not open camera ('+(err.message||'permission denied')+'). You can still upload a QR image or paste a code below.';
        renderScanner();
      }
    };

    document.getElementById('qr-img-file')?.addEventListener('change',ev=>{
      const file=ev.target.files?.[0];
      if(!file)return;
      if(!window.BarcodeDetector&&!window.jsQR)return PSC.toast('QR image decoding needs internet for jsQR or a browser with BarcodeDetector.',1);
      const url=URL.createObjectURL(file);
      const img=new Image();
      img.onload=async()=>{
        const canvas=document.createElement('canvas');
        canvas.width=img.naturalWidth||img.width||400;
        canvas.height=img.naturalHeight||img.height||400;
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(img,0,0,canvas.width,canvas.height);
        URL.revokeObjectURL(url);
        const val=await decodeCanvas(canvas,ctx);
        if(val)handleDecoded(val);
        else PSC.toast('No valid QR code detected in that image.',1);
      };
      img.onerror=()=>{URL.revokeObjectURL(url);PSC.toast('Could not read image file.',1)};
      img.src=url;
    });

    document.getElementById('qr-manual-form')?.addEventListener('submit',ev=>{
      ev.preventDefault();
      handleDecoded(ev.target.code.value);
    });

    document.getElementById('qr-clear-dec')?.addEventListener('click',()=>{sc.decoded=null;renderScanner()});

    const recForm=document.getElementById('qr-rec-form');
    if(recForm&&dec){
      recForm.onsubmit=ev=>{
        ev.preventDefault();
        const mid=recForm.member.value,status=recForm.status.value;
        const sesId=effectiveSession?.id||null;
        const recYear=effectiveSession?yOf(effectiveSession.date)||dec.year:dec.year;
        const recQ=effectiveSession?qOf(effectiveSession.date)||dec.q:dec.q;
        if(!mid)return PSC.toast('Please select a representative.',1);
        recordStatus(mid,recYear,recQ,status,sesId);
        const sesTitle=effectiveSession?`#${effectiveSession.number} ${effectiveSession.title}`:`Q${recQ} ${recYear} Regular Meeting`;
        sc.recent.unshift({name:PSC.name('representatives',mid),office:dec.office,sessionTitle:sesTitle,year:recYear,q:recQ,status,at:new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})});
        PSC.toast(`Recorded ${status} for ${PSC.name('representatives',mid)} (${sesTitle}).`);
        renderScanner();
      };
      document.getElementById('qr-mark-all')?.addEventListener('click',()=>{
        const sesId=effectiveSession?.id||null;
        const recYear=effectiveSession?yOf(effectiveSession.date)||dec.year:dec.year;
        const recQ=effectiveSession?qOf(effectiveSession.date)||dec.q:dec.q;
        const sesTitle=effectiveSession?`#${effectiveSession.number} ${effectiveSession.title}`:`Q${recQ} ${recYear} Regular Meeting`;
        const at=new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
        for(const r of officeReps){
          recordStatus(r.id,recYear,recQ,'Present',sesId);
          sc.recent.unshift({name:r.name,office:dec.office,sessionTitle:sesTitle,year:recYear,q:recQ,status:'Present',at});
        }
        PSC.toast(`Marked all ${officeReps.length} representative(s) Present for ${sesTitle}.`);
        renderScanner();
      });
    }
  }

  function renderEndedSessions(){
    const e=PSC.esc;
    const ended=DB.get('sessions')
      .filter(s=>s.sessionStatus==='Ended')
      .sort((a,b)=>String(b.actualEnd||b.date||'').localeCompare(String(a.actualEnd||a.date||'')));
    const allAtt=DB.get('attendance');
    const allReps=DB.get('representatives');
    const allVotes=DB.get('votes');
    const allProcs=DB.get('proceedings');
    const repById=new Map(allReps.map(r=>[r.id,r]));
    const sesDateStr=s=>{const d=(s?.date||'').slice(0,10),t=s?.startTime||((s?.date||'').includes('T')?s.date.slice(11,16):'');return [d,t].filter(Boolean).join(' ')};

    const s=st();
    const qText=String(s.endedQ||'').trim().toLowerCase();
    const stFilter=String(s.endedStatus||'');
    const dtFilter=String(s.endedDate||'');
    const hasFilter=Boolean(qText||stFilter||dtFilter);

    const buildParticipants=ses=>{
      const sesAtt=allAtt.filter(a=>a.session===ses.id);
      const sesVotes=allVotes.filter(v=>v.session===ses.id);
      const sesProcs=allProcs.filter(p=>p.sessionId===ses.id);

      const partMap=new Map();
      const ensure=(id,fallbackName='')=>{
        if(!id)return null;
        if(!partMap.has(id)){
          let rep=repById.get(id);
          if(!rep&&id.startsWith('user_')){
            const u=DB.get('users').find(x=>x.id===id.slice(5));
            rep=u?.repId?repById.get(u.repId):allReps.find(r=>u?.name&&(r.name||'').trim().toLowerCase()===u.name.trim().toLowerCase());
            if(!rep&&u)rep={name:u.name,code:'',position:u.position||u.role,office:u.office||'-'};
          }
          partMap.set(id,{
            id,
            name:rep?.name||fallbackName||PSC.name('representatives',id)||'(Unknown)',
            code:rep?.code||'',
            position:rep?.position||'-',
            office:rep?.office||'-',
            status:'',
            roles:new Set()
          });
        }
        return partMap.get(id);
      };

      for(const a of sesAtt){
        const p=ensure(a.member);
        if(p){p.status=a.status;if(a.status==='Present'||a.status==='Late')p.roles.add('Attended')}
      }
      for(const v of sesVotes){
        const p=ensure(v.member,v.voterName);
        if(p)p.roles.add('Voted');
      }
      for(const pr of sesProcs){
        if(pr.proposer)ensure(pr.proposer)?.roles.add('Proposed');
        if(pr.mover)ensure(pr.mover)?.roles.add('Moved');
        if(pr.seconder)ensure(pr.seconder)?.roles.add('Seconded');
        for(const sc of (pr.seconders||[]))if(sc.id)ensure(sc.id,sc.name)?.roles.add('Seconded');
        for(const c of (pr.comments||[]))if(c.member)ensure(c.member)?.roles.add('Discussed');
      }

      const participants=[...partMap.values()].sort((a,b)=>a.name.localeCompare(b.name));
      return {ses,sesAtt,participants};
    };

    const filtered=ended.map(buildParticipants).reduce((acc,entry)=>{
      const {ses,sesAtt,participants}=entry;
      if(dtFilter&&(ses.date||'').slice(0,10)!==dtFilter)return acc;
      const sesMatch=!qText||[ses.number,ses.title,ses.type,ses.venue,ses.officer,ses.secretary,sesDateStr(ses)]
        .some(x=>String(x||'').toLowerCase().includes(qText));
      const matchPart=p=>{
        if(stFilter&&p.status!==stFilter)return false;
        if(qText&&!sesMatch){
          return [p.name,p.code,p.position,p.office,p.status||'Recorded via Activity',...p.roles]
            .some(x=>String(x||'').toLowerCase().includes(qText));
        }
        return true;
      };
      const shown=participants.filter(matchPart);
      if(stFilter&&!shown.length)return acc;
      if(qText&&!sesMatch&&!shown.length)return acc;
      acc.push({ses,sesAtt,participants:shown,totalParticipants:participants.length});
      return acc;
    },[]);

    s._endedExport=filtered.flatMap(({ses,participants})=>
      participants.length
        ?participants.map(p=>[ses.number||'',ses.title||'',(ses.date||'').slice(0,10),p.name,p.position,p.office,p.status||'Recorded via Activity',[...p.roles].join('; ')])
        :[[ses.number||'',ses.title||'',(ses.date||'').slice(0,10),'','','','','']]
    );

    const searchBar=`<div class="bar ended-bar">
      <input id="ended-search" placeholder="Search session, representative, position, office..." value="${e(s.endedQ||'')}">
      <select id="ended-status" aria-label="Filter by attendance status">
        <option value="">All: Status</option>
        ${STATUSES.map(x=>`<option value="${e(x)}" ${stFilter===x?'selected':''}>${e(x)}</option>`).join('')}
      </select>
      <input type="date" id="ended-date" aria-label="Filter by session date" value="${e(dtFilter)}">
      ${hasFilter?'<button type="button" class="alt" id="ended-clear">Clear</button>':''}
      ${PSC.user?.role!=='Staff'?'<button type="button" class="alt" id="ended-csv">Export CSV</button><button type="button" class="alt" onclick="print()">Print</button>':''}
    </div>`;

    if(!ended.length){
      return `<section class="ended-ses-box" aria-label="Ended Sessions">
        <div class="ended-ses-hdr"><h3>Ended Sessions &amp; Participating Representatives (0)</h3></div>
        ${searchBar}
        <p class="att-muted ended-empty">No ended sessions yet. Once an Administrator ends a parliamentary session, the session record and participating representatives will appear here.</p>
      </section>`;
    }

    if(!filtered.length){
      return `<section class="ended-ses-box" aria-label="Ended Sessions">
        <div class="ended-ses-hdr">
          <h3>Ended Sessions &amp; Participating Representatives (0 of ${ended.length})</h3>
          <small class="att-muted">Completed parliamentary sessions and their attendance / participation records</small>
        </div>
        ${searchBar}
        <p class="att-muted ended-empty">No ended sessions or participating representatives match your search filters.</p>
      </section>`;
    }

    const perPage=1,totalPages=filtered.length||1;
    const page=Math.min(Math.max(1,s.endedPage||1),totalPages);
    s.endedPage=page;
    const startIdx=(page-1)*perPage;
    const pageItems=filtered.slice(startIdx,startIdx+perPage);

    const cards=pageItems.map(({ses,sesAtt,participants},idx)=>{
      const attendedCnt=sesAtt.filter(a=>a.status==='Present'||a.status==='Late').length;
      const absentCnt=sesAtt.filter(a=>a.status==='Absent').length;

      return `<details class="ended-card"${idx===0?' open':''}>
        <summary class="ended-sum">
          <div class="ended-sum-main">
            <strong>#${e(ses.number)} &mdash; ${e(ses.title)}</strong>
            <span class="badge Ended">Ended</span>
            ${ses.type?`<span class="badge ${e(ses.type)}">${e(ses.type)}</span>`:''}
            <span class="badge Present">${attendedCnt} Present</span>
            ${absentCnt?`<span class="badge Absent">${absentCnt} Absent</span>`:''}
            <span class="ended-rate">Rate: ${e(rate(sesAtt))}</span>
          </div>
          <div class="ended-sum-meta">
            ${e(sesDateStr(ses))}${ses.venue?` &middot; ${e(ses.venue)}`:''}${ses.officer?` &middot; Presiding Officer: ${e(ses.officer)}`:''}${ses.secretary?` &middot; Secretary: ${e(ses.secretary)}`:''}${ses.actualStart?` &middot; Started: ${e(ses.actualStart)}`:''}${ses.actualEnd?` &middot; Ended: ${e(ses.actualEnd)}`:''}
          </div>
        </summary>
        <div class="ended-body">
          ${participants.length?`<div class="scroll">
            <table class="ended-tbl">
              <thead>
                <tr>
                  <th>#</th>
                  <th>REPRESENTATIVE</th>
                  <th>POSITION</th>
                  <th>OFFICE</th>
                  <th>ATTENDANCE</th>
                  <th>PARTICIPATION</th>
                </tr>
              </thead>
              <tbody>
                ${participants.map((p,i)=>`<tr>
                  <td>${i+1}</td>
                  <td><strong>${e(p.name)}</strong>${p.code?` <span class="vote-code">${e(p.code)}</span>`:''}</td>
                  <td>${e(p.position)}</td>
                  <td>${e(p.office)}</td>
                  <td>${p.status?`<span class="badge ${e(p.status)}">${e(p.status)}</span>`:'<span class="badge">Recorded via Activity</span>'}</td>
                  <td>${p.roles.size?[...p.roles].map(r=>`<span class="ended-chip">${e(r)}</span>`).join(' '):'<span class="att-none">&mdash;</span>'}</td>
                </tr>`).join('')}
              </tbody>
            </table>
          </div>`:'<p class="att-muted ended-empty">No representative attendance or participation was recorded for this session.</p>'}
        </div>
      </details>`;
    }).join('');

    const pageBtns=Array.from({length:totalPages},(_,i)=>i+1)
      .map(n=>`<button type="button" class="${n===page?'ended-pg-on':'alt'}" data-ep="${n}" aria-current="${n===page?'page':'false'}">${n}</button>`).join('');

    return `<section class="ended-ses-box" aria-label="Ended Sessions">
      <div class="ended-ses-hdr">
        <h3>Ended Sessions &amp; Participating Representatives (${hasFilter?`${filtered.length} of ${ended.length}`:ended.length})</h3>
        <small class="att-muted">Completed parliamentary sessions and their attendance / participation records</small>
      </div>
      ${searchBar}
      <div class="ended-list">${cards}</div>
      <div class="ended-pager" id="ended-pager">
        <span class="att-muted">Session ${page} of ${filtered.length}</span>
        <div class="ended-pg-btns">
          <button type="button" class="alt" data-ep="${page-1}" ${page<=1?'disabled':''}>Previous</button>
          ${pageBtns}
          <button type="button" class="alt" data-ep="${page+1}" ${page>=totalPages?'disabled':''}>Next</button>
        </div>
      </div>
    </section>`;
  }

  return { renderHtml, bind, renderScanner, stopScanner, parseQrPayload, renderEndedSessions };
})();

PSC.scanQR=()=>AttBoard.renderScanner();
PSC.stopScanner=()=>AttBoard.stopScanner();

PSC.register('attendance',{title:'Attendance Tracker',one:'attendance record',title1:'status',noAdd:true,noList:true,hideActions:()=>PSC.user?.role==='Staff',cols:['date','session','member','status'],
 fields:[F('date','Date',{type:'date',req:1}),F('session','Meeting or Session',{ref:'sessions',req:1}),F('member','Representative',{ref:'representatives',req:1}),F('status','Status',{options:STATUSES,req:1})],
 check:(r,o)=>o.some(x=>x.session===r.session&&x.member===r.member)&&'Attendance is already recorded for this member and meeting.',
 top(){return `${AttBoard.renderHtml()}${AttBoard.renderEndedSessions()}`},
 after(){AttBoard.bind()}});
