const CRIT=['Meeting Organization','Agenda Relevance','Time Management','Participation of Members','Effectiveness of Discussions','Achievement of Objectives','Overall Meeting Satisfaction'];
const averages=a=>CRIT.map((c,i)=>a.length?+(a.reduce((s,r)=>s+ +r['c'+i],0)/a.length).toFixed(2):0);

const EvalFlow=(()=>{
  const sesDateStr=s=>{const d=(s?.date||'').slice(0,10),t=s?.startTime||((s?.date||'').includes('T')?s.date.slice(11,16):'');return [d,t].filter(Boolean).join(' ')};
  const endedSessions=()=>DB.get('sessions')
    .filter(s=>s.sessionStatus==='Ended')
    .sort((a,b)=>String(b.actualEnd||b.date||'').localeCompare(String(a.actualEnd||a.date||'')));

  function openEvaluateModal(ses,existing){
    const e=PSC.esc,u=PSC.user;
    const today=new Date().toISOString().slice(0,10);
    const vals=existing||{};
    PSC.modal(`<form id="evf" class="ev-form">
      <h3>${existing?'Update Evaluation':'Evaluate Session'}</h3>
      <p class="pf-muted"><strong>#${e(ses.number)} &mdash; ${e(ses.title)}</strong>${ses.type?` (${e(ses.type)})`:''} &middot; ${e(sesDateStr(ses))}${ses.venue?` &middot; ${e(ses.venue)}`:''}</p>
      <div class="pf-grid2">
        <label>DATE *<input type="date" name="date" required value="${e(vals.date||today)}"></label>
        <label>EVALUATOR *<input name="evaluator" required readonly value="${e(vals.evaluator||u.name)}"></label>
      </div>
      <div class="ev-scale-note">Rate each criterion from <strong>1 (Poor)</strong> to <strong>5 (Excellent)</strong></div>
      <div class="ev-crit-list">
        ${CRIT.map((c,i)=>{
          const cur=String(vals['c'+i]||'');
          return `<div class="ev-crit-row">
            <span class="ev-crit-lbl">${e(c)} *</span>
            <div class="ev-stars" role="radiogroup" aria-label="${e(c)}">
              ${['1','2','3','4','5'].map(n=>`<label class="ev-rate-opt"><input type="radio" name="c${i}" value="${n}" ${cur===n?'checked':''} required><span>${n}</span></label>`).join('')}
            </div>
          </div>`;
        }).join('')}
      </div>
      <label>COMMENTS AND RECOMMENDATIONS<textarea name="comments" rows="3" placeholder="Share feedback or suggestions for future meetings...">${e(vals.comments||'')}</textarea></label>
      <div class="prof-act">
        <button type="submit">${existing?'Update Evaluation':'Submit Evaluation'}</button>
        <button type="button" class="alt" onclick="dlg.close()">Close</button>
      </div>
    </form>`,true);

    evf.onsubmit=ev=>{
      ev.preventDefault();
      const rec={
        id:existing?.id||DB.id(),
        date:evf.date.value,
        session:ses.id,
        evaluator:evf.evaluator.value.trim()||u.name,
        userId:u.id,
        comments:evf.comments.value.trim()
      };
      for(let i=0;i<CRIT.length;i++){
        const checked=evf.querySelector(`input[name="c${i}"]:checked`);
        if(!checked)return PSC.toast(`Please rate "${CRIT[i]}".`,1);
        rec['c'+i]=checked.value;
      }
      const all=DB.get('evaluations');
      const idx=all.findIndex(x=>x.id===rec.id);
      if(idx>=0)all[idx]=rec;else all.push(rec);
      if(!DB.set('evaluations',all))return;
      PSC.log(`${existing?'Updated':'Submitted'} evaluation for ${ses.title}`);
      dlg.close();
      PSC.toast(existing?'Evaluation updated.':'Evaluation submitted.');
      PSC.render();
    };
  }

  function renderEnded(){
    const e=PSC.esc,ended=endedSessions(),evals=DB.get('evaluations'),u=PSC.user;
    const canEval=u&&u.role!=='Viewer';
    if(!ended.length){
      return `<section class="ended-ses-box" aria-label="Ended Sessions for Evaluation">
        <div class="ended-ses-hdr"><h3>Ended Sessions for Evaluation (0)</h3></div>
        <p class="att-muted ended-empty">No ended sessions available to evaluate yet. Sessions will appear here once ended in the Parliamentary System.</p>
      </section>`;
    }
    const rows=ended.map(ses=>{
      const se=evals.filter(x=>x.session===ses.id);
      const avg=se.length?(se.reduce((s,r)=>s+ +r.c6,0)/se.length).toFixed(2):null;
      const mine=u?se.find(x=>x.userId===u.id||(x.evaluator||'').trim().toLowerCase()===(u.name||'').trim().toLowerCase()):null;
      const dur=typeof ParlFlow!=='undefined'&&ParlFlow.formatSessionDuration?ParlFlow.formatSessionDuration(ses):'';
      return `<div class="ev-ses-row">
        <div class="ev-ses-info">
          <div class="ended-sum-main">
            <strong>#${e(ses.number)} &mdash; ${e(ses.title)}</strong>
            <span class="badge Ended">Ended</span>
            ${ses.type?`<span class="badge ${e(ses.type)}">${e(ses.type)}</span>`:''}
            <span class="badge">${se.length} Evaluation${se.length===1?'':'s'}</span>
            ${avg?`<span class="badge Approved">Overall Avg: ${avg}/5</span>`:''}
          </div>
          <div class="ended-sum-meta">${e(sesDateStr(ses))}${ses.venue?` &middot; ${e(ses.venue)}`:''}${ses.officer?` &middot; Presiding Officer: ${e(ses.officer)}`:''}${ses.actualEnd?` &middot; Ended: ${e(ses.actualEnd)}`:''}${dur?` &middot; Duration: <strong>${e(dur)}</strong>`:''}</div>
        </div>
        <div class="ev-ses-act">
          <button type="button" class="alt" data-eval-min="${e(ses.id)}">View Minutes</button>
          ${se.length?`<button type="button" class="alt" data-eval-view="${e(ses.id)}">View (${se.length})</button>`:''}
          ${canEval?`${mine?'<span class="badge Approved">Evaluated</span>':''}<button type="button" class="${mine?'alt':'ev-btn'}" data-eval-ses="${e(ses.id)}">${mine?'Edit Evaluation':'Evaluate'}</button>`:''}
        </div>
      </div>`;
    }).join('');

    return `<section class="ended-ses-box" aria-label="Ended Sessions for Evaluation">
      <div class="ended-ses-hdr">
        <h3>Ended Sessions for Evaluation (${ended.length})</h3>
        <small class="att-muted">Click <strong>Evaluate</strong> on any completed parliamentary session to submit your ratings</small>
      </div>
      <div class="ev-ses-list" id="ev-ses-list">${rows}</div>
    </section>`;
  }

  function openResultsModal(ses){
    const e=PSC.esc,se=DB.get('evaluations').filter(x=>x.session===ses.id);
    const avgs=averages(se);
    PSC.modal(`<h3>Evaluation Results &mdash; #${e(ses.number)} ${e(ses.title)}</h3>
      <p class="pf-muted">${se.length} evaluation(s) submitted</p>
      <div class="ev-crit-list">
        ${CRIT.map((c,i)=>`<div class="ev-crit-row"><span class="ev-crit-lbl">${e(c)}</span><strong>${avgs[i]} / 5</strong></div>`).join('')}
      </div>
      ${se.map(r=>`<div class="pf-disc-item" style="margin-bottom:8px"><div class="pf-disc-top"><strong>${e(r.evaluator)}</strong><span class="badge Approved">Overall: ${e(r.c6)}/5</span><small class="pf-muted">${e(r.date||'')}</small></div>${r.comments?`<p>${e(r.comments)}</p>`:''}</div>`).join('')}`);
  }

  function bind(){
    document.getElementById('ev-ses-list')?.addEventListener('click',ev=>{
      const mbtn=ev.target.closest('[data-eval-min]');
      if(mbtn){
        const ses=DB.get('sessions').find(x=>x.id===mbtn.dataset.evalMin);
        if(ses)PSC.view('sessions',ses);
        return;
      }
      const vbtn=ev.target.closest('[data-eval-view]');
      if(vbtn){
        const ses=DB.get('sessions').find(x=>x.id===vbtn.dataset.evalView);
        if(ses)openResultsModal(ses);
        return;
      }
      const btn=ev.target.closest('[data-eval-ses]');
      if(!btn)return;
      const ses=DB.get('sessions').find(x=>x.id===btn.dataset.evalSes);
      if(!ses)return;
      const u=PSC.user;
      const existing=DB.get('evaluations').find(x=>x.session===ses.id&&(x.userId===u.id||(x.evaluator||'').trim().toLowerCase()===(u.name||'').trim().toLowerCase()))||null;
      openEvaluateModal(ses,existing);
    });
  }

  return { renderEnded, bind };
})();

PSC.register('evaluations',{title:'Meeting Evaluation',one:'evaluation',title1:'evaluator',noAdd:true,noList:true,cols:['date','session','evaluator','c6'],
 fields:[F('date','Date',{type:'date',req:1}),F('session','Meeting',{ref:'sessions',req:1}),F('evaluator','Evaluator',R),...CRIT.map((c,i)=>F('c'+i,c+' (1 Poor to 5 Excellent)',{req:1,options:['1','2','3','4','5']})),F('comments','Comments and Recommendations',{type:'textarea'})],
 top:()=>`<div class="panel"><h3>Average ratings</h3><canvas id="ev" height="110"></canvas></div><br>${EvalFlow.renderEnded()}`,
 after(){EvalFlow.bind();if(window.Chart)PSC.chart('ev','bar',CRIT,averages(DB.get('evaluations')),{indexAxis:'y',scales:{x:{min:0,max:5}}})}});
