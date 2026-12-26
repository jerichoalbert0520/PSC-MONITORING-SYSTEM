const long=(k,l)=>F(k,l,{type:'textarea'});
const VOTE_CHOICES=['YES','NO'];
const PARL_STEPS=[
  {n:1,key:'proposal',label:'Proposal',desc:'A representative suggests an idea.'},
  {n:2,key:'motion',label:'Motion',desc:'The representative formally proposes the idea.'},
  {n:3,key:'second',label:'Second',desc:'Another representative supports discussing the proposal.'},
  {n:4,key:'discussion',label:'Discussion',desc:'Members share their opinions and arguments.'},
  {n:5,key:'voting',label:'Voting',desc:'Members vote YES or NO.'},
  {n:6,key:'decision',label:'Decision',desc:'The majority vote determines the result.'},
  {n:7,key:'resolution',label:'Resolution',desc:'The approved decision is recorded officially.'}
];

const ParlFlow=(()=>{
  const st=()=>PSC.state.parl||={sessionId:'',itemId:'',viewStep:0,voteFilter:''};
  const allItems=()=>DB.get('proceedings');
  const saveItems=list=>DB.set('proceedings',list);
  const activeReps=()=>DB.get('representatives').filter(r=>r.status==='Active');
  const repName=id=>PSC.name('representatives',id)||'(Unknown)';
  const normChoice=c=>String(c||'').toUpperCase()==='YES'?'YES':String(c||'').toUpperCase()==='NO'?'NO':'';
  const sessionState=s=>{const st=s?.sessionStatus||'Scheduled';return st==='Started'?'Ongoing':st};
  const isStarted=s=>sessionState(s)==='Ongoing';
  const canParticipate=()=>PSC.user?.role!=='Viewer';
  const sessionDateText=s=>{
    const d=(s?.date||'').slice(0,10);
    const t=s?.startTime||((s?.date||'').includes('T')?s.date.slice(11,16):'');
    return [d,t].filter(Boolean).join(' ');
  };

  function checkSessionDetails(s){
    const req=[
      ['number','Session Number',s?.number],
      ['title','Session Title',s?.title],
      ['type','Session Type',s?.type],
      ['date','Date',(s?.date||'').slice(0,10)],
      ['startTime','Starting Time',s?.startTime||((s?.date||'').includes('T')?s.date.slice(11,16):'')],
      ['venue','Venue',s?.venue],
      ['officer','Presiding Officer',s?.officer],
      ['secretary','Secretary',s?.secretary]
    ];
    const missing=req.filter(([,,v])=>!String(v||'').trim()).map(([,lbl])=>lbl);
    return {complete:!missing.length,missing,items:req};
  }

  function checkQuorum(sessionId){
    const ses=DB.get('sessions').find(s=>s.id===sessionId);
    const reps=activeReps();
    const att=DB.get('attendance').filter(a=>a.session===sessionId);
    const byRep=new Map(att.map(a=>[a.member,a.status]));
    const present=reps.filter(r=>{const st=byRep.get(r.id);return st==='Present'||st==='Late'}).length;
    const total=reps.length;
    const customReq=parseInt(ses?.requiredQuorum,10);
    const required=customReq>0?customReq:(total>0?Math.floor(total/2)+1:1);
    const met=total>0&&present>=required;
    return {reps,byRep,present,total,required,met};
  }

  function finalizeStartSession(sessionId,opts={}){
    const all=DB.get('sessions');
    const idx=all.findIndex(x=>x.id===sessionId);
    if(idx<0)return false;
    const fresh=all[idx];
    const det=checkSessionDetails(fresh);
    const q=checkQuorum(fresh.id);
    if(!det.complete)return false;
    const rule=String(opts.overrideRule||'').trim();
    if(!q.met&&!rule)return false;
    const now=new Date();
    all[idx]={
      ...fresh,
      sessionStatus:'Ongoing',
      actualStart:now.toLocaleString(),
      actualStartIso:now.toISOString(),
      quorumPresent:q.present,
      quorumTotal:q.total,
      quorumRequired:q.required,
      quorumMet:q.met,
      quorumRule:q.met?'':rule,
      autoStarted:Boolean(opts.auto)
    };
    if(!DB.set('sessions',all))return false;
    st().sessionId=fresh.id;
    PSC.log(`${opts.auto?'Quorum met — automatically started':'Officially started'} session ${fresh.title} (${q.present}/${q.total} present${q.met?' — Quorum met':` — Rule override: ${rule}`})`);
    return all[idx];
  }

  function enterSessionLobby(sessionId,leave=false){
    const me=currentVoter();
    const reps=activeReps();
    const myRep=me?reps.find(r=>r.id===me.id||(r.name||'').trim().toLowerCase()===(me.name||'').trim().toLowerCase()):null;
    if(!myRep){PSC.toast('Only active representatives can enter a session to record attendance.',1);return {ok:false}}
    const ses=DB.get('sessions').find(s=>s.id===sessionId);
    const curState=sessionState(ses);
    if(!ses||curState==='Ended'){PSC.toast('This session has already ended.',1);return {ok:false}}
    if(leave&&curState!=='Scheduled'){PSC.toast('Cannot leave attendance once session is Ongoing.',1);return {ok:false}}
    const date=(ses.date||new Date().toISOString()).slice(0,10);
    let att=DB.get('attendance').filter(a=>!(a.session===ses.id&&a.member===myRep.id));
    if(!leave){
      att.push({id:DB.id(),date,session:ses.id,member:myRep.id,status:'Present'});
    }
    if(!DB.set('attendance',att))return {ok:false};
    if(leave){
      PSC.log(`${myRep.name} left pre-session lobby for ${ses.title}`);
      PSC.toast('You left the session lobby.');
      return {ok:true,started:false};
    }
    PSC.log(`${myRep.name} entered session ${ses.title} (Attendance recorded: Present)`);
    if(curState==='Ongoing'){
      PSC.toast(`Attendance recorded as Present for "${ses.title}".`);
      return {ok:true,started:false};
    }
    const det=checkSessionDetails(ses);
    const q=checkQuorum(ses.id);
    if(det.complete&&q.met){
      const startedSes=finalizeStartSession(ses.id,{auto:true});
      if(startedSes){
        PSC.toast(`Attendance recorded! Quorum met (${q.present}/${q.required}) — Session "${ses.title}" has automatically started!`);
        return {ok:true,started:true,session:startedSes};
      }
    }
    if(!det.complete&&q.met){
      PSC.toast(`Attendance recorded as Present (${q.present}/${q.required}). Waiting for Admin to complete session details.`);
    }else{
      PSC.toast(`Attendance recorded as Present for "${ses.title}" (${q.present}/${q.required} needed for quorum).`);
    }
    return {ok:true,started:false};
  }

  function renderPreVerificationBoard(){
    const e=PSC.esc;
    if(PSC.isAdmin())return '';
    const scheduled=DB.get('sessions').filter(s=>sessionState(s)==='Scheduled');
    if(!scheduled.length)return '';
    const me=currentVoter();
    const reps=activeReps();
    const myRep=me?reps.find(r=>r.id===me.id||(r.name||'').trim().toLowerCase()===(me.name||'').trim().toLowerCase()):null;

    const cards=scheduled.map(ses=>{
      const det=checkSessionDetails(ses);
      const q=checkQuorum(ses.id);
      const mySt=myRep?q.byRep.get(myRep.id)||'':'';
      const entered=mySt==='Present'||mySt==='Late';
      const pct=q.total?Math.min(100,Math.round(q.present/q.required*100)):0;

      return `<div class="pv-card">
        <div class="pv-top">
          <div>
            <strong>#${e(ses.number||'-')} &mdash; ${e(ses.title||'Untitled Session')}</strong>
            <div class="pf-muted">${e(ses.type||'Regular')} &middot; ${e(sessionDateText(ses))} &middot; ${e(ses.venue||'-')} &middot; Presiding Officer: <strong>${e(ses.officer||'-')}</strong> &middot; Secretary: <strong>${e(ses.secretary||'-')}</strong></div>
          </div>
          <div class="sm-badges">
            <span class="badge">Scheduled</span>
            <span class="badge ${det.complete?'Approved':'Rejected'}">${det.complete?'Details Complete':'Details Incomplete'}</span>
            <span class="badge ${q.met?'Approved':'Special'}">${q.met?'Quorum Met':`Quorum: ${q.present}/${q.required}`}</span>
          </div>
        </div>

        <div class="ss-q-cards">
          <div class="ss-qc"><span>Active Members</span><b>${q.total}</b></div>
          <div class="ss-qc ${q.met?'ok':'bad'}"><span>Members Present</span><b>${q.present}</b></div>
          <div class="ss-qc"><span>Required Quorum</span><b>${q.total?q.required:'N/A'}</b></div>
        </div>

        <div class="pv-prog-wrap" aria-label="Quorum progress"><div class="pv-prog-fill" style="width:${pct}%"></div></div>
        <div class="pf-muted pv-prog-txt">${q.met?(det.complete?'Quorum met! Starting session...':`Quorum met, but session details are missing: ${e(det.missing.join(', '))}.`):`${Math.max(0,q.required-q.present)} more present representative${q.required-q.present===1?'':'s'} needed — session will start automatically once quorum is reached.`}</div>

        ${myRep?`<div class="my-ballot pv-my">
          <div class="vote-rep">
            <div class="my-ballot-lbl">Pre-Session Attendance Check-In</div>
            <strong>${e(myRep.name)}</strong>${myRep.code?` <span class="vote-code">${e(myRep.code)}</span>`:''}
            <div class="vote-meta">${e([myRep.position,myRep.office].filter(Boolean).join(' · ')||'Representative')} &middot; ${entered?`Status: <strong>${e(mySt)}</strong> (Entered)`:'Not entered yet'}</div>
          </div>
          <div class="vote-btns">
            ${entered
              ?`<span class="badge Approved">Entered ✓</span><button type="button" class="alt" data-pv-leave="${e(ses.id)}">Leave</button>`
              :`<button type="button" class="pf-start-btn" data-pv-enter="${e(ses.id)}">Enter Session (Present)</button>`}
          </div>
        </div>`:`<div class="pf-alert pf-alert-warn">Only registered <strong>Active Representatives</strong> can enter a session for quorum verification.</div>`}

        <div class="vote-list-hdr">Representatives Status (${q.present}/${q.total} Present)</div>
        <div class="vote-list pv-rep-list">
          ${q.reps.map(r=>{
            const rst=q.byRep.get(r.id)||'';
            const isPres=rst==='Present'||rst==='Late';
            return `<div class="vote-row">
              <div class="vote-rep">
                <strong>${e(r.name)}</strong>${myRep&&r.id===myRep.id?' <span class="vote-code">You</span>':''}
                <div class="vote-meta">${e([r.position,r.office].filter(Boolean).join(' · ')||'Representative')}</div>
              </div>
              <span class="badge ${isPres?'Approved':rst==='Absent'?'Rejected':''}">${e(rst||'Waiting')}</span>
            </div>`;
          }).join('')||'<p class="vote-empty">No active representatives found.</p>'}
        </div>
      </div>`;
    }).join('');

    return `<section class="pf-board pv-board" aria-label="Pre-Session Verification">
      <div class="pf-head">
        <div>
          <h2>Pre-Session Verification &mdash; Enter Session (${scheduled.length})</h2>
          <p class="pf-muted">Present representatives enter the session below. Once required quorum is met, the session starts automatically.</p>
        </div>
      </div>
      <div class="pv-list" id="pv-list">${cards}</div>
    </section>`;
  }

  function bindPreVerification(onDone){
    document.getElementById('pv-list')?.addEventListener('click',ev=>{
      const enterBtn=ev.target.closest('[data-pv-enter]');
      if(enterBtn){
        const res=enterSessionLobby(enterBtn.dataset.pvEnter,false);
        if(res.ok){
          if(res.started&&PSC.state.staffVote)PSC.state.staffVote.sessionId=res.session.id;
          (onDone||PSC.render).call(PSC);
        }
        return;
      }
      const leaveBtn=ev.target.closest('[data-pv-leave]');
      if(leaveBtn){
        const res=enterSessionLobby(leaveBtn.dataset.pvLeave,true);
        if(res.ok)(onDone||PSC.render).call(PSC);
      }
    });
  }
  let activeStartModalId='';
  function openStartSessionModal(session){
    if(!PSC.isAdmin())return PSC.toast('Only Administrators can start a session.',1);
    activeStartModalId=session.id;
    const e=PSC.esc;
    let overrideChecked=false,overrideRule='';

    const draw=(refocusReq=false)=>{
      const fresh=DB.get('sessions').find(x=>x.id===session.id)||session;
      const det=checkSessionDetails(fresh);
      const q=checkQuorum(fresh.id);
      const canProceed=det.complete&&(q.met||(overrideChecked&&overrideRule.trim().length>0));

      PSC.modal(`<div class="ss-modal" data-ses-id="${e(fresh.id)}">
        <h3>Start Session &mdash; Pre-Session Verification</h3>
        <p class="pf-muted">Session #${e(fresh.number||'-')} &middot; ${e(fresh.title||'Untitled Session')}</p>

        <div class="ss-sec">
          <div class="ss-sec-hdr">
            <h4>1. Session Details Verification</h4>
            <span class="badge ${det.complete?'Approved':'Rejected'}">${det.complete?'Complete':'Incomplete'}</span>
          </div>
          ${det.complete
            ?`<div class="ss-ok-note">All required details verified: <strong>${e(fresh.type)}</strong> &middot; ${e(sessionDateText(fresh))} &middot; ${e(fresh.venue)} &middot; Presiding Officer: <strong>${e(fresh.officer)}</strong> &middot; Secretary: <strong>${e(fresh.secretary)}</strong>.</div>`
            :`<div class="pf-alert pf-alert-bad">Missing required session detail(s): <strong>${e(det.missing.join(', '))}</strong>. <button type="button" class="alt att-xs" id="ss-edit-btn">Edit Session Details</button></div>`}
        </div>

        <div class="ss-sec">
          <div class="ss-sec-hdr">
            <h4>2. Member Attendance &amp; Quorum Verification</h4>
            <span class="badge ${q.met?'Approved':'Rejected'}">${q.met?'Quorum Met':'Quorum Not Met'}</span>
          </div>
          <div class="ss-q-cards">
            <div class="ss-qc"><span>Active Members</span><b>${q.total}</b></div>
            <div class="ss-qc ${q.met?'ok':'bad'}"><span>Members Present</span><b>${q.present}</b></div>
            <div class="ss-qc ss-qc-edit">
              <label for="ss-req-q">Required Quorum</label>
              <input type="number" id="ss-req-q" class="ss-q-inp" min="1" value="${q.required}">
            </div>
          </div>
          <p class="pf-muted ss-hint">Representatives record their attendance by clicking <strong>Enter Session (Present)</strong> on the Staff page (or via QR scan). Once required quorum is met, the session starts automatically.</p>
        </div>

        ${!q.met?`<div class="pf-alert pf-alert-bad ss-q-warn">
          <strong>Quorum Warning:</strong> Official business cannot proceed because required quorum (${q.total?`${q.required} of ${q.total} active members`:'at least 1 active member'}) has not been met (${q.present} present).
          <div class="ss-override">
            <label class="att-inline-chk"><input type="checkbox" id="ss-ovr-chk" ${overrideChecked?'checked':''}> Proceed under organization's adopted rules without full quorum</label>
            <input id="ss-ovr-rule" placeholder="Specify adopted rule / authority (e.g. Rule III, Sec. 4)..." value="${e(overrideRule)}" ${overrideChecked?'':'hidden'}>
          </div>
        </div>`:`<div class="ss-ready-box">Quorum verified (<strong>${q.present}/${q.total}</strong> present; required: <strong>${q.required}</strong>). Ready for Presiding Officer <strong>${e(fresh.officer||'-')}</strong> to officially start the session.</div>`}

        <div class="prof-act">
          <button type="button" class="pf-start-btn" id="ss-confirm" ${canProceed?'':'disabled'}>Officially Start Session</button>
          <button type="button" class="alt" onclick="dlg.close()">Cancel</button>
        </div>
      </div>`,true);

      document.getElementById('ss-edit-btn')?.addEventListener('click',()=>{
        dlg.close();
        PSC.form('sessions',fresh,()=>{PSC.render();openStartSessionModal(DB.get('sessions').find(x=>x.id===fresh.id)||fresh)});
      });

      const reqInp=document.getElementById('ss-req-q');
      if(reqInp){
        if(refocusReq){reqInp.focus();try{const len=reqInp.value.length;reqInp.setSelectionRange(len,len)}catch{}}
        reqInp.oninput=()=>{
          const parsed=parseInt(reqInp.value,10);
          if(!Number.isFinite(parsed)||parsed<1)return;
          const all=DB.get('sessions').map(x=>x.id===fresh.id?{...x,requiredQuorum:parsed}:x);
          DB.set('sessions',all);
          draw(true);
        };
        reqInp.onchange=()=>{
          const val=Math.max(1,parseInt(reqInp.value,10)||1);
          const all=DB.get('sessions').map(x=>x.id===fresh.id?{...x,requiredQuorum:val}:x);
          DB.set('sessions',all);
          PSC.toast(`Required quorum set to ${val}.`);
          draw(false);
        };
      }

      const chk=document.getElementById('ss-ovr-chk');
      const ruleInp=document.getElementById('ss-ovr-rule');
      if(chk)chk.onchange=()=>{overrideChecked=chk.checked;draw()};
      if(ruleInp)ruleInp.oninput=()=>{
        overrideRule=ruleInp.value;
        const btn=document.getElementById('ss-confirm');
        if(btn)btn.disabled=!(det.complete&&(q.met||(overrideChecked&&overrideRule.trim().length>0)));
      };

      document.getElementById('ss-confirm')?.addEventListener('click',()=>{
        if(!det.complete)return PSC.toast('Complete all required session details first.',1);
        if(!q.met&&!(overrideChecked&&overrideRule.trim()))return PSC.toast('Quorum is not met. Cite adopted organizational rules to override.',1);
        if(!finalizeStartSession(fresh.id,{overrideRule:q.met?'':overrideRule.trim(),auto:false}))return;
        dlg.close();
        PSC.toast(`Session "${fresh.title}" is now Ongoing.`);
        PSC.render();
      });
    };

    draw();
  }

  function currentVoter(){
    const u=PSC.user;
    if(!u)return null;
    const matched=activeReps().find(r=>(u.repId&&r.id===u.repId)||(r.name||'').trim().toLowerCase()===(u.name||'').trim().toLowerCase());
    if(matched)return {id:matched.id,name:matched.name,code:matched.code||'',meta:[matched.position,matched.office].filter(Boolean).join(' · ')||u.role};
    return {id:'user_'+u.id,name:u.name||u.username,code:'',meta:u.role};
  }

  function voterName(vOrId){
    const id=typeof vOrId==='string'?vOrId:vOrId?.member;
    const saved=typeof vOrId==='object'?vOrId?.voterName:'';
    if(!id)return saved||'(Unknown)';
    if(id.startsWith('user_')){
      const u=DB.get('users').find(x=>x.id===id.slice(5));
      return u?.name||saved||'(User)';
    }
    const r=DB.get('representatives').find(x=>x.id===id);
    return r?.name||saved||'(Unknown)';
  }

  function voterInfo(v){
    const id=v?.member||'';
    const reps=DB.get('representatives'),users=DB.get('users');
    let rep=null,usr=null;
    if(id.startsWith('user_')){
      usr=users.find(x=>x.id===id.slice(5));
      rep=reps.find(r=>(usr?.repId&&r.id===usr.repId)||(usr?.name&&(r.name||'').trim().toLowerCase()===usr.name.trim().toLowerCase()));
    }else{
      rep=reps.find(x=>x.id===id);
      usr=users.find(x=>x.repId===id||(rep?.name&&(x.name||'').trim().toLowerCase()===rep.name.trim().toLowerCase()));
    }
    return {
      name:rep?.name||usr?.name||v?.voterName||'(Unknown)',
      position:rep?.position||usr?.position||usr?.role||'-',
      office:rep?.office||usr?.office||'-'
    };
  }

  function formatSessionDuration(ses){
    if(!ses)return '';
    const startMs=ses.actualStartIso?Date.parse(ses.actualStartIso):(ses.actualStart?Date.parse(ses.actualStart):NaN);
    if(!Number.isFinite(startMs))return '';
    const ongoing=sessionState(ses)==='Ongoing'&&!ses.actualEnd&&!ses.actualEndIso;
    const endMs=ses.actualEndIso?Date.parse(ses.actualEndIso):(ses.actualEnd?Date.parse(ses.actualEnd):(ongoing?Date.now():NaN));
    if(!Number.isFinite(endMs)||endMs<startMs)return '';
    const totalSec=Math.max(0,Math.floor((endMs-startMs)/1000));
    const hrs=Math.floor(totalSec/3600);
    const mins=Math.floor((totalSec%3600)/60);
    const secs=totalSec%60;
    const parts=[];
    if(hrs)parts.push(`${hrs} ${hrs===1?'hour':'hours'}`);
    if(mins)parts.push(`${mins} ${mins===1?'minute':'minutes'}`);
    if(secs||!parts.length)parts.push(`${secs} ${secs===1?'second':'seconds'}`);
    return parts.join(' ')+(ongoing?' (Ongoing)':'');
  }

  function formatMinutes(ses){
    const dur=formatSessionDuration(ses);
    const raw=String(ses?.minutes||'').trim();
    if(!dur)return raw;
    if(/Session Duration:/i.test(raw))return raw;
    const timing=[ses.actualStart?`Started: ${ses.actualStart}`:'',ses.actualEnd?`Ended: ${ses.actualEnd}`:''].filter(Boolean).join(' — ');
    const line=`Session Duration: ${dur}${timing?` (${timing})`:''}`;
    return raw?`${line}\n${raw}`:line;
  }

  function setSessionState(sessionId,nextState){
    if(!PSC.isAdmin())return PSC.toast('Only Administrators can start or end a session.',1);
    const all=DB.get('sessions');
    const idx=all.findIndex(s=>s.id===sessionId);
    if(idx<0)return;
    if(nextState==='Ongoing'||nextState==='Started')return openStartSessionModal(all[idx]);
    const now=new Date();
    const updated={
      ...all[idx],
      sessionStatus:nextState,
      actualEnd:nextState==='Ended'?now.toLocaleString():all[idx].actualEnd,
      actualEndIso:nextState==='Ended'?now.toISOString():all[idx].actualEndIso
    };
    if(nextState==='Ended'){
      const cleanedMin=String(updated.minutes||'').replace(/^Session Duration:[^\n]*\n?/i,'').trim();
      updated.minutes=formatMinutes({...updated,minutes:cleanedMin});
      updated.duration=formatSessionDuration(updated);
    }
    all[idx]=updated;
    if(!DB.set('sessions',all))return;
    PSC.log(`Ended session ${all[idx].title}${updated.duration?` (Duration: ${updated.duration})`:''}`);
    PSC.toast(`Session "${all[idx].title}" is now ${nextState}.`);
    PSC.render();
  }

  function getVotes(sessionId,topic='session'){
    return DB.get('votes').filter(v=>v.session===sessionId&&(v.topic||'session')===topic&&normChoice(v.choice));
  }

  const isItemLocked=item=>Boolean(item&&(item.resolutionId||item.finalized));
  const thresholdLabel=t=>t==='two_thirds'?'Two-Thirds Majority (≥ 2/3)':'Simple Majority (>50%)';
  const isItemVotingOpen=item=>{
    if(!item||isItemLocked(item))return false;
    if((item.maxStep||1)<5)return false;
    return item.votingOpen===true||(item.votingOpen===undefined&&(item.maxStep||1)===5);
  };
  const getSeconders=item=>{
    if(!item)return [];
    if(Array.isArray(item.seconders)&&item.seconders.length)return item.seconders;
    if(item.seconder)return [{id:item.seconder,name:voterName(item.seconder),note:item.secondNote||'',at:''}];
    return [];
  };
  const isSecondOpen=item=>{
    if(!item||isItemLocked(item)||item.secondFailed)return false;
    if((item.maxStep||1)<3)return false;
    return item.secondOpen===true||(item.secondOpen===undefined&&(item.maxStep||1)===3);
  };
  const isSamePerson=(voter,repId)=>{
    if(!voter||!repId)return false;
    if(voter.id===repId)return true;
    const rn=(repName(repId)||'').trim().toLowerCase();
    return Boolean(rn&&rn!=='(unknown)'&&(voter.name||'').trim().toLowerCase()===rn);
  };
  function checkSecondEligibility(session,item,voter){
    if(!isStarted(session))return {ok:false,reason:'This session is not currently Ongoing.'};
    if(!item||isItemLocked(item))return {ok:false,reason:'This motion has been finalized and locked.'};
    if(!isSecondOpen(item))return {ok:false,reason:'Seconding is closed for this motion.'};
    if(!voter)return {ok:false,reason:'Log in to second this motion.'};
    const moverId=item.mover||item.proposer;
    if(isSamePerson(voter,moverId))return {ok:false,isMover:true,reason:'You moved this motion. Another representative must second it before discussion can begin.'};
    if(item.presentOnly!==false&&!isVoterPresent(session.id,voter)){
      return {ok:false,presentBlocked:true,reason:'Present-only rule is active: only members marked Present or Late in this session can second this motion.'};
    }
    return {ok:true,reason:''};
  }
  function toggleSecond(itemId,note=''){
    const me=currentVoter();
    const item=allItems().find(x=>x.id===itemId);
    if(!item)return false;
    const session=DB.get('sessions').find(s=>s.id===item.sessionId);
    const elig=checkSecondEligibility(session,item,me);
    if(!elig.ok){PSC.toast(elig.reason,1);return false}
    const list=[...getSeconders(item)];
    const idx=list.findIndex(x=>x.id===me.id);
    let added=false;
    if(idx>=0){
      list.splice(idx,1);
    }else{
      list.push({id:me.id,name:me.name,note:String(note||'').trim(),at:new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})});
      added=true;
    }
    const primary=list[0]||null;
    saveItem({
      ...item,
      seconders:list,
      seconder:primary?.id||'',
      secondNote:primary?.note||'',
      secondFailed:false
    });
    PSC.log(`${added?'Seconded':'Withdrew second on'} motion ${item.motionNo||item.title} by ${me.name}`);
    PSC.toast(added?`You seconded Motion ${item.motionNo||item.title}!`:'Your second was withdrawn.');
    return true;
  }

  function isVoterPresent(sessionId,voter){
    if(!voter)return false;
    const att=DB.get('attendance').filter(a=>a.session===sessionId&&(a.status==='Present'||a.status==='Late'));
    if(att.some(a=>a.member===voter.id))return true;
    const nm=(voter.name||'').trim().toLowerCase();
    return att.some(a=>(PSC.name('representatives',a.member)||'').trim().toLowerCase()===nm);
  }

  function checkVotingEligibility(sessionId,topic,voter){
    const ses=DB.get('sessions').find(x=>x.id===sessionId);
    if(!isStarted(ses))return {ok:false,open:false,reason:'This session is not currently Ongoing.'};
    let item=null;
    if(topic&&topic.startsWith('item_')){
      item=allItems().find(x=>x.id===topic.slice(5))||null;
      if(!item)return {ok:false,open:false,reason:'Agenda item not found.'};
      if(isItemLocked(item))return {ok:false,open:false,item,reason:'This motion has been finalized and locked.'};
      if((item.maxStep||1)<5)return {ok:false,open:false,item,reason:`Voting is not open yet (currently at Step ${item.maxStep||1}: ${PARL_STEPS[(item.maxStep||1)-1]?.label||''}).`};
      if(!isItemVotingOpen(item))return {ok:false,open:false,item,reason:'Voting is currently closed by the Presiding Officer.'};
    }
    const presentOnly=item?item.presentOnly!==false:false;
    if(presentOnly&&voter&&!isVoterPresent(sessionId,voter)){
      return {ok:false,open:true,item,presentBlocked:true,reason:'Present-only voting is active: only members marked Present or Late in this session can vote.'};
    }
    return {ok:true,open:true,item,reason:''};
  }

  function summarizeVotes(sessionId,topic='session'){
    const vs=getVotes(sessionId,topic);
    const yes=vs.filter(v=>normChoice(v.choice)==='YES').length;
    const no=vs.filter(v=>normChoice(v.choice)==='NO').length;
    const cast=yes+no;
    const item=topic&&topic.startsWith('item_')?allItems().find(x=>x.id===topic.slice(5)):null;
    const threshold=item?.threshold==='two_thirds'?'two_thirds':'simple';
    const needed=cast?(threshold==='two_thirds'?Math.ceil((cast*2)/3):Math.floor(cast/2)+1):1;
    const repNames=new Set(activeReps().map(r=>(r.name||'').trim().toLowerCase()));
    const extraUsers=DB.get('users').filter(u=>u.role!=='Administrator'&&!repNames.has((u.name||'').trim().toLowerCase())).length;
    const total=Math.max(cast,activeReps().length+extraUsers);
    let outcome='No Votes Yet',tieBroken=false;
    if(cast>0){
      if(threshold==='two_thirds'){
        outcome=yes*3>=cast*2?'Approved':'Rejected';
      }else if(yes>no){
        outcome='Approved';
      }else if(no>yes){
        outcome='Rejected';
      }else if(item?.tieBreaker==='YES'){
        outcome='Approved';tieBroken=true;
      }else if(item?.tieBreaker==='NO'){
        outcome='Rejected';tieBroken=true;
      }else{
        outcome='Tie';
      }
    }
    const tbTxt=tieBroken?` (Tie broken by Chair: ${item.tieBreaker})`:'';
    return {yes,no,cast,total,threshold,thresholdText:thresholdLabel(threshold),needed,outcome,tieBroken,text:`YES: ${yes}, NO: ${no} (${cast} voted — ${outcome}${tbTxt})`};
  }

  function syncSessionFields(sessionId){
    const sessions=DB.get('sessions');
    const idx=sessions.findIndex(s=>s.id===sessionId);
    if(idx<0)return;
    const items=allItems().filter(x=>x.sessionId===sessionId);
    if(!items.length){
      const sum=summarizeVotes(sessionId,'session');
      if(sum.cast){sessions[idx]={...sessions[idx],votes:sum.text};DB.set('sessions',sessions)}
      return;
    }
    const proposals=items.map((x,i)=>`${i+1}. ${x.title} (by ${repName(x.proposer)})`).join('\n');
    const motions=items.filter(x=>x.motionText).map(x=>`${x.motionNo}: ${x.motionText} [Moved: ${repName(x.mover)}${x.seconder?`, Seconded: ${voterName(x.seconder)}`:''}]`).join('\n');
    const votes=items.filter(x=>x.maxStep>=5).map(x=>`${x.title}: ${summarizeVotes(sessionId,'item_'+x.id).text}`).join('\n');
    const decisions=items.filter(x=>x.decision).map(x=>`${x.title}: ${x.decision}${x.resolutionNo?` (${x.resolutionNo})`:''}`).join('\n');
    sessions[idx]={
      ...sessions[idx],
      proposals:proposals||sessions[idx].proposals||'',
      motions:motions||sessions[idx].motions||'',
      votes:votes||sessions[idx].votes||'',
      decisions:decisions||sessions[idx].decisions||''
    };
    DB.set('sessions',sessions);
  }

  function syncMotionRecord(item){
    if(!item.motionText)return;
    const all=DB.get('motions');
    const ses=DB.get('sessions').find(s=>s.id===item.sessionId);
    const sum=summarizeVotes(item.sessionId,'item_'+item.id);
    const status=item.decision==='Approved'?'Approved':item.decision==='Rejected'||item.secondFailed?'Rejected':'Pending';
    const rec={
      id:item.motionId||DB.id(),
      number:item.motionNo||('M-'+item.id.slice(-4).toUpperCase()),
      session:item.sessionId,
      description:item.motionText,
      mover:item.mover||item.proposer,
      seconder:item.seconder||'',
      date:(ses?.date||new Date().toISOString()).slice(0,10),
      discussion:(item.comments||[]).map(c=>`${repName(c.member)} (${c.stance||'Comment'}): ${c.text}`).join('\n'),
      result:sum.cast?sum.text:'',
      status,
      remarks:item.decisionNote||''
    };
    const idx=all.findIndex(m=>(item.motionId&&m.id===item.motionId)||(m.session===item.sessionId&&m.number===rec.number));
    if(idx>=0){rec.id=all[idx].id;all[idx]=rec}else all.push(rec);
    item.motionId=rec.id;
    DB.set('motions',all);
  }

  function saveItem(item){
    syncMotionRecord(item);
    const list=allItems();
    const idx=list.findIndex(x=>x.id===item.id);
    if(idx>=0)list[idx]=item;else list.push(item);
    saveItems(list);
    syncSessionFields(item.sessionId);
  }

  function castVote(sessionId,topic,memberId,choice){
    const me=currentVoter();
    if(!me||memberId!==me.id){PSC.toast('You can only cast your own vote.',1);return false}
    const elig=checkVotingEligibility(sessionId,topic,me);
    if(!elig.ok){PSC.toast(elig.reason,1);return false}
    let all=DB.get('votes');
    const same=v=>v.session===sessionId&&(v.topic||'session')===topic&&v.member===me.id;
    const existing=all.find(same);
    all=all.filter(v=>!same(v));
    if(choice){
      all.push({id:existing?.id||DB.id(),session:sessionId,topic,member:me.id,voterName:me.name,choice,at:new Date().toLocaleString()});
    }
    if(!DB.set('votes',all))return false;
    if(topic.startsWith('item_')){
      const item=allItems().find(x=>x.id===topic.slice(5));
      if(item)syncMotionRecord(item);
    }else if(topic!=='session'){
      const sum=summarizeVotes(sessionId,topic);
      const motions=DB.get('motions');
      const idx=motions.findIndex(m=>m.id===topic);
      if(idx>=0){motions[idx]={...motions[idx],result:sum.text};DB.set('motions',motions)}
    }
    syncSessionFields(sessionId);
    PSC.log(`${choice?`Voted ${choice}`:'Cleared vote'} by ${me.name} in ${PSC.name('sessions',sessionId)}`);
    return true;
  }

  function nextNumber(prefix,list){
    const yr=new Date().getFullYear();
    const n=list.length+1;
    let code=`${prefix}-${yr}-${String(n).padStart(2,'0')}`;
    let bump=n;
    while(list.some(x=>x.number===code)){bump++;code=`${prefix}-${yr}-${String(bump).padStart(2,'0')}`}
    return code;
  }

  function openVoteModal(session,onUpdate){
    if(!isStarted(session)){
      return PSC.toast(sessionState(session)==='Ended'?'This session has already ended. Only an Administrator can reopen it.':'This session has not been started yet. Only an Administrator can start a session.',1);
    }
    const e=PSC.esc,me=currentVoter();
    const items=allItems().filter(x=>x.sessionId===session.id);
    const motions=DB.get('motions').filter(m=>m.session===session.id&&!items.some(x=>x.motionId===m.id));
    let topic=items.length?'item_'+items[items.length-1].id:'session';

    const drawModal=()=>{
      const vs=getVotes(session.id,topic);
      const myVote=me?vs.find(v=>v.member===me.id):null;
      const myChoice=normChoice(myVote?.choice);
      const sum=summarizeVotes(session.id,topic);
      const elig=checkVotingEligibility(session.id,topic,me);

      const castRows=vs.map(v=>{
        const ch=normChoice(v.choice);
        return `<div class="vote-row">
          <div class="vote-rep"><strong>${e(voterName(v))}</strong>${v.member===me?.id?' <span class="vote-code">You</span>':''}<div class="vote-meta">${v.at?`Voted ${e(v.at)}`:''}</div></div>
          <span class="badge ${ch==='YES'?'Approved':'Rejected'}">${e(ch)}</span>
        </div>`;
      }).join('');

      PSC.modal(`<div class="vote-modal">
        <h3>VOTE &mdash; ${e(session.title)}</h3>
        <p class="vote-sub">Session #${e(session.number)}${session.type?` (${e(session.type)})`:''} &middot; ${e(sessionDateText(session))} &middot; ${e(session.venue)}${session.officer?` &middot; Presiding Officer: ${e(session.officer)}`:''}${session.secretary?` &middot; Secretary: ${e(session.secretary)}`:''}</p>
        <label class="vote-topic">Voting Item
          <select id="vote-topic-sel">
            ${items.map(x=>`<option value="item_${e(x.id)}" ${topic==='item_'+x.id?'selected':''}>Proposal/Motion: ${e(x.title)}${x.motionNo?` (${e(x.motionNo)})`:''}</option>`).join('')}
            ${motions.map(m=>`<option value="${e(m.id)}" ${topic===m.id?'selected':''}>Motion ${e(m.number)}: ${e(m.description.slice(0,60))}</option>`).join('')}
            <option value="session" ${topic==='session'?'selected':''}>General Session Vote (${e(session.title)})</option>
          </select>
        </label>
        <div class="vote-tally vote-tally-3">
          <div class="vt vt-yes"><span>YES</span><b>${sum.yes}</b></div>
          <div class="vt vt-no"><span>NO</span><b>${sum.no}</b></div>
          <div class="vt vt-pend"><span>Total Voted</span><b>${sum.cast}</b></div>
        </div>
        ${me&&!PSC.isAdmin()?(elig.ok?`<div class="my-ballot">
          <div class="vote-rep">
            <div class="my-ballot-lbl">Your Ballot &middot; ${e(sum.thresholdText)}</div>
            <strong>${e(me.name)}</strong>${me.code?` <span class="vote-code">${e(me.code)}</span>`:''}
            <div class="vote-meta">${e(me.meta)}${myVote?.at?` · Voted ${e(myChoice)} (${e(myVote.at)})`:' · Not voted yet'}</div>
          </div>
          <div class="vote-btns" id="modal-my-vote">
            ${VOTE_CHOICES.map(c=>`<button type="button" class="v-opt v-${c.toLowerCase()}${myChoice===c?' on':''}" data-choice="${c}">${c}</button>`).join('')}
          </div>
        </div>`:`<div class="pf-alert pf-alert-warn">${e(elig.reason)}</div>`):''}
        <div class="vote-list-hdr">Votes Cast (${vs.length})</div>
        <div class="vote-list">${castRows||'<p class="vote-empty">No votes cast yet.</p>'}</div>
      </div>`);

      const topicSel=document.getElementById('vote-topic-sel');
      if(topicSel)topicSel.onchange=()=>{topic=topicSel.value;drawModal()};

      const myBox=document.getElementById('modal-my-vote');
      if(myBox&&me)myBox.onclick=ev=>{
        const btn=ev.target.closest('[data-choice]');
        if(!btn)return;
        const choice=btn.dataset.choice;
        const next=myChoice===choice?null:choice;
        if(castVote(session.id,topic,me.id,next)){
          PSC.toast(next?`You voted ${next}.`:'Your vote was cleared.');
          onUpdate?.();
          drawModal();
        }
      };
    };

    drawModal();
  }

  function renderStepBody(step,session,item,reps,canEdit){
    const e=PSC.esc;
    if(!reps.length){
      return `<div class="pf-empty">Add at least one <strong>Active Representative</strong> under <a href="#representatives">Representatives</a> to run the 7-step parliamentary process.</div>`;
    }

    // STEP 1: PROPOSAL
    if(step===1){
      return `<form id="pf-s1" class="pf-form">
        <div class="pf-step-hdr"><span class="pf-badge">Step 1 &middot; Proposal</span><p>A representative suggests an idea for the assembly to consider (e.g., extending lunch breaks).</p></div>
        <div class="pf-grid2">
          <label>Proposing Representative *
            <select name="proposer" required ${canEdit?'':'disabled'}>
              <option value="">Select representative</option>
              ${reps.map(r=>`<option value="${e(r.id)}" ${item?.proposer===r.id?'selected':''}>${e(r.name)}${r.office?` (${e(r.office)})`:''}</option>`).join('')}
            </select>
          </label>
          <label>Proposal Title *
            <input name="title" required ${canEdit?'':'disabled'} value="${e(item?.title||'')}" placeholder="e.g. Extending lunch breaks">
          </label>
        </div>
        <label>Proposal Details / Rationale
          <textarea name="proposalDetails" rows="3" ${canEdit?'':'disabled'} placeholder="Describe the suggestion and why it is being proposed...">${e(item?.proposalDetails||'')}</textarea>
        </label>
        ${canEdit?`<div class="pf-actions"><button>${item?'Save Proposal & Continue to Motion &rarr;':'Submit Proposal & Continue to Motion &rarr;'}</button></div>`:''}
      </form>`;
    }

    if(!item)return `<div class="pf-empty">Complete <strong>Step 1 (Proposal)</strong> first.</div>`;

    // STEP 2: MOTION
    if(step===2){
      const defaultMotion=item.motionText||`I move that the committee approve the proposal: "${item.title}".`;
      const defaultNo=item.motionNo||nextNumber('M',DB.get('motions'));
      const curThresh=item.threshold==='two_thirds'?'two_thirds':'simple';
      return `<form id="pf-s2" class="pf-form">
        <div class="pf-step-hdr"><span class="pf-badge">Step 2 &middot; Motion</span><p>The representative formally proposes the idea as a motion for official action.</p></div>
        <div class="pf-summary-box"><strong>Proposal:</strong> ${e(item.title)} <span class="pf-muted">by ${e(repName(item.proposer))}</span>${item.proposalDetails?`<div class="pf-muted">${e(item.proposalDetails)}</div>`:''}</div>
        <div class="pf-grid2">
          <label>Motion Number *
            <input name="motionNo" required ${canEdit?'':'disabled'} value="${e(defaultNo)}">
          </label>
          <label>Moved By (Representative) *
            <select name="mover" required ${canEdit?'':'disabled'}>
              ${reps.map(r=>`<option value="${e(r.id)}" ${(item.mover||item.proposer)===r.id?'selected':''}>${e(r.name)}</option>`).join('')}
            </select>
          </label>
        </div>
        <label>Required Voting Threshold *
          <select name="threshold" ${canEdit?'':'disabled'}>
            <option value="simple" ${curThresh==='simple'?'selected':''}>Simple Majority (&gt; 50% YES votes)</option>
            <option value="two_thirds" ${curThresh==='two_thirds'?'selected':''}>Two-Thirds Majority (&ge; 2/3 YES votes — Special / Emergency)</option>
          </select>
        </label>
        <label>Formal Motion Statement *
          <textarea name="motionText" rows="3" required ${canEdit?'':'disabled'}>${e(defaultMotion)}</textarea>
        </label>
        ${canEdit?`<div class="pf-actions"><button type="button" class="alt" data-goto="1">&larr; Back</button><button>Formally Propose Motion &rarr;</button></div>`:''}
      </form>`;
    }

    // STEP 3: SECOND
    if(step===3){
      const moverId=item.mover||item.proposer;
      const secs=getSeconders(item);
      const sOpen=isSecondOpen(item);
      const presentOnly=item.presentOnly!==false;
      const me=currentVoter();
      const mySec=me?secs.find(x=>x.id===me.id):null;
      const elig=checkSecondEligibility(session,item,me);
      const hasSecond=secs.length>0;

      return `<div class="pf-form">
        <div class="pf-step-hdr">
          <span class="pf-badge">Step 3 &middot; Second</span>
          <span class="badge ${hasSecond?'Approved':'Special'}">${hasSecond?`Seconded (${secs.length})`:'Awaiting Second'}</span>
          <span class="badge ${sOpen?'Approved':'Rejected'}">${sOpen?'Seconding Open':'Seconding Closed'}</span>
          <p>At least one other representative (not the Mover) must second the motion from the <strong>Cast Vote</strong> page before discussion can begin.</p>
        </div>
        <div class="pf-summary-box">
          <strong>Motion ${e(item.motionNo)}:</strong> ${e(item.motionText)}
          <div class="pf-muted">Moved by <strong>${e(repName(moverId))}</strong></div>
        </div>
        ${item.secondFailed?`<div class="pf-alert pf-alert-bad">This motion was dropped for lack of a second.</div>`:''}
        ${PSC.isAdmin()&&canEdit?`<div class="pf-vrules">
          <div class="pf-vrules-left">
            <button type="button" class="${sOpen?'del':'pf-start-btn'} att-xs" id="pf-toggle-sopen">${sOpen?'Close Seconding':'Reopen Seconding'}</button>
            <span class="pf-muted">${hasSecond?`Primary Seconder: <strong>${e(voterName({member:secs[0].id,voterName:secs[0].name}))}</strong>`:'Waiting for a representative to click <strong>Second This Motion</strong> on their Staff page...'}</span>
          </div>
          <label class="att-inline-chk"><input type="checkbox" id="pf-sec-present" ${presentOnly?'checked':''}> Present/Late members only</label>
        </div>`:''}
        ${!PSC.isAdmin()&&me?(elig.ok?`<div class="my-ballot">
          <div class="vote-rep">
            <div class="my-ballot-lbl">Second the Motion</div>
            <strong>${e(me.name)}</strong>
            <div class="vote-meta">${mySec?`You seconded this motion${mySec.at?` at ${e(mySec.at)}`:''}`:'Support bringing this motion to the floor for discussion.'}</div>
          </div>
          <button type="button" class="${mySec?'alt':'pf-start-btn'}" id="pf-my-second">${mySec?'Withdraw Second':'Second This Motion'}</button>
        </div>`:`<div class="pf-alert pf-alert-warn">${e(elig.reason)}</div>`):''}
        <div class="vote-list-hdr">Seconders / Supporters (${secs.length})</div>
        <div class="vote-list">
          ${secs.map((sc,i)=>{
            const info=voterInfo({member:sc.id,voterName:sc.name});
            return `<div class="vote-row">
              <div class="vote-rep">
                <strong>${e(info.name)}</strong>${i===0?' <span class="badge Approved">Primary Seconder</span>':' <span class="vote-code">Supporter</span>'}
                <div class="vote-meta">${e([info.position,info.office].filter(x=>x&&x!=='-').join(' · ')||'Member')}${sc.at?` · ${e(sc.at)}`:''}${sc.note?` — “${e(sc.note)}”`:''}</div>
              </div>
              <span class="badge Approved">Seconded ✓</span>
            </div>`;
          }).join('')||'<p class="vote-empty">No representative has seconded this motion yet. Representatives can click <strong>Second This Motion</strong> on the <strong>Cast Vote</strong> page.</p>'}
        </div>
        ${canEdit?`<div class="pf-actions">
          <button type="button" class="alt" data-goto="2">&larr; Back</button>
          <button type="button" id="pf-to-disc" ${hasSecond?'':'disabled'}>Proceed to Step 4: Discussion &rarr;</button>
          <button type="button" class="del" id="pf-no-second">No Second (Drop Motion)</button>
        </div>`:''}
      </div>`;
    }

    // STEP 4: DISCUSSION
    if(step===4){
      const comments=item.comments||[];
      return `<div class="pf-form">
        <div class="pf-step-hdr"><span class="pf-badge">Step 4 &middot; Discussion</span><p>Members share their opinions, questions, and arguments on the seconded motion.</p></div>
        <div class="pf-summary-box">
          <strong>Motion ${e(item.motionNo)}:</strong> ${e(item.motionText)}
          <div class="pf-muted">Moved by <strong>${e(repName(item.mover))}</strong> &middot; Seconded by <strong>${e(voterName(item.seconder))}</strong></div>
        </div>
        ${isStarted(session)&&!isItemLocked(item)?`<form id="pf-s4-add" class="pf-disc-add">
          <div class="pf-grid3">
            <label>Speaker (Representative) *
              <select name="member" required>
                <option value="">Select speaker</option>
                ${reps.map(r=>`<option value="${e(r.id)}">${e(r.name)}</option>`).join('')}
              </select>
            </label>
            <label>Position / Stance
              <select name="stance">
                <option value="In Favor">In Favor</option>
                <option value="Against">Against</option>
                <option value="Comment">Comment / Question</option>
              </select>
            </label>
            <label class="pf-span-full">Opinion or Argument *
              <textarea name="text" rows="2" required placeholder="Share member opinion, concern, or argument..."></textarea>
            </label>
          </div>
          <button type="submit">Add Opinion to Discussion</button>
        </form>`:''}
        <div class="pf-disc-list">
          ${comments.length?comments.map(c=>`<div class="pf-disc-item">
            <div class="pf-disc-top">
              <strong>${e(repName(c.member))}</strong>
              <span class="badge ${c.stance==='In Favor'?'Approved':c.stance==='Against'?'Rejected':''}">${e(c.stance||'Comment')}</span>
              <small class="pf-muted">${e(c.at||'')}</small>
              ${canEdit?`<button type="button" class="pf-del-c" data-del-c="${e(c.id)}" title="Remove comment">&times;</button>`:''}
            </div>
            <p>${e(c.text)}</p>
          </div>`).join(''):'<p class="pf-empty-sm">No opinions recorded yet. Representatives can add their arguments above.</p>'}
        </div>
        ${canEdit?`<div class="pf-actions">
          <button type="button" class="alt" data-goto="3">&larr; Back</button>
          <button type="button" id="pf-to-vote">Close Discussion & Proceed to Voting &rarr;</button>
        </div>`:''}
      </div>`;
    }

    // STEP 5: VOTING (YES or NO)
    if(step===5){
      const topic='item_'+item.id;
      const vs=getVotes(session.id,topic);
      const sum=summarizeVotes(session.id,topic);
      const me=currentVoter();
      const myVote=me?vs.find(v=>v.member===me.id):null;
      const myChoice=normChoice(myVote?.choice);
      const vOpen=isItemVotingOpen(item);
      const presentOnly=item.presentOnly!==false;
      const elig=checkVotingEligibility(session.id,topic,me);
      const canSelfVote=!PSC.isAdmin()&&Boolean(me)&&elig.ok;
      const q=(st().voteFilter||'').trim().toLowerCase();
      const shownVotes=vs.filter(v=>!q||voterName(v).toLowerCase().includes(q));
      const yesPct=sum.cast?Math.round(sum.yes/sum.cast*100):0;
      const noPct=sum.cast?100-yesPct:0;

      return `<div class="pf-form">
        <div class="pf-step-hdr">
          <span class="pf-badge">Step 5 &middot; Voting</span>
          <span class="badge ${vOpen?'Approved':'Rejected'}">${vOpen?'Voting Open':'Voting Closed'}</span>
          <span class="badge Regular">${e(sum.thresholdText)}</span>
          <p>${PSC.isAdmin()?'Control the voting window and monitor live <strong>YES</strong> / <strong>NO</strong> votes before finalizing.':'Cast your own <strong>YES</strong> or <strong>NO</strong> vote while voting is open.'}</p>
        </div>
        <div class="pf-summary-box">
          <strong>Motion ${e(item.motionNo)}:</strong> ${e(item.motionText)}
          <div class="pf-muted">Moved by <strong>${e(repName(item.mover))}</strong> &middot; Seconded by <strong>${e(voterName(item.seconder))}</strong></div>
        </div>
        ${PSC.isAdmin()&&canEdit?`<div class="pf-vrules">
          <div class="pf-vrules-left">
            <button type="button" class="${vOpen?'del':'pf-start-btn'} att-xs" id="pf-toggle-vopen">${vOpen?'Close Voting Window':'Open Voting Window'}</button>
            <label class="pf-inline-sel"><span>Threshold:</span>
              <select id="pf-v-thresh">
                <option value="simple" ${sum.threshold==='simple'?'selected':''}>Simple Majority (&gt;50%)</option>
                <option value="two_thirds" ${sum.threshold==='two_thirds'?'selected':''}>Two-Thirds (&ge; 2/3)</option>
              </select>
            </label>
          </div>
          <label class="att-inline-chk"><input type="checkbox" id="pf-present-only" ${presentOnly?'checked':''}> Present/Late members only</label>
        </div>`:''}
        <div class="vote-tally vote-tally-3">
          <div class="vt vt-yes"><span>YES</span><b>${sum.yes}</b></div>
          <div class="vt vt-no"><span>NO</span><b>${sum.no}</b></div>
          <div class="vt vt-pend"><span>Total Voted</span><b>${sum.cast}</b></div>
        </div>
        ${sum.cast?`<div class="pf-bar-wrap" aria-label="Vote proportion"><div class="pf-bar-yes" style="width:${yesPct}%">${yesPct>12?`YES ${yesPct}%`:''}</div><div class="pf-bar-no" style="width:${noPct}%">${noPct>12?`NO ${noPct}%`:''}</div></div>`:''}
        ${!PSC.isAdmin()&&me?(canSelfVote?`<div class="my-ballot">
          <div class="vote-rep">
            <div class="my-ballot-lbl">Your Ballot</div>
            <strong>${e(me.name)}</strong>${me.code?` <span class="vote-code">${e(me.code)}</span>`:''}
            <div class="vote-meta">${e(me.meta)}${myVote?.at?` · Voted ${e(myChoice)} (${e(myVote.at)})`:' · Not voted yet'}</div>
          </div>
          <div class="vote-btns" id="pf-my-vote">
            ${VOTE_CHOICES.map(c=>`<button type="button" class="v-opt v-${c.toLowerCase()}${myChoice===c?' on':''}" data-choice="${c}">${c}</button>`).join('')}
          </div>
        </div>`:`<div class="pf-alert pf-alert-warn">${e(elig.reason)}</div>`):''}
        <div class="vote-tools">
          <input id="pf-vote-search" placeholder="Search voter by name..." value="${e(st().voteFilter||'')}">
          ${PSC.isAdmin()&&canEdit&&vs.length?'<button type="button" class="alt" id="pf-vote-reset">Reset Votes</button>':''}
        </div>
        <div class="vote-list" id="pf-vote-list">
          ${shownVotes.map(v=>{
            const ch=normChoice(v.choice);
            return `<div class="vote-row">
              <div class="vote-rep">
                <strong>${e(voterName(v))}</strong>${v.member===me?.id?' <span class="vote-code">You</span>':''}
                <div class="vote-meta">${v.at?`Voted ${e(v.at)}`:''}</div>
              </div>
              <span class="badge ${ch==='YES'?'Approved':'Rejected'}">${e(ch)}</span>
            </div>`;
          }).join('')||'<p class="vote-empty">No votes cast yet. Members can cast their votes from the Voting page while Voting is Open.</p>'}
        </div>
        ${canEdit?`<div class="pf-actions">
          <button type="button" class="alt" data-goto="4">&larr; Back to Discussion</button>
          <button type="button" id="pf-to-decision" ${sum.cast?'':'disabled'}>Close Voting &amp; Determine Decision &rarr;</button>
        </div>`:''}
      </div>`;
    }

    // STEP 6: DECISION
    if(step===6){
      const topic='item_'+item.id;
      const vs=getVotes(session.id,topic);
      const sum=summarizeVotes(session.id,topic);
      const yesVoters=vs.filter(v=>normChoice(v.choice)==='YES').map(v=>voterName(v));
      const noVoters=vs.filter(v=>normChoice(v.choice)==='NO').map(v=>voterName(v));
      const isApproved=sum.outcome==='Approved';
      const isRejected=sum.outcome==='Rejected';
      const isRawTie=sum.threshold==='simple'&&sum.cast>0&&sum.yes===sum.no;
      const isTie=sum.outcome==='Tie';

      return `<div class="pf-form">
        <div class="pf-step-hdr">
          <span class="pf-badge">Step 6 &middot; Decision</span>
          <span class="badge Regular">${e(sum.thresholdText)}</span>
          <p>The vote threshold determines whether the motion is approved or rejected.</p>
        </div>
        <div class="pf-decision-banner ${isApproved?'dec-ok':isRejected?'dec-no':'dec-tie'}">
          <div class="pf-dec-tag">${isApproved?(sum.tieBroken?'APPROVED — TIE BROKEN BY PRESIDING OFFICER':sum.threshold==='two_thirds'?'APPROVED BY TWO-THIRDS MAJORITY':'APPROVED BY MAJORITY'):isRejected?(sum.tieBroken?'REJECTED — TIE BROKEN BY PRESIDING OFFICER':sum.threshold==='two_thirds'?'REJECTED — TWO-THIRDS NOT REACHED':'REJECTED BY MAJORITY'):isTie?'TIE VOTE — PRESIDING OFFICER TIE-BREAKER REQUIRED':'NO VOTES RECORDED'}</div>
          <h3>${e(item.title)}</h3>
          <p><strong>YES: ${sum.yes}</strong> &nbsp;|&nbsp; <strong>NO: ${sum.no}</strong> &nbsp;(${sum.cast} total vote${sum.cast===1?'':'s'} &middot; Needed: ${sum.needed} YES)</p>
        </div>
        ${isRawTie?`<div class="pf-tie-box">
          <div>
            <strong>Presiding Officer Tie-Breaker</strong>
            <div class="pf-muted">${item.tieBreaker?`Presiding Officer <strong>${e(item.tieBreakerBy||session.officer||'Chair')}</strong> cast the deciding <strong>${e(item.tieBreaker)}</strong> vote${item.tieBreakerAt?` (${e(item.tieBreakerAt)})`:''}.`:`Votes are tied (${sum.yes}–${sum.no}). Presiding Officer <strong>${e(session.officer||'Chair')}</strong> may cast the deciding vote.`}</div>
          </div>
          ${PSC.isAdmin()&&canEdit?`<div class="pf-tie-btns">
            <button type="button" class="v-opt v-yes${item.tieBreaker==='YES'?' on':''}" data-tb="YES">Break Tie: YES</button>
            <button type="button" class="v-opt v-no${item.tieBreaker==='NO'?' on':''}" data-tb="NO">Break Tie: NO</button>
            ${item.tieBreaker?'<button type="button" class="alt att-xs" data-tb="">Clear</button>':''}
          </div>`:''}
        </div>`:''}
        <div class="pf-grid2">
          <div class="pf-voter-box ok"><h4>Voted YES (${yesVoters.length})</h4>${yesVoters.length?`<ul>${yesVoters.map(n=>`<li>${e(n)}</li>`).join('')}</ul>`:'<p class="pf-muted">None</p>'}</div>
          <div class="pf-voter-box no"><h4>Voted NO (${noVoters.length})</h4>${noVoters.length?`<ul>${noVoters.map(n=>`<li>${e(n)}</li>`).join('')}</ul>`:'<p class="pf-muted">None</p>'}</div>
        </div>
        <label>Decision Notes / Remarks (optional)
          <textarea id="pf-dec-note" rows="2" ${canEdit?'':'disabled'} placeholder="Record official ruling or presiding officer remarks...">${e(item.decisionNote||'')}</textarea>
        </label>
        ${canEdit?`<div class="pf-actions">
          <button type="button" class="alt" data-goto="5">&larr; Back to Voting</button>
          ${isApproved?'<button type="button" id="pf-to-res">Confirm Approval &amp; Record Official Resolution &rarr;</button>':''}
          ${isRejected||isTie?'<button type="button" class="alt" id="pf-save-rejected">Finalize Decision as Not Passed</button>':''}
        </div>`:''}
      </div>`;
    }

    // STEP 7: RESOLUTION
    if(step===7){
      const sum=summarizeVotes(session.id,'item_'+item.id);
      const existingRes=item.resolutionId?DB.get('resolutions').find(r=>r.id===item.resolutionId):null;
      if(sum.outcome!=='Approved'&&!existingRes){
        return `<div class="pf-form">
          <div class="pf-step-hdr"><span class="pf-badge">Step 7 &middot; Resolution</span><p>Only decisions approved by a majority vote are recorded as official resolutions.</p></div>
          <div class="pf-alert pf-alert-bad">This motion was <strong>${e(sum.outcome)}</strong> (${e(sum.text)}), so no resolution was issued.</div>
          <div class="pf-actions"><button type="button" class="alt" data-goto="6">&larr; Back to Decision</button></div>
        </div>`;
      }
      if(existingRes){
        return `<div class="pf-form">
          <div class="pf-step-hdr"><span class="pf-badge">Step 7 &middot; Resolution</span><p>The approved decision has been recorded officially in Resolutions Passed.</p></div>
          <div class="pf-res-done">
            <span class="badge Approved">Officially Recorded</span>
            <h3>${e(existingRes.number)} &mdash; ${e(existingRes.title)}</h3>
            <p><strong>Date Passed:</strong> ${e(existingRes.date)} &middot; <strong>Author:</strong> ${e(existingRes.author)} &middot; <strong>Status:</strong> ${e(existingRes.status)}</p>
            <p class="pf-res-desc">${e(existingRes.description)}</p>
            <div class="pf-actions">
              <a class="btn" href="#resolutions">View in Resolutions Passed &rarr;</a>
              ${canEdit?'<button type="button" class="alt" id="pf-new-after">Start Another Proposal</button>':''}
            </div>
          </div>
        </div>`;
      }

      const defaultResNo=nextNumber('RES',DB.get('resolutions'));
      const defaultDate=(session.date||new Date().toISOString()).slice(0,10);
      const defaultDesc=`WHEREAS, ${repName(item.proposer)} proposed "${item.title}";\nWHEREAS, Motion ${item.motionNo} was formally moved by ${repName(item.mover)} and seconded by ${voterName(item.seconder)};\nWHEREAS, after deliberation, the motion was approved by majority vote (${sum.text});\nNOW THEREFORE, BE IT RESOLVED that: ${item.motionText}`;

      return `<form id="pf-s7" class="pf-form">
        <div class="pf-step-hdr"><span class="pf-badge">Step 7 &middot; Resolution</span><p>Record the approved decision as an official resolution in the <strong>Resolutions Passed</strong> registry.</p></div>
        <div class="pf-grid2">
          <label>Resolution Number *
            <input name="number" required ${canEdit?'':'disabled'} value="${e(defaultResNo)}">
          </label>
          <label>Date Passed *
            <input type="date" name="date" required ${canEdit?'':'disabled'} value="${e(defaultDate)}">
          </label>
        </div>
        <div class="pf-grid2">
          <label>Resolution Title *
            <input name="title" required ${canEdit?'':'disabled'} value="${e(item.title)}">
          </label>
          <label>Proponent / Author *
            <input name="author" required ${canEdit?'':'disabled'} value="${e(repName(item.mover||item.proposer))}">
          </label>
        </div>
        <label>Status *
          <select name="status" required ${canEdit?'':'disabled'}>
            <option value="Passed" selected>Passed</option>
            <option value="Pending Implementation">Pending Implementation</option>
            <option value="Implemented">Implemented</option>
          </select>
        </label>
        <label>Official Resolution Text / Description *
          <textarea name="description" rows="4" required ${canEdit?'':'disabled'}>${e(defaultDesc)}</textarea>
        </label>
        <label>Remarks (optional)
          <textarea name="remarks" rows="2" ${canEdit?'':'disabled'}>${e(item.decisionNote||'')}</textarea>
        </label>
        ${canEdit?`<div class="pf-actions">
          <button type="button" class="alt" data-goto="6">&larr; Back</button>
          <button>Record Official Resolution</button>
        </div>`:''}
      </form>`;
    }
    return '';
  }

  function renderBoard(){
    const e=PSC.esc,s=st(),isAdmin=PSC.isAdmin();
    const sessions=DB.get('sessions');
    if(!sessions.length){
      return `<section class="pf-board"><div class="pf-head"><div><h2>Parliamentary Procedure</h2><p class="pf-muted">Proposal &rarr; Motion &rarr; Second &rarr; Discussion &rarr; Voting &rarr; Decision &rarr; Resolution</p></div></div><div class="pf-empty">${isAdmin?'No parliamentary session yet. Click <strong>Add session</strong> below to create a session and start the 7-step parliamentary workflow.':'No parliamentary session yet. Only an <strong>Administrator</strong> can add and start a session.'}</div></section>`;
    }
    if(!s.sessionId||!sessions.some(x=>x.id===s.sessionId))s.sessionId=sessions[0].id;
    const session=sessions.find(x=>x.id===s.sessionId);
    const state=sessionState(session);
    const started=state==='Ongoing';
    const canManage=started&&canParticipate();
    const items=allItems().filter(x=>x.sessionId===session.id);
    if(s.itemId&&s.itemId!=='__new__'&&!items.some(x=>x.id===s.itemId))s.itemId='';
    if(!s.itemId&&items.length)s.itemId=items[items.length-1].id;
    const item=s.itemId==='__new__'?null:items.find(x=>x.id===s.itemId)||null;
    const locked=isItemLocked(item);
    const canEdit=canManage&&!locked;
    const maxStep=item?Math.max(1,item.maxStep||1):1;
    const activeStep=s.viewStep&&s.viewStep<=maxStep?s.viewStep:maxStep;
    s.viewStep=activeStep;
    const reps=activeReps();
    const stateBadgeClass=state==='Ongoing'?'Approved':state==='Ended'?'Rejected':'';
    const liveQ=started?checkQuorum(session.id):null;

    const agendaChips=items.map((x,i)=>{
      const isCur=item&&x.id===item.id;
      const xLock=isItemLocked(x);
      const xOpen=isItemVotingOpen(x);
      const tag=x.resolutionNo?{cls:'Approved',txt:x.resolutionNo}:x.decision==='Approved'?{cls:'Approved',txt:'Passed'}:x.decision==='Rejected'||x.secondFailed?{cls:'Rejected',txt:'Rejected'}:xOpen?{cls:'Special',txt:'Voting Open'}:{cls:'',txt:`Step ${x.maxStep||1}/7`};
      return `<button type="button" class="pf-chip${isCur?' on':''}" data-item-chip="${e(x.id)}">
        <span class="pf-chip-idx">${i+1}.</span>
        <span class="pf-chip-ttl">${e(x.title)}</span>
        <span class="badge ${tag.cls}">${xLock?'🔒 ':''}${e(tag.txt)}</span>
      </button>`;
    }).join('');

    return `<section class="pf-board" aria-label="Parliamentary Procedure Workflow">
      <div class="pf-head">
        <div>
          <h2>Parliamentary Procedure <span class="badge ${stateBadgeClass}">${e(state)}</span></h2>
          <p class="pf-muted">Follow the 7 steps from initial Proposal to official Resolution</p>
        </div>
        <div class="pf-selectors">
          <label>Session
            <select id="pf-session-sel">
              ${sessions.map(x=>`<option value="${e(x.id)}" ${x.id===session.id?'selected':''}>#${e(x.number)} &mdash; ${e(x.title)} [${e(sessionState(x))}]</option>`).join('')}
            </select>
          </label>
          <label>Proposal / Agenda Item
            <select id="pf-item-sel">
              ${items.length?items.map(x=>`<option value="${e(x.id)}" ${item&&x.id===item.id?'selected':''}>${e(x.title)} (Step ${x.maxStep||1}/7)</option>`).join(''):'<option value="__new__">New Proposal</option>'}
              ${items.length&&canManage?`<option value="__new__" ${!item?'selected':''}>+ Start New Proposal...</option>`:''}
            </select>
          </label>
          ${canManage?'<button type="button" id="pf-new-btn">+ New Proposal</button>':''}
        </div>
      </div>

      ${started?`<div class="sip-banner" aria-label="Session in Progress">
        <div class="sip-top">
          <span class="sip-live"><i class="sip-dot"></i>SESSION IN PROGRESS</span>
          ${session.type?`<span class="badge ${e(session.type)}">${e(session.type)}</span>`:''}
          ${session.quorumRule?`<span class="badge Special">Adopted Rule Override: ${e(session.quorumRule)}</span>`:`<span class="badge Approved">Quorum Verified (${liveQ.present}/${liveQ.total})</span>`}
          ${isAdmin?'<button type="button" class="del att-xs sip-end" id="sip-end-btn">End Session</button>':''}
        </div>
        <div class="sip-grid">
          <div><small>SESSION</small><strong>#${e(session.number)} &mdash; ${e(session.title)}</strong></div>
          <div><small>ACTUAL START</small><strong>${e(session.actualStart||sessionDateText(session))}</strong></div>
          <div><small>VENUE</small><strong>${e(session.venue||'-')}</strong></div>
          <div><small>PRESIDING OFFICER</small><strong>${e(session.officer||'-')}</strong></div>
          <div><small>SECRETARY</small><strong>${e(session.secretary||'-')}</strong></div>
          <div><small>ATTENDANCE</small><strong>${liveQ.present} / ${liveQ.total} Present (Quorum: ${liveQ.total?liveQ.required:'N/A'})</strong></div>
        </div>
      </div>`:`<div class="pf-alert ${state==='Ended'?'pf-alert-bad':'pf-alert-warn'}">${state==='Ended'
        ?`This session has <strong>Ended</strong>${session.actualEnd?` (${e(session.actualEnd)})`:''}.${isAdmin?' Click <strong>Start Session</strong> in the Actions column below to reopen it.':' Proceedings are read-only until an Administrator reopens it.'}`
        :`This session is currently <strong>Scheduled</strong> and has not been started yet.${isAdmin?' Click <strong>Start Session</strong> in the Actions column below to verify session details and quorum.':' Only an <strong>Administrator</strong> can start a session.'}`}</div>`}

      ${items.length?`<div class="pf-agenda-bar" id="pf-agenda-bar" aria-label="Session Agenda Items">
        <span class="pf-ag-lbl">Agenda (${items.length}):</span>
        ${agendaChips}
        ${canManage?`<button type="button" class="pf-chip pf-chip-add${!item?' on':''}" data-item-chip="__new__">+ New Proposal</button>`:''}
      </div>`:''}

      ${locked?`<div class="pf-lock-bar">🔒 <strong>Finalized Official Record:</strong> Steps 1&ndash;6 are locked read-only to preserve audit integrity${item.resolutionNo?` for <strong>${e(item.resolutionNo)}</strong>`:''}.</div>`:''}

      <ol class="pf-stepper" id="pf-stepper">
        ${PARL_STEPS.map(stInfo=>{
          const unlocked=stInfo.n<=maxStep;
          const done=item&&(stInfo.n<maxStep||(stInfo.n===7&&(item.resolutionId||item.finalized)));
          const cur=stInfo.n===activeStep;
          return `<li><button type="button" class="pf-step${cur?' on':''}${done?' done':''}" data-step="${stInfo.n}" ${unlocked?'':'disabled'} title="${e(stInfo.desc)}">
            <span class="pf-num">${done?'✓':stInfo.n}</span>
            <span class="pf-lbl">${stInfo.label}</span>
          </button></li>`;
        }).join('')}
      </ol>

      <div class="pf-body">${started||item?renderStepBody(activeStep,session,item,reps,canEdit):`<div class="pf-empty">${isAdmin?'Click <strong>Start Session</strong> in the Actions column below to begin Step 1 (Proposal).':'Waiting for an <strong>Administrator</strong> to start this session.'}</div>`}</div>
    </section>`;
  }

  function bind(){
    const s=st();
    const sessions=DB.get('sessions');
    const session=sessions.find(x=>x.id===s.sessionId);
    if(!session)return;
    const items=allItems().filter(x=>x.sessionId===session.id);
    const item=s.itemId==='__new__'?null:items.find(x=>x.id===s.itemId)||null;
    const started=isStarted(session);
    const locked=isItemLocked(item);

    document.getElementById('sip-end-btn')?.addEventListener('click',()=>{if(confirm('End this ongoing session?'))setSessionState(session.id,'Ended')});
    document.getElementById('pf-agenda-bar')?.addEventListener('click',ev=>{
      const chip=ev.target.closest('[data-item-chip]');
      if(!chip)return;
      const id=chip.dataset.itemChip;
      s.itemId=id;s.viewStep=id==='__new__'?1:0;PSC.render();
    });
    document.getElementById('pf-session-sel')?.addEventListener('change',ev=>{
      s.sessionId=ev.target.value;s.itemId='';s.viewStep=0;PSC.render();
    });
    document.getElementById('pf-item-sel')?.addEventListener('change',ev=>{
      s.itemId=ev.target.value;s.viewStep=ev.target.value==='__new__'?1:0;PSC.render();
    });
    document.getElementById('pf-new-btn')?.addEventListener('click',()=>{
      s.itemId='__new__';s.viewStep=1;PSC.render();
    });
    document.getElementById('pf-new-after')?.addEventListener('click',()=>{
      s.itemId='__new__';s.viewStep=1;PSC.render();
    });
    document.getElementById('pf-stepper')?.addEventListener('click',ev=>{
      const btn=ev.target.closest('[data-step]');
      if(!btn||btn.disabled)return;
      s.viewStep=parseInt(btn.dataset.step,10);
      PSC.render();
    });
    document.querySelectorAll('[data-goto]').forEach(btn=>btn.onclick=()=>{
      s.viewStep=parseInt(btn.dataset.goto,10);PSC.render();
    });

    // Step 1 submit
    const f1=document.getElementById('pf-s1');
    if(f1)f1.onsubmit=ev=>{
      ev.preventDefault();
      if(locked)return PSC.toast('This item is finalized and locked.',1);
      const proposer=f1.proposer.value,title=f1.title.value.trim(),proposalDetails=f1.proposalDetails.value.trim();
      if(!proposer||!title)return PSC.toast('Representative and Proposal Title are required.',1);
      const next=item?{...item,proposer,title,proposalDetails,maxStep:Math.max(item.maxStep||1,2)}:{
        id:DB.id(),sessionId:session.id,proposer,title,proposalDetails,threshold:session.type==='Emergency'?'two_thirds':'simple',presentOnly:checkQuorum(session.id).present>0&&!session.quorumRule,votingOpen:false,comments:[],maxStep:2,createdAt:new Date().toLocaleString()
      };
      saveItem(next);
      s.itemId=next.id;s.viewStep=2;
      PSC.log(`Submitted proposal "${title}" by ${repName(proposer)}`);
      PSC.toast('Proposal saved. Proceed to Step 2: Motion.');
      PSC.render();
    };

    // Step 2 submit
    const f2=document.getElementById('pf-s2');
    if(f2&&item)f2.onsubmit=ev=>{
      ev.preventDefault();
      if(locked)return PSC.toast('This item is finalized and locked.',1);
      const motionNo=f2.motionNo.value.trim(),mover=f2.mover.value,motionText=f2.motionText.value.trim();
      const threshold=f2.threshold?.value==='two_thirds'?'two_thirds':'simple';
      if(!motionNo||!mover||!motionText)return PSC.toast('Motion Number, Mover, and Statement are required.',1);
      const dup=DB.get('motions').some(m=>m.number===motionNo&&m.id!==item.motionId);
      if(dup)return PSC.toast('Motion number already exists.',1);
      const next={...item,motionNo,mover,motionText,threshold,secondOpen:true,seconders:getSeconders(item).filter(sc=>!isSamePerson({id:sc.id,name:sc.name},mover)),seconder:item.seconder===mover?'':item.seconder,maxStep:Math.max(item.maxStep||2,3)};
      saveItem(next);
      s.viewStep=3;
      PSC.log(`Formally proposed motion ${motionNo} by ${repName(mover)}`);
      PSC.toast('Motion recorded. Now open for a representative to second on Second the Motion!');
      PSC.render();
    };

    // Step 3 live second controls
    document.getElementById('pf-toggle-sopen')?.addEventListener('click',()=>{
      if(!item||locked||!PSC.isAdmin())return;
      const nextOpen=!isSecondOpen(item);
      saveItem({...item,secondOpen:nextOpen});
      PSC.toast(nextOpen?'Seconding is now OPEN.':'Seconding is now CLOSED.');
      PSC.render();
    });
    document.getElementById('pf-sec-present')?.addEventListener('change',ev=>{
      if(!item||locked||!PSC.isAdmin())return;
      saveItem({...item,presentOnly:ev.target.checked});
      PSC.toast(ev.target.checked?'Present/Late-only rule enabled.':'All logged-in members may second/vote.');
      PSC.render();
    });
    document.getElementById('pf-my-second')?.addEventListener('click',()=>{
      if(!item)return;
      if(toggleSecond(item.id,''))PSC.render();
    });
    document.getElementById('pf-to-disc')?.addEventListener('click',()=>{
      if(!item||locked)return;
      const secs=getSeconders(item);
      if(!secs.length)return PSC.toast('At least one representative (other than the mover) must second the motion first.',1);
      saveItem({...item,secondOpen:false,seconder:secs[0].id,secondNote:secs[0].note||'',secondFailed:false,maxStep:Math.max(item.maxStep||3,4)});
      s.viewStep=4;
      PSC.log(`Motion ${item.motionNo} seconded by ${secs[0].name}; discussion opened`);
      PSC.toast('Motion seconded! Discussion is now open.');
      PSC.render();
    });
    document.getElementById('pf-no-second')?.addEventListener('click',()=>{
      if(!item||locked||!confirm('Mark this motion as not seconded (dropped)?'))return;
      const next={...item,seconder:'',seconders:[],secondOpen:false,secondFailed:true,votingOpen:false,finalized:true,decision:'Rejected',decisionNote:'Motion failed for lack of a second.'};
      saveItem(next);
      PSC.log(`Motion ${item.motionNo} dropped (no second)`);
      PSC.toast('Motion marked as not seconded.',1);
      PSC.render();
    });

    // Step 4 discussion
    const f4=document.getElementById('pf-s4-add');
    if(f4&&item)f4.onsubmit=ev=>{
      ev.preventDefault();
      if(!started||locked)return PSC.toast('Discussion is closed.',1);
      const member=f4.member.value,stance=f4.stance.value,text=f4.text.value.trim();
      if(!member||!text)return PSC.toast('Select a speaker and enter their opinion.',1);
      const comments=[...(item.comments||[]),{id:DB.id(),member,stance,text,at:new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}];
      saveItem({...item,comments});
      PSC.log(`Recorded discussion comment by ${repName(member)}`);
      PSC.toast('Opinion added to discussion.');
      PSC.render();
    };
    document.querySelectorAll('[data-del-c]').forEach(btn=>btn.onclick=()=>{
      if(!item||locked)return;
      saveItem({...item,comments:(item.comments||[]).filter(c=>c.id!==btn.dataset.delC)});
      PSC.toast('Comment removed.');
      PSC.render();
    });
    document.getElementById('pf-to-vote')?.addEventListener('click',()=>{
      if(!item||locked)return;
      saveItem({...item,votingOpen:true,maxStep:Math.max(item.maxStep||4,5)});
      s.viewStep=5;
      PSC.log(`Opened voting window for ${item.motionNo}`);
      PSC.toast('Discussion closed. Voting is now OPEN!');
      PSC.render();
    });

    // Step 5 voting
    document.getElementById('pf-toggle-vopen')?.addEventListener('click',()=>{
      if(!item||locked||!PSC.isAdmin())return;
      const nextOpen=!isItemVotingOpen(item);
      saveItem({...item,votingOpen:nextOpen});
      PSC.log(`${nextOpen?'Opened':'Closed'} voting window for ${item.motionNo}`);
      PSC.toast(nextOpen?'Voting window is now OPEN.':'Voting window is now CLOSED.');
      PSC.render();
    });
    document.getElementById('pf-v-thresh')?.addEventListener('change',ev=>{
      if(!item||locked||!PSC.isAdmin())return;
      const threshold=ev.target.value==='two_thirds'?'two_thirds':'simple';
      saveItem({...item,threshold,tieBreaker:threshold==='two_thirds'?'':item.tieBreaker});
      PSC.toast(`Voting threshold set to ${thresholdLabel(threshold)}.`);
      PSC.render();
    });
    document.getElementById('pf-present-only')?.addEventListener('change',ev=>{
      if(!item||locked||!PSC.isAdmin())return;
      saveItem({...item,presentOnly:ev.target.checked});
      PSC.toast(ev.target.checked?'Present/Late-only voting enabled.':'All logged-in members may vote.');
      PSC.render();
    });
    const vsrch=document.getElementById('pf-vote-search');
    if(vsrch)vsrch.oninput=()=>{
      s.voteFilter=vsrch.value;
      const pos=vsrch.selectionStart;
      PSC.render();
      const ni=document.getElementById('pf-vote-search');
      if(ni){ni.focus();ni.setSelectionRange(pos,pos)}
    };
    document.getElementById('pf-vote-reset')?.addEventListener('click',()=>{
      if(!item||locked||!confirm('Reset all YES/NO votes for this motion?'))return;
      const topic='item_'+item.id;
      DB.set('votes',DB.get('votes').filter(v=>!(v.session===session.id&&(v.topic||'session')===topic)));
      saveItem({...item,tieBreaker:'',tieBreakerBy:'',tieBreakerAt:''});
      PSC.toast('Votes reset.');PSC.render();
    });
    document.getElementById('pf-my-vote')?.addEventListener('click',ev=>{
      const btn=ev.target.closest('[data-choice]');
      const me=currentVoter();
      if(!btn||!item||!me)return;
      const topic='item_'+item.id;
      const choice=btn.dataset.choice;
      const cur=normChoice(getVotes(session.id,topic).find(v=>v.member===me.id)?.choice);
      const next=cur===choice?null:choice;
      if(castVote(session.id,topic,me.id,next)){
        PSC.toast(next?`You voted ${next}.`:'Your vote was cleared.');
        PSC.render();
      }
    });
    document.getElementById('pf-to-decision')?.addEventListener('click',()=>{
      if(!item||locked)return;
      const sum=summarizeVotes(session.id,'item_'+item.id);
      if(!sum.cast)return PSC.toast('At least one representative must vote first.',1);
      saveItem({...item,votingOpen:false,decision:sum.outcome,maxStep:Math.max(item.maxStep||5,6)});
      s.viewStep=6;
      PSC.log(`Voting closed on ${item.motionNo}: ${sum.text}`);
      PSC.toast(`Voting closed. Decision: ${sum.outcome}.`);
      PSC.render();
    });

    // Step 6 decision & tie-breaker
    document.querySelectorAll('[data-tb]').forEach(btn=>btn.onclick=()=>{
      if(!item||locked||!PSC.isAdmin())return;
      const tb=btn.dataset.tb;
      const next={...item,tieBreaker:tb,tieBreakerBy:tb?(session.officer||PSC.user.name):'',tieBreakerAt:tb?new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):''};
      saveItem(next);
      const sum=summarizeVotes(session.id,'item_'+item.id);
      saveItem({...next,decision:sum.outcome});
      PSC.log(tb?`Presiding Officer broke tie on ${item.motionNo} with ${tb}`:`Cleared tie-breaker on ${item.motionNo}`);
      PSC.toast(tb?`Tie broken by Presiding Officer: ${tb} (${sum.outcome}).`:'Tie-breaker cleared.');
      PSC.render();
    });
    document.getElementById('pf-to-res')?.addEventListener('click',()=>{
      if(!item||locked)return;
      const decisionNote=document.getElementById('pf-dec-note')?.value.trim()||'';
      saveItem({...item,votingOpen:false,decision:'Approved',decisionNote,maxStep:7});
      s.viewStep=7;
      PSC.toast('Approved. Proceed to Step 7: Resolution.');
      PSC.render();
    });
    document.getElementById('pf-save-rejected')?.addEventListener('click',()=>{
      if(!item||locked)return;
      const sum=summarizeVotes(session.id,'item_'+item.id);
      const decisionNote=document.getElementById('pf-dec-note')?.value.trim()||'';
      saveItem({...item,votingOpen:false,finalized:true,decision:sum.outcome,decisionNote,maxStep:7});
      s.viewStep=7;
      PSC.log(`Finalized decision for ${item.motionNo}: ${sum.outcome}`);
      PSC.toast(`Decision finalized and locked as ${sum.outcome}.`);
      PSC.render();
    });

    // Step 7 resolution
    const f7=document.getElementById('pf-s7');
    if(f7&&item)f7.onsubmit=ev=>{
      ev.preventDefault();
      if(locked)return PSC.toast('Resolution already officially recorded.',1);
      const number=f7.number.value.trim(),title=f7.title.value.trim(),date=f7.date.value,author=f7.author.value.trim(),status=f7.status.value,description=f7.description.value.trim(),remarks=f7.remarks.value.trim();
      if(!number||!title||!date||!author)return PSC.toast('Please fill all required resolution fields.',1);
      const resList=DB.get('resolutions');
      if(resList.some(r=>r.number===number))return PSC.toast('Resolution number already exists.',1);
      const resRec={id:DB.id(),number,title,date,description,author,session:session.id,status,remarks};
      resList.push(resRec);
      if(!DB.set('resolutions',resList))return;
      saveItem({...item,votingOpen:false,finalized:true,decision:'Approved',resolutionId:resRec.id,resolutionNo:number,maxStep:7});
      PSC.log(`Recorded official resolution ${number}: ${title}`);
      PSC.toast(`Resolution ${number} officially recorded and locked!`);
      PSC.render();
    };
  }

  function renderDetails(session){
    const e=PSC.esc;
    const items=allItems().filter(x=>x.sessionId===session.id);
    const blocks=[];
    if(items.length){
      blocks.push(`<h3>Parliamentary Proceedings (${items.length})</h3>${items.map(x=>{
        const sum=summarizeVotes(session.id,'item_'+x.id);
        return `<div class="vote-det-row"><span><strong>${e(x.title)}</strong><br><small>Proposed by ${e(repName(x.proposer))}${x.seconder?` · Seconded by ${e(voterName(x.seconder))}`:''} · Step ${x.maxStep||1}/7${sum.cast?` · ${e(sum.text)}`:''}</small></span><span class="badge ${x.decision==='Approved'?'Approved':x.decision==='Rejected'?'Rejected':''}">${e(x.resolutionNo||x.decision||`Step ${x.maxStep||1}`)}</span></div>`;
      }).join('')}`);
    }
    const genVotes=getVotes(session.id,'session');
    if(genVotes.length){
      const sum=summarizeVotes(session.id,'session');
      blocks.push(`<h3>General Session Votes</h3><p><strong>${e(sum.text)}</strong></p>${genVotes.map(v=>`<div class="vote-det-row"><span>${e(voterName(v))}</span><span class="badge ${normChoice(v.choice)==='YES'?'Approved':'Rejected'}">${e(normChoice(v.choice))}</span></div>`).join('')}`);
    }
    return blocks.join('');
  }

  function renderVotingPage(){
    const e=PSC.esc;
    const vs=PSC.state.staffVote||={sessionId:'',topic:'',filter:''};
    const allSes=DB.get('sessions');
    const openSes=allSes.filter(x=>isStarted(x));
    const closedSes=allSes.filter(x=>sessionState(x)==='Ended');
    const me=currentVoter();

    if(!openSes.length){
      const closedHtml=closedSes.length?`<div class="sv-closed"><h3>Closed Session Results</h3>${closedSes.map(ses=>{
        const items=allItems().filter(x=>x.sessionId===ses.id);
        const dur=formatSessionDuration(ses);
        return `<div class="sv-closed-card"><div class="sv-closed-top"><div><strong>#${e(ses.number)} &mdash; ${e(ses.title)}</strong> <span class="badge Ended">Ended</span><div class="pf-muted">${e((ses.date||'').replace('T',' '))} &middot; ${e(ses.venue)}${dur?` &middot; Duration: <strong>${e(dur)}</strong>`:''}</div></div><button type="button" class="alt att-xs" data-view-ses="${e(ses.id)}">View Minutes</button></div>${items.length?items.map(x=>{const sm=summarizeVotes(ses.id,'item_'+x.id);return `<div class="sv-closed-item"><span>${e(x.title)}</span><span class="badge ${x.decision==='Approved'?'Approved':x.decision==='Rejected'?'Rejected':''}">${e(sm.text)}</span></div>`}).join(''):`<div class="sv-closed-item"><span>General Session</span><span class="badge">${e(summarizeVotes(ses.id,'session').text)}</span></div>`}</div>`;
      }).join('')}</div>`:'';
      main.innerHTML=`<h1>Voting</h1>${renderPreVerificationBoard()}${renderSecondBoard()}<section class="pf-board"><div class="pf-empty"><h3>No Active Voting Session</h3><p>Voting is currently closed. Once enough representatives enter a Scheduled session to meet quorum (or an <strong>Administrator</strong> starts a session), it will start automatically and appear here.</p></div>${closedHtml}</section>`;
      bindPreVerification(renderVotingPage);
      bindSecondBoard(renderVotingPage);
      main.querySelectorAll('[data-view-ses]').forEach(btn=>btn.onclick=()=>{const ses=DB.get('sessions').find(x=>x.id===btn.dataset.viewSes);if(ses)PSC.view('sessions',ses)});
      return;
    }

    if(!vs.sessionId||!openSes.some(x=>x.id===vs.sessionId))vs.sessionId=openSes[0].id;
    const session=openSes.find(x=>x.id===vs.sessionId);
    const items=allItems().filter(x=>x.sessionId===session.id);
    const extraMotions=DB.get('motions').filter(m=>m.session===session.id&&!items.some(x=>x.motionId===m.id));
    const topics=[
      ...items.map(x=>({
        id:'item_'+x.id,
        open:isItemVotingOpen(x),
        label:`${x.motionNo?x.motionNo+': ':''}${x.title}${isItemVotingOpen(x)?' (Voting Open)':''}`,
        title:x.title,
        statement:x.motionText||x.proposalDetails||x.title,
        meta:[x.mover?`Moved by ${repName(x.mover)}`:'',x.seconder?`Seconded by ${repName(x.seconder)}`:''].filter(Boolean).join(' · ')
      })),
      ...extraMotions.map(m=>({
        id:m.id,
        open:true,
        label:`Motion ${m.number}: ${m.description.slice(0,60)}`,
        title:`Motion ${m.number}`,
        statement:m.description,
        meta:[m.mover?`Moved by ${repName(m.mover)}`:'',m.seconder?`Seconded by ${repName(m.seconder)}`:''].filter(Boolean).join(' · ')
      }))
    ];
    if(!topics.length){
      topics.push({id:'session',open:true,label:`General Session Vote (${session.title})`,title:session.title,statement:`General assembly vote for Session #${session.number}: ${session.title}`,meta:session.officer?`Presiding Officer: ${session.officer}`:''});
    }
    const openTopic=topics.find(t=>t.open);
    if(!vs.topic||!topics.some(t=>t.id===vs.topic)){
      vs.topic=(openTopic||topics[topics.length-1]).id;
    }else if(openTopic&&!topics.find(t=>t.id===vs.topic)?.open&&!vs._manualTopic){
      vs.topic=openTopic.id;
    }
    const activeTopic=topics.find(t=>t.id===vs.topic);

    const votes=getVotes(session.id,activeTopic.id);
    const allSesVotes=DB.get('votes').filter(v=>v.session===session.id&&normChoice(v.choice));
    const topicLabelById=id=>topics.find(t=>t.id===id)?.label||(id==='session'?'General Session Vote':'Motion');
    const myVote=me?votes.find(v=>v.member===me.id):null;
    const myChoice=normChoice(myVote?.choice);
    const sum=summarizeVotes(session.id,activeTopic.id);
    const elig=checkVotingEligibility(session.id,activeTopic.id,me);
    const yesPct=sum.cast?Math.round(sum.yes/sum.cast*100):0;
    const noPct=sum.cast?100-yesPct:0;
    const scope=vs.scope==='all'?'all':'topic';
    const choiceFilter=vs.choice||'ALL';
    const searchQ=(vs.filter||'').trim().toLowerCase();
    const baseList=scope==='all'?allSesVotes:votes;
    const yesListCnt=baseList.filter(v=>normChoice(v.choice)==='YES').length;
    const noListCnt=baseList.filter(v=>normChoice(v.choice)==='NO').length;
    const filteredList=baseList.filter(v=>{
      const ch=normChoice(v.choice);
      if(choiceFilter!=='ALL'&&ch!==choiceFilter)return false;
      if(!searchQ)return true;
      const info=voterInfo(v);
      return [info.name,info.position,info.office,topicLabelById(v.topic||'session')].some(x=>String(x||'').toLowerCase().includes(searchQ));
    });

    const myRep=me?activeReps().find(r=>r.id===me.id||(r.name||'').trim().toLowerCase()===(me.name||'').trim().toLowerCase()):null;
    const amPresentInSes=myRep?isVoterPresent(session.id,myRep):false;

    main.innerHTML=`<h1>Voting</h1>
      ${renderPreVerificationBoard()}
      ${renderSecondBoard()}
      <section class="pf-board" aria-label="Cast Your Vote">
        <div class="pf-head">
          <div>
            <h2>${e(session.title)} <span class="badge Ongoing">Ongoing</span>${session.type?` <span class="badge ${e(session.type)}">${e(session.type)}</span>`:''}</h2>
            <p class="pf-muted">Session #${e(session.number)} &middot; ${e(sessionDateText(session))} &middot; ${e(session.venue)}${session.officer?` &middot; Presiding Officer: ${e(session.officer)}`:''}${session.secretary?` &middot; Secretary: ${e(session.secretary)}`:''}</p>
          </div>
          <div class="pf-selectors">
            ${openSes.length>1?`<label>Active Session
              <select id="sv-ses">${openSes.map(x=>`<option value="${e(x.id)}" ${x.id===session.id?'selected':''}>#${e(x.number)} &mdash; ${e(x.title)}</option>`).join('')}</select>
            </label>`:''}
            <label>Voting Item / Motion
              <select id="sv-topic">${topics.map(t=>`<option value="${e(t.id)}" ${t.id===activeTopic.id?'selected':''}>${e(t.label)}</option>`).join('')}</select>
            </label>
          </div>
        </div>

        ${myRep&&!PSC.isAdmin()&&!amPresentInSes?`<div class="my-ballot pv-join-bar">
          <div class="vote-rep">
            <div class="my-ballot-lbl">Session Attendance</div>
            <strong>${e(myRep.name)}</strong>
            <div class="vote-meta">Enter this ongoing session to record your attendance as <strong>Present</strong> and unlock participation.</div>
          </div>
          <button type="button" class="pf-start-btn" id="sv-join-ongoing">Enter Session (Present)</button>
        </div>`:''}

        <div class="pf-summary-box">
          <div class="sv-topic-badges">
            <span class="badge ${elig.open?'Approved':'Rejected'}">${elig.open?'Voting Open':'Voting Closed'}</span>
            <span class="badge Regular">${e(sum.thresholdText)}</span>
            ${elig.item?.presentOnly!==false&&activeTopic.id.startsWith('item_')?'<span class="badge">Present/Late Members Only</span>':''}
          </div>
          <strong>${e(activeTopic.title)}:</strong> ${e(activeTopic.statement)}
          ${activeTopic.meta?`<div class="pf-muted">${e(activeTopic.meta)}</div>`:''}
        </div>

        <div class="vote-tally vote-tally-3">
          <div class="vt vt-yes"><span>YES</span><b>${sum.yes}</b></div>
          <div class="vt vt-no"><span>NO</span><b>${sum.no}</b></div>
          <div class="vt vt-pend"><span>Total Voted</span><b>${sum.cast}</b></div>
        </div>

        ${sum.cast?`<div class="pf-bar-wrap" aria-label="Vote proportion"><div class="pf-bar-yes" style="width:${yesPct}%">${yesPct>12?`YES ${yesPct}%`:''}</div><div class="pf-bar-no" style="width:${noPct}%">${noPct>12?`NO ${noPct}%`:''}</div></div>`:''}

        ${me&&!PSC.isAdmin()?(elig.ok?`<div class="my-ballot">
          <div class="vote-rep">
            <div class="my-ballot-lbl">Cast Your Vote &middot; ${e(sum.thresholdText)}</div>
            <strong>${e(me.name)}</strong>${me.code?` <span class="vote-code">${e(me.code)}</span>`:''}
            <div class="vote-meta">${e(me.meta)}${myVote?.at?` · You voted <strong>${e(myChoice)}</strong> (${e(myVote.at)})`:' · You have not voted yet'}</div>
          </div>
          <div class="vote-btns" id="sv-my-vote">
            ${VOTE_CHOICES.map(c=>`<button type="button" class="v-opt v-${c.toLowerCase()}${myChoice===c?' on':''}" data-choice="${c}">${c}</button>`).join('')}
          </div>
        </div>`:`<div class="pf-alert pf-alert-warn">${e(elig.reason)}</div>`):''}

        <div class="sv-cast-hdr">
          <div class="vote-list-hdr">Voters Who Cast a Vote (${baseList.length})</div>
          <div class="sv-filters">
            <div class="sv-pills" id="sv-scope">
              <button type="button" class="sv-pill${scope==='topic'?' on':''}" data-scope="topic">This Motion (${votes.length})</button>
              <button type="button" class="sv-pill${scope==='all'?' on':''}" data-scope="all">All Session Votes (${allSesVotes.length})</button>
            </div>
            <div class="sv-pills" id="sv-choice-f">
              <button type="button" class="sv-pill${choiceFilter==='ALL'?' on':''}" data-cf="ALL">All (${baseList.length})</button>
              <button type="button" class="sv-pill${choiceFilter==='YES'?' on':''}" data-cf="YES">YES (${yesListCnt})</button>
              <button type="button" class="sv-pill${choiceFilter==='NO'?' on':''}" data-cf="NO">NO (${noListCnt})</button>
            </div>
            <input id="sv-search" class="sv-search" placeholder="Search voter, position, office..." value="${e(vs.filter||'')}">
          </div>
        </div>
        <div class="scroll sv-table-wrap">
          <table class="sv-table">
            <thead>
              <tr>
                <th>#</th>
                <th>VOTER NAME</th>
                <th>POSITION</th>
                <th>OFFICE</th>
                ${scope==='all'?'<th>VOTING ITEM</th>':''}
                <th>VOTE</th>
                <th>DATE &amp; TIME VOTED</th>
              </tr>
            </thead>
            <tbody>
              ${filteredList.map((v,i)=>{
                const ch=normChoice(v.choice),info=voterInfo(v);
                return `<tr>
                  <td>${i+1}</td>
                  <td><strong>${e(info.name)}</strong>${v.member===me?.id?' <span class="vote-code">You</span>':''}</td>
                  <td>${e(info.position)}</td>
                  <td>${e(info.office)}</td>
                  ${scope==='all'?`<td>${e(topicLabelById(v.topic||'session'))}</td>`:''}
                  <td><span class="badge ${ch==='YES'?'Approved':'Rejected'}">${e(ch)}</span></td>
                  <td>${e(v.at||'-')}</td>
                </tr>`;
              }).join('')||`<tr><td colspan="${scope==='all'?7:6}" class="vote-empty">${baseList.length?'No matching voters found.':'No one has cast a vote yet.'}</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>`;

    bindPreVerification(renderVotingPage);
    bindSecondBoard(renderVotingPage);
    document.getElementById('sv-join-ongoing')?.addEventListener('click',()=>{
      const res=enterSessionLobby(session.id,false);
      if(res.ok)renderVotingPage();
    });
    document.getElementById('sv-ses')?.addEventListener('change',ev=>{vs.sessionId=ev.target.value;vs.topic='';vs._manualTopic=false;renderVotingPage()});
    document.getElementById('sv-topic')?.addEventListener('change',ev=>{vs.topic=ev.target.value;vs._manualTopic=true;renderVotingPage()});
    document.getElementById('sv-scope')?.addEventListener('click',ev=>{const b=ev.target.closest('[data-scope]');if(!b)return;vs.scope=b.dataset.scope;renderVotingPage()});
    document.getElementById('sv-choice-f')?.addEventListener('click',ev=>{const b=ev.target.closest('[data-cf]');if(!b)return;vs.choice=b.dataset.cf;renderVotingPage()});
    const srch=document.getElementById('sv-search');
    if(srch)srch.oninput=()=>{
      vs.filter=srch.value;
      const pos=srch.selectionStart;
      renderVotingPage();
      const ni=document.getElementById('sv-search');
      if(ni){ni.focus();ni.setSelectionRange(pos,pos)}
    };
    document.getElementById('sv-my-vote')?.addEventListener('click',ev=>{
      const btn=ev.target.closest('[data-choice]');
      if(!btn||!me)return;
      const choice=btn.dataset.choice;
      const next=myChoice===choice?null:choice;
      if(castVote(session.id,activeTopic.id,me.id,next)){
        PSC.toast(next?`You voted ${next}.`:'Your vote was cleared.');
        renderVotingPage();
      }
    });
  }

  function renderSecondBoard(){
    const e=PSC.esc,me=currentVoter(),isAdm=PSC.isAdmin();
    const ongoing=DB.get('sessions').filter(s=>isStarted(s));
    const sesMap=new Map(ongoing.map(s=>[s.id,s]));
    const awaiting=allItems().filter(x=>sesMap.has(x.sessionId)&&isSecondOpen(x));

    if(!ongoing.length){
      return `<section class="pf-board sm-board" aria-label="Motions Awaiting a Second">
        <div class="pf-head"><div><h2>Motions Awaiting a Second</h2><p class="pf-muted">When an Administrator proposes a motion in an Ongoing session, representatives can second it here before discussion begins.</p></div></div>
        <div class="pf-empty">No session is currently Ongoing. Motions awaiting a second will appear here automatically.</div>
      </section>`;
    }

    if(!awaiting.length){
      return `<section class="pf-board sm-board" aria-label="Motions Awaiting a Second">
        <div class="pf-head"><div><h2>Motions Awaiting a Second (0)</h2><p class="pf-muted">Active Ongoing Session: <strong>${ongoing.map(s=>`#${e(s.number)} ${e(s.title)}`).join(', ')}</strong></p></div></div>
        <div class="pf-empty">No motions are currently awaiting a second. Once a motion reaches Step 3 in the Parliamentary System, it will appear here immediately.</div>
      </section>`;
    }

    const cards=awaiting.map(item=>{
      const ses=sesMap.get(item.sessionId);
      const secs=getSeconders(item);
      const moverId=item.mover||item.proposer;
      const mySec=me?secs.find(x=>x.id===me.id):null;
      const elig=checkSecondEligibility(ses,item,me);
      return `<div class="sm-card" data-sm-item="${e(item.id)}">
        <div class="sm-card-top">
          <div>
            <strong>Motion ${e(item.motionNo||'-')} &mdash; ${e(item.title)}</strong>
            <div class="pf-muted">Session #${e(ses.number)}: ${e(ses.title)} &middot; Moved by <strong>${e(repName(moverId))}</strong></div>
          </div>
          <div class="sm-badges">
            <span class="badge ${secs.length?'Approved':'Special'}">${secs.length?`Seconded (${secs.length})`:'Needs a Second'}</span>
            <span class="badge Regular">${e(thresholdLabel(item.threshold))}</span>
          </div>
        </div>
        <div class="pf-summary-box">${e(item.motionText)}</div>
        ${!isAdm&&me?(elig.ok?`<div class="my-ballot sm-my">
          <div class="vote-rep">
            <div class="my-ballot-lbl">${mySec?'You Seconded This Motion':'Second This Motion'}</div>
            <strong>${e(me.name)}</strong>${me.code?` <span class="vote-code">${e(me.code)}</span>`:''}
            <div class="vote-meta">${mySec?`Recorded${mySec.at?` at ${e(mySec.at)}`:''}${mySec.note?` — “${e(mySec.note)}”`:''}`:'Click to support bringing this motion to the floor for discussion.'}</div>
            ${!mySec?`<input class="sm-note-inp" data-sm-note="${e(item.id)}" placeholder="Optional remark (e.g. I second the motion for discussion.)">`:''}
          </div>
          <div class="vote-btns">
            <button type="button" class="${mySec?'alt':'pf-start-btn'}" data-do-second="${e(item.id)}">${mySec?'Withdraw Second':'Second This Motion'}</button>
          </div>
        </div>`:`<div class="pf-alert pf-alert-warn">${e(elig.reason)}</div>`):''}
        <div class="vote-list-hdr">Seconders / Supporters (${secs.length})</div>
        <div class="vote-list">
          ${secs.map((sc,i)=>{
            const info=voterInfo({member:sc.id,voterName:sc.name});
            return `<div class="vote-row">
              <div class="vote-rep">
                <strong>${e(info.name)}</strong>${sc.id===me?.id?' <span class="vote-code">You</span>':''}${i===0?' <span class="badge Approved">Primary Seconder</span>':' <span class="vote-code">Supporter</span>'}
                <div class="vote-meta">${e([info.position,info.office].filter(x=>x&&x!=='-').join(' · ')||'Member')}${sc.at?` · ${e(sc.at)}`:''}${sc.note?` — “${e(sc.note)}”`:''}</div>
              </div>
              <span class="badge Approved">Seconded ✓</span>
            </div>`;
          }).join('')||'<p class="vote-empty">No one has seconded this motion yet.</p>'}
        </div>
      </div>`;
    }).join('');

    return `<section class="pf-board sm-board" aria-label="Motions Awaiting a Second">
      <div class="pf-head">
        <div>
          <h2>Motions Awaiting a Second (${awaiting.length})</h2>
          <p class="pf-muted">At least one representative (other than the Mover) must second a motion before Step 4 (Discussion) can begin</p>
        </div>
      </div>
      <div class="sm-list" id="sm-list">${cards}</div>
    </section>`;
  }

  function bindSecondBoard(onDone){
    document.getElementById('sm-list')?.addEventListener('click',ev=>{
      const btn=ev.target.closest('[data-do-second]');
      if(!btn)return;
      const id=btn.dataset.doSecond;
      const note=document.querySelector(`[data-sm-note="${id}"]`)?.value||'';
      if(toggleSecond(id,note))(onDone||PSC.render).call(PSC);
    });
  }

  if(typeof window!=='undefined'&&window.addEventListener){
    window.addEventListener('storage',ev=>{
      if(['psc_votes','psc_sessions','psc_proceedings','psc_attendance','psc_motions'].includes(ev.key)){
        const k=(location.hash.slice(1).split('?')[0])||'dashboard';
        if(k==='voting')renderVotingPage();
        else if(k==='sessions'){
          const dlgEl=document.getElementById('dlg');
          const ssBox=dlgEl?.open?dlgEl.querySelector('.ss-modal'):null;
          if(ssBox){
            const sid=ssBox.dataset.sesId||activeStartModalId;
            const freshSes=DB.get('sessions').find(x=>x.id===sid);
            if(!freshSes||sessionState(freshSes)==='Ongoing'){dlgEl.close();PSC.render()}
            else openStartSessionModal(freshSes);
          }else if(!dlgEl?.open)PSC.render();
        }
        else if((k==='motions'||k==='attendance')&&!document.getElementById('dlg')?.open)PSC.render();
      }
    });
  }

  return { renderBoard, bind, openVoteModal, renderDetails, renderVotingPage, renderSecondBoard, bindSecondBoard, renderPreVerificationBoard, bindPreVerification, enterSessionLobby, sessionState, setSessionState, openStartSessionModal, checkSessionDetails, checkQuorum, checkVotingEligibility, checkSecondEligibility, toggleSecond, getSeconders, summarizeVotes, isItemLocked, isItemVotingOpen, isSecondOpen, formatSessionDuration, formatMinutes };
})();

PSC.voting=()=>ParlFlow.renderVotingPage();

PSC.register('sessions',{title:'Parliamentary System',one:'Session',title1:'title',upperForm:true,twoColForm:true,cols:['number','title','type','date','startTime','venue','officer','secretary','sessionStatus'],
 fields:[
  F('number','Session Number',R),
  F('title','Session Title',R),
  F('type','Session Type',{req:1,options:['Regular','Special','Emergency'],def:'Regular'}),
  F('date','Date',{type:'date',req:1}),
  F('startTime','Starting Time',{type:'time',req:1}),
  F('venue','Venue',R),
  F('officer','Presiding Officer',{req:1,options:()=>DB.get('representatives').map(r=>r.name).filter(Boolean)}),
  F('secretary','Secretary',R),
  F('sessionStatus','Session Status',{req:1,options:['Scheduled','Ongoing','Ended'],def:'Scheduled'}),
  long('agenda','Agenda Items'),
  long('motions','Motions Presented'),
  long('proposals','Proposals'),
  long('votes','Voting Results'),
  long('decisions','Decisions and Approved Matters'),
  F('minutes','Meeting Minutes',{type:'textarea',format:r=>ParlFlow.formatMinutes(r)}),
  long('remarks','Remarks')
 ],
 check:(r,o)=>o.some(x=>x.number===r.number)&&'Session number already exists.',
 top:()=>ParlFlow.renderBoard(),
 after:()=>ParlFlow.bind(),
 rowActions:r=>{
  const st=ParlFlow.sessionState(r);
  if(PSC.isAdmin())return st==='Ongoing'?'<button class="del" data-a="end">End Session</button>':'<button class="pf-start-btn" data-a="start">Start Session</button>';
  return '<button class="vote-btn" data-a="vote">VOTE</button>';
 },
 onAction:(action,r)=>{
  if(action==='start'){ParlFlow.openStartSessionModal(r);return true}
  if(action==='end'){if(confirm('End this ongoing session?'))ParlFlow.setSessionState(r.id,'Ended');return true}
  if(action==='vote'){ParlFlow.openVoteModal(r,()=>PSC.render());return true}
  return false;
 },
 extra:r=>{const dur=ParlFlow.formatSessionDuration(r);return `${r.actualStart?`<h3>Session Timing &amp; Quorum</h3><p><strong>Actual Start:</strong> ${PSC.esc(r.actualStart)}${r.actualEnd?` &middot; <strong>Ended:</strong> ${PSC.esc(r.actualEnd)}`:''}${dur?` &middot; <strong>Duration:</strong> ${PSC.esc(dur)}`:''}${r.quorumTotal!=null?`<br><strong>Quorum at Start:</strong> ${r.quorumPresent}/${r.quorumTotal} present (Required: ${r.quorumRequired})${r.quorumRule?` — <em>Override: ${PSC.esc(r.quorumRule)}</em>`:''}`:''}</p>`:''}${ParlFlow.renderDetails(r)}<h3>Recorded motions</h3>${DB.get('motions').filter(m=>m.session===r.id).map(m=>`<div>${PSC.esc(m.number)}: ${PSC.esc(m.description)} (${PSC.esc(m.status)}${m.result?` &mdash; ${PSC.esc(m.result)}`:''})</div>`).join('')||'None.'}`}});
