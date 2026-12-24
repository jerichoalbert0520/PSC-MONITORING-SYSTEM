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
  const sessionState=s=>s?.sessionStatus||'Scheduled';
  const isStarted=s=>sessionState(s)==='Started';
  const canParticipate=()=>PSC.user?.role!=='Viewer';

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

  function setSessionState(sessionId,nextState){
    if(!PSC.isAdmin())return PSC.toast('Only Administrators can start or end a session.',1);
    const all=DB.get('sessions');
    const idx=all.findIndex(s=>s.id===sessionId);
    if(idx<0)return;
    all[idx]={...all[idx],sessionStatus:nextState};
    if(!DB.set('sessions',all))return;
    PSC.log(`${nextState==='Started'?'Started':'Ended'} session ${all[idx].title}`);
    PSC.toast(`Session "${all[idx].title}" is now ${nextState}.`);
    PSC.render();
  }

  function getVotes(sessionId,topic='session'){
    return DB.get('votes').filter(v=>v.session===sessionId&&(v.topic||'session')===topic&&normChoice(v.choice));
  }

  function summarizeVotes(sessionId,topic='session'){
    const vs=getVotes(sessionId,topic);
    const yes=vs.filter(v=>normChoice(v.choice)==='YES').length;
    const no=vs.filter(v=>normChoice(v.choice)==='NO').length;
    const cast=yes+no;
    const repNames=new Set(activeReps().map(r=>(r.name||'').trim().toLowerCase()));
    const extraUsers=DB.get('users').filter(u=>u.role!=='Administrator'&&!repNames.has((u.name||'').trim().toLowerCase())).length;
    const total=Math.max(cast,activeReps().length+extraUsers);
    const outcome=cast===0?'No Votes Yet':yes>no?'Approved':no>yes?'Rejected':'Tie';
    return {yes,no,cast,total,outcome,text:`YES: ${yes}, NO: ${no} (${cast} voted — ${outcome})`};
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
    const motions=items.filter(x=>x.motionText).map(x=>`${x.motionNo}: ${x.motionText} [Moved: ${repName(x.mover)}${x.seconder?`, Seconded: ${repName(x.seconder)}`:''}]`).join('\n');
    const discussion=items.flatMap(x=>(x.comments||[]).map(c=>`[${x.title}] ${repName(c.member)} (${c.stance||'Comment'}): ${c.text}`)).join('\n');
    const votes=items.filter(x=>x.maxStep>=5).map(x=>`${x.title}: ${summarizeVotes(sessionId,'item_'+x.id).text}`).join('\n');
    const decisions=items.filter(x=>x.decision).map(x=>`${x.title}: ${x.decision}${x.resolutionNo?` (${x.resolutionNo})`:''}`).join('\n');
    sessions[idx]={
      ...sessions[idx],
      proposals:proposals||sessions[idx].proposals||'',
      motions:motions||sessions[idx].motions||'',
      discussion:discussion||sessions[idx].discussion||'',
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

      const castRows=vs.map(v=>{
        const ch=normChoice(v.choice);
        return `<div class="vote-row">
          <div class="vote-rep"><strong>${e(voterName(v))}</strong>${v.member===me?.id?' <span class="vote-code">You</span>':''}<div class="vote-meta">${v.at?`Voted ${e(v.at)}`:''}</div></div>
          <span class="badge ${ch==='YES'?'Approved':'Rejected'}">${e(ch)}</span>
        </div>`;
      }).join('');

      PSC.modal(`<div class="vote-modal">
        <h3>VOTE &mdash; ${e(session.title)}</h3>
        <p class="vote-sub">Session #${e(session.number)} &middot; ${e((session.date||'').replace('T',' '))} &middot; ${e(session.venue)}</p>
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
        ${me?`<div class="my-ballot">
          <div class="vote-rep">
            <div class="my-ballot-lbl">Your Ballot</div>
            <strong>${e(me.name)}</strong>${me.code?` <span class="vote-code">${e(me.code)}</span>`:''}
            <div class="vote-meta">${e(me.meta)}${myVote?.at?` · Voted ${e(myChoice)} (${e(myVote.at)})`:' · Not voted yet'}</div>
          </div>
          <div class="vote-btns" id="modal-my-vote">
            ${VOTE_CHOICES.map(c=>`<button type="button" class="v-opt v-${c.toLowerCase()}${myChoice===c?' on':''}" data-choice="${c}">${c}</button>`).join('')}
          </div>
        </div>`:''}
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
        <label>Formal Motion Statement *
          <textarea name="motionText" rows="3" required ${canEdit?'':'disabled'}>${e(defaultMotion)}</textarea>
        </label>
        ${canEdit?`<div class="pf-actions"><button type="button" class="alt" data-goto="1">&larr; Back</button><button>Formally Propose Motion &rarr;</button></div>`:''}
      </form>`;
    }

    // STEP 3: SECOND
    if(step===3){
      const moverId=item.mover||item.proposer;
      const eligibleSeconders=reps.filter(r=>r.id!==moverId);
      return `<form id="pf-s3" class="pf-form">
        <div class="pf-step-hdr"><span class="pf-badge">Step 3 &middot; Second</span><p>Another representative supports discussing the proposal so the motion can move to the floor.</p></div>
        <div class="pf-summary-box">
          <strong>Motion ${e(item.motionNo)}:</strong> ${e(item.motionText)}
          <div class="pf-muted">Moved by <strong>${e(repName(moverId))}</strong></div>
        </div>
        ${item.secondFailed?`<div class="pf-alert pf-alert-bad">This motion was not seconded and did not advance to discussion. You may still select a seconder below to reopen it.</div>`:''}
        ${eligibleSeconders.length?`
          <div class="pf-grid2">
            <label>Seconded By (Must be another representative) *
              <select name="seconder" required ${canEdit?'':'disabled'}>
                <option value="">Select supporting representative</option>
                ${eligibleSeconders.map(r=>`<option value="${e(r.id)}" ${item.seconder===r.id?'selected':''}>${e(r.name)}${r.office?` (${e(r.office)})`:''}</option>`).join('')}
              </select>
            </label>
            <label>Seconder Remarks (optional)
              <input name="secondNote" ${canEdit?'':'disabled'} value="${e(item.secondNote||'')}" placeholder="e.g. I second the motion for discussion.">
            </label>
          </div>
          ${canEdit?`<div class="pf-actions">
            <button type="button" class="alt" data-goto="2">&larr; Back</button>
            <button>Second the Motion & Open Discussion &rarr;</button>
            <button type="button" class="del" id="pf-no-second">No Second (Drop Motion)</button>
          </div>`:''}
        `:`<div class="pf-alert pf-alert-warn">At least <strong>two</strong> active representatives are required so another representative can second the motion. Add another representative under <a href="#representatives">Representatives</a>.</div>`}
      </form>`;
    }

    // STEP 4: DISCUSSION
    if(step===4){
      const comments=item.comments||[];
      return `<div class="pf-form">
        <div class="pf-step-hdr"><span class="pf-badge">Step 4 &middot; Discussion</span><p>Members share their opinions, questions, and arguments on the seconded motion.</p></div>
        <div class="pf-summary-box">
          <strong>Motion ${e(item.motionNo)}:</strong> ${e(item.motionText)}
          <div class="pf-muted">Moved by <strong>${e(repName(item.mover))}</strong> &middot; Seconded by <strong>${e(repName(item.seconder))}</strong></div>
        </div>
        ${isStarted(session)?`<form id="pf-s4-add" class="pf-disc-add">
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
      const canSelfVote=!PSC.isAdmin()&&isStarted(session)&&Boolean(me);
      const q=(st().voteFilter||'').trim().toLowerCase();
      const shownVotes=vs.filter(v=>!q||voterName(v).toLowerCase().includes(q));
      const yesPct=sum.cast?Math.round(sum.yes/sum.cast*100):0;
      const noPct=sum.cast?100-yesPct:0;

      return `<div class="pf-form">
        <div class="pf-step-hdr"><span class="pf-badge">Step 5 &middot; Voting</span><p>${PSC.isAdmin()?'Live <strong>YES</strong> / <strong>NO</strong> votes cast by members. Finalize voting once members have cast their ballots.':'Cast your own <strong>YES</strong> or <strong>NO</strong> vote on the motion.'}</p></div>
        <div class="pf-summary-box">
          <strong>Motion ${e(item.motionNo)}:</strong> ${e(item.motionText)}
          <div class="pf-muted">Moved by <strong>${e(repName(item.mover))}</strong> &middot; Seconded by <strong>${e(repName(item.seconder))}</strong></div>
        </div>
        <div class="vote-tally vote-tally-3">
          <div class="vt vt-yes"><span>YES</span><b>${sum.yes}</b></div>
          <div class="vt vt-no"><span>NO</span><b>${sum.no}</b></div>
          <div class="vt vt-pend"><span>Total Voted</span><b>${sum.cast}</b></div>
        </div>
        ${sum.cast?`<div class="pf-bar-wrap" aria-label="Vote proportion"><div class="pf-bar-yes" style="width:${yesPct}%">${yesPct>12?`YES ${yesPct}%`:''}</div><div class="pf-bar-no" style="width:${noPct}%">${noPct>12?`NO ${noPct}%`:''}</div></div>`:''}
        ${canSelfVote?`<div class="my-ballot">
          <div class="vote-rep">
            <div class="my-ballot-lbl">Your Ballot</div>
            <strong>${e(me.name)}</strong>${me.code?` <span class="vote-code">${e(me.code)}</span>`:''}
            <div class="vote-meta">${e(me.meta)}${myVote?.at?` · Voted ${e(myChoice)} (${e(myVote.at)})`:' · Not voted yet'}</div>
          </div>
          <div class="vote-btns" id="pf-my-vote">
            ${VOTE_CHOICES.map(c=>`<button type="button" class="v-opt v-${c.toLowerCase()}${myChoice===c?' on':''}" data-choice="${c}">${c}</button>`).join('')}
          </div>
        </div>`:''}
        <div class="vote-tools">
          <input id="pf-vote-search" placeholder="Search voter by name..." value="${e(st().voteFilter||'')}">
          ${PSC.isAdmin()&&vs.length?'<button type="button" class="alt" id="pf-vote-reset">Reset Votes</button>':''}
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
          }).join('')||'<p class="vote-empty">No votes cast yet. Members can cast their votes from the Voting page.</p>'}
        </div>
        ${canEdit?`<div class="pf-actions">
          <button type="button" class="alt" data-goto="4">&larr; Back to Discussion</button>
          <button type="button" id="pf-to-decision" ${sum.cast?'':'disabled'}>Finalize Voting & Determine Decision &rarr;</button>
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
      const isTie=sum.outcome==='Tie';

      return `<div class="pf-form">
        <div class="pf-step-hdr"><span class="pf-badge">Step 6 &middot; Decision</span><p>The majority vote determines whether the motion is approved or rejected.</p></div>
        <div class="pf-decision-banner ${isApproved?'dec-ok':isRejected?'dec-no':'dec-tie'}">
          <div class="pf-dec-tag">${isApproved?'APPROVED BY MAJORITY':isRejected?'REJECTED BY MAJORITY':isTie?'TIE VOTE — NO MAJORITY':'NO VOTES RECORDED'}</div>
          <h3>${e(item.title)}</h3>
          <p><strong>YES: ${sum.yes}</strong> &nbsp;|&nbsp; <strong>NO: ${sum.no}</strong> &nbsp;(${sum.cast} total vote${sum.cast===1?'':'s'} cast)</p>
        </div>
        <div class="pf-grid2">
          <div class="pf-voter-box ok"><h4>Voted YES (${yesVoters.length})</h4>${yesVoters.length?`<ul>${yesVoters.map(n=>`<li>${e(n)}</li>`).join('')}</ul>`:'<p class="pf-muted">None</p>'}</div>
          <div class="pf-voter-box no"><h4>Voted NO (${noVoters.length})</h4>${noVoters.length?`<ul>${noVoters.map(n=>`<li>${e(n)}</li>`).join('')}</ul>`:'<p class="pf-muted">None</p>'}</div>
        </div>
        <label>Decision Notes / Remarks (optional)
          <textarea id="pf-dec-note" rows="2" ${canEdit?'':'disabled'} placeholder="Record official ruling or presiding officer remarks...">${e(item.decisionNote||'')}</textarea>
        </label>
        ${canEdit?`<div class="pf-actions">
          <button type="button" class="alt" data-goto="5">&larr; Back to Voting</button>
          ${isApproved?'<button type="button" id="pf-to-res">Confirm Approval & Record Official Resolution &rarr;</button>':''}
          ${isRejected||isTie?'<button type="button" class="alt" id="pf-save-rejected">Record Decision as Not Passed</button>':''}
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
      const defaultDesc=`WHEREAS, ${repName(item.proposer)} proposed "${item.title}";\nWHEREAS, Motion ${item.motionNo} was formally moved by ${repName(item.mover)} and seconded by ${repName(item.seconder)};\nWHEREAS, after deliberation, the motion was approved by majority vote (${sum.text});\nNOW THEREFORE, BE IT RESOLVED that: ${item.motionText}`;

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
    const started=state==='Started';
    const canEdit=started&&canParticipate();
    const items=allItems().filter(x=>x.sessionId===session.id);
    if(s.itemId&&s.itemId!=='__new__'&&!items.some(x=>x.id===s.itemId))s.itemId='';
    if(!s.itemId&&items.length)s.itemId=items[items.length-1].id;
    const item=s.itemId==='__new__'?null:items.find(x=>x.id===s.itemId)||null;
    const maxStep=item?Math.max(1,item.maxStep||1):1;
    const activeStep=s.viewStep&&s.viewStep<=maxStep?s.viewStep:maxStep;
    s.viewStep=activeStep;
    const reps=activeReps();
    const stateBadgeClass=state==='Started'?'Approved':state==='Ended'?'Rejected':'';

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
              ${items.length&&canEdit?`<option value="__new__" ${!item?'selected':''}>+ Start New Proposal...</option>`:''}
            </select>
          </label>
          ${canEdit?'<button type="button" id="pf-new-btn">+ New Proposal</button>':''}
        </div>
      </div>

      ${!started?`<div class="pf-alert ${state==='Ended'?'pf-alert-bad':'pf-alert-warn'}">${state==='Ended'
        ?`This session has <strong>Ended</strong>.${isAdmin?' Click <strong>Start Session</strong> in the Actions column below to reopen it.':' Proceedings are read-only until an Administrator reopens it.'}`
        :`This session is currently <strong>Scheduled</strong> and has not been started yet.${isAdmin?' Click <strong>Start Session</strong> in the Actions column below to open proposals, discussion, and voting.':' Only an <strong>Administrator</strong> can start a session.'}`}</div>`:''}

      <ol class="pf-stepper" id="pf-stepper">
        ${PARL_STEPS.map(stInfo=>{
          const unlocked=stInfo.n<=maxStep;
          const done=item&&(stInfo.n<maxStep||(stInfo.n===7&&item.resolutionId));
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
      const proposer=f1.proposer.value,title=f1.title.value.trim(),proposalDetails=f1.proposalDetails.value.trim();
      if(!proposer||!title)return PSC.toast('Representative and Proposal Title are required.',1);
      const next=item?{...item,proposer,title,proposalDetails,maxStep:Math.max(item.maxStep||1,2)}:{
        id:DB.id(),sessionId:session.id,proposer,title,proposalDetails,comments:[],maxStep:2,createdAt:new Date().toLocaleString()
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
      const motionNo=f2.motionNo.value.trim(),mover=f2.mover.value,motionText=f2.motionText.value.trim();
      if(!motionNo||!mover||!motionText)return PSC.toast('Motion Number, Mover, and Statement are required.',1);
      const dup=DB.get('motions').some(m=>m.number===motionNo&&m.id!==item.motionId);
      if(dup)return PSC.toast('Motion number already exists.',1);
      const next={...item,motionNo,mover,motionText,seconder:item.seconder===mover?'':item.seconder,maxStep:Math.max(item.maxStep||2,3)};
      saveItem(next);
      s.viewStep=3;
      PSC.log(`Formally proposed motion ${motionNo} by ${repName(mover)}`);
      PSC.toast('Motion recorded. Proceed to Step 3: Second.');
      PSC.render();
    };

    // Step 3 submit / no second
    const f3=document.getElementById('pf-s3');
    if(f3&&item)f3.onsubmit=ev=>{
      ev.preventDefault();
      const seconder=f3.seconder.value,secondNote=f3.secondNote.value.trim();
      if(!seconder)return PSC.toast('Select another representative to second the motion.',1);
      if(seconder===(item.mover||item.proposer))return PSC.toast('A representative cannot second their own motion.',1);
      const next={...item,seconder,secondNote,secondFailed:false,maxStep:Math.max(item.maxStep||3,4)};
      saveItem(next);
      s.viewStep=4;
      PSC.log(`Motion ${item.motionNo} seconded by ${repName(seconder)}`);
      PSC.toast('Motion seconded! Discussion is now open.');
      PSC.render();
    };
    document.getElementById('pf-no-second')?.addEventListener('click',()=>{
      if(!item||!confirm('Mark this motion as not seconded (dropped)?'))return;
      const next={...item,seconder:'',secondFailed:true,decision:'Rejected',decisionNote:'Motion failed for lack of a second.'};
      saveItem(next);
      PSC.log(`Motion ${item.motionNo} dropped (no second)`);
      PSC.toast('Motion marked as not seconded.',1);
      PSC.render();
    });

    // Step 4 discussion
    const f4=document.getElementById('pf-s4-add');
    if(f4&&item)f4.onsubmit=ev=>{
      ev.preventDefault();
      if(!started)return PSC.toast('Discussion is closed until an Administrator starts this session.',1);
      const member=f4.member.value,stance=f4.stance.value,text=f4.text.value.trim();
      if(!member||!text)return PSC.toast('Select a speaker and enter their opinion.',1);
      const comments=[...(item.comments||[]),{id:DB.id(),member,stance,text,at:new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}];
      saveItem({...item,comments});
      PSC.log(`Recorded discussion comment by ${repName(member)}`);
      PSC.toast('Opinion added to discussion.');
      PSC.render();
    };
    document.querySelectorAll('[data-del-c]').forEach(btn=>btn.onclick=()=>{
      if(!item)return;
      saveItem({...item,comments:(item.comments||[]).filter(c=>c.id!==btn.dataset.delC)});
      PSC.toast('Comment removed.');
      PSC.render();
    });
    document.getElementById('pf-to-vote')?.addEventListener('click',()=>{
      if(!item)return;
      saveItem({...item,maxStep:Math.max(item.maxStep||4,5)});
      s.viewStep=5;
      PSC.toast('Discussion closed. Voting is now open!');
      PSC.render();
    });

    // Step 5 voting
    const vsrch=document.getElementById('pf-vote-search');
    if(vsrch)vsrch.oninput=()=>{
      s.voteFilter=vsrch.value;
      const pos=vsrch.selectionStart;
      PSC.render();
      const ni=document.getElementById('pf-vote-search');
      if(ni){ni.focus();ni.setSelectionRange(pos,pos)}
    };
    document.getElementById('pf-vote-reset')?.addEventListener('click',()=>{
      if(!item||!confirm('Reset all YES/NO votes for this motion?'))return;
      const topic='item_'+item.id;
      DB.set('votes',DB.get('votes').filter(v=>!(v.session===session.id&&(v.topic||'session')===topic)));
      syncMotionRecord(item);syncSessionFields(session.id);
      PSC.toast('Votes reset.');PSC.render();
    });
    document.getElementById('pf-my-vote')?.addEventListener('click',ev=>{
      const btn=ev.target.closest('[data-choice]');
      const me=currentVoter();
      if(!btn||!item||!me)return;
      if(!started)return PSC.toast('Voting is closed until an Administrator starts this session.',1);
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
      if(!item)return;
      const sum=summarizeVotes(session.id,'item_'+item.id);
      if(!sum.cast)return PSC.toast('At least one representative must vote first.',1);
      saveItem({...item,decision:sum.outcome,maxStep:Math.max(item.maxStep||5,6)});
      s.viewStep=6;
      PSC.log(`Voting closed on ${item.motionNo}: ${sum.text}`);
      PSC.toast(`Decision determined: ${sum.outcome}.`);
      PSC.render();
    });

    // Step 6 decision
    document.getElementById('pf-to-res')?.addEventListener('click',()=>{
      if(!item)return;
      const decisionNote=document.getElementById('pf-dec-note')?.value.trim()||'';
      saveItem({...item,decision:'Approved',decisionNote,maxStep:7});
      s.viewStep=7;
      PSC.toast('Approved by majority. Proceed to Step 7: Resolution.');
      PSC.render();
    });
    document.getElementById('pf-save-rejected')?.addEventListener('click',()=>{
      if(!item)return;
      const sum=summarizeVotes(session.id,'item_'+item.id);
      const decisionNote=document.getElementById('pf-dec-note')?.value.trim()||'';
      saveItem({...item,decision:sum.outcome,decisionNote,maxStep:7});
      s.viewStep=7;
      PSC.log(`Decision recorded for ${item.motionNo}: ${sum.outcome}`);
      PSC.toast(`Decision recorded as ${sum.outcome}.`);
      PSC.render();
    });

    // Step 7 resolution
    const f7=document.getElementById('pf-s7');
    if(f7&&item)f7.onsubmit=ev=>{
      ev.preventDefault();
      const number=f7.number.value.trim(),title=f7.title.value.trim(),date=f7.date.value,author=f7.author.value.trim(),status=f7.status.value,description=f7.description.value.trim(),remarks=f7.remarks.value.trim();
      if(!number||!title||!date||!author)return PSC.toast('Please fill all required resolution fields.',1);
      const resList=DB.get('resolutions');
      if(resList.some(r=>r.number===number))return PSC.toast('Resolution number already exists.',1);
      const resRec={id:DB.id(),number,title,date,description,author,session:session.id,status,remarks};
      resList.push(resRec);
      if(!DB.set('resolutions',resList))return;
      saveItem({...item,decision:'Approved',resolutionId:resRec.id,resolutionNo:number,maxStep:7});
      PSC.log(`Recorded official resolution ${number}: ${title}`);
      PSC.toast(`Resolution ${number} officially recorded!`);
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
        return `<div class="vote-det-row"><span><strong>${e(x.title)}</strong><br><small>Proposed by ${e(repName(x.proposer))}${x.seconder?` · Seconded by ${e(repName(x.seconder))}`:''} · Step ${x.maxStep||1}/7${sum.cast?` · ${e(sum.text)}`:''}</small></span><span class="badge ${x.decision==='Approved'?'Approved':x.decision==='Rejected'?'Rejected':''}">${e(x.resolutionNo||x.decision||`Step ${x.maxStep||1}`)}</span></div>`;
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
        return `<div class="sv-closed-card"><div><strong>#${e(ses.number)} &mdash; ${e(ses.title)}</strong> <span class="badge Ended">Ended</span><div class="pf-muted">${e((ses.date||'').replace('T',' '))} &middot; ${e(ses.venue)}</div></div>${items.length?items.map(x=>{const sm=summarizeVotes(ses.id,'item_'+x.id);return `<div class="sv-closed-item"><span>${e(x.title)}</span><span class="badge ${x.decision==='Approved'?'Approved':x.decision==='Rejected'?'Rejected':''}">${e(sm.text)}</span></div>`}).join(''):`<div class="sv-closed-item"><span>General Session</span><span class="badge">${e(summarizeVotes(ses.id,'session').text)}</span></div>`}</div>`;
      }).join('')}</div>`:'';
      main.innerHTML=`<h1>Voting</h1><section class="pf-board"><div class="pf-empty"><h3>No Active Voting Session</h3><p>Voting is currently closed. Once an <strong>Administrator</strong> starts a session in the Parliamentary System, it will appear here so you can cast your <strong>YES</strong> or <strong>NO</strong> vote.</p></div>${closedHtml}</section>`;
      return;
    }

    if(!vs.sessionId||!openSes.some(x=>x.id===vs.sessionId))vs.sessionId=openSes[0].id;
    const session=openSes.find(x=>x.id===vs.sessionId);
    const items=allItems().filter(x=>x.sessionId===session.id);
    const extraMotions=DB.get('motions').filter(m=>m.session===session.id&&!items.some(x=>x.motionId===m.id));
    const topics=[
      ...items.map(x=>({
        id:'item_'+x.id,
        label:`${x.motionNo?x.motionNo+': ':''}${x.title}`,
        title:x.title,
        statement:x.motionText||x.proposalDetails||x.title,
        meta:[x.mover?`Moved by ${repName(x.mover)}`:'',x.seconder?`Seconded by ${repName(x.seconder)}`:''].filter(Boolean).join(' · ')
      })),
      ...extraMotions.map(m=>({
        id:m.id,
        label:`Motion ${m.number}: ${m.description.slice(0,60)}`,
        title:`Motion ${m.number}`,
        statement:m.description,
        meta:[m.mover?`Moved by ${repName(m.mover)}`:'',m.seconder?`Seconded by ${repName(m.seconder)}`:''].filter(Boolean).join(' · ')
      })),
      {id:'session',label:`General Session Vote (${session.title})`,title:session.title,statement:`General assembly vote for Session #${session.number}: ${session.title}`,meta:session.officer?`Presiding Officer: ${session.officer}`:''}
    ];
    if(!vs.topic||!topics.some(t=>t.id===vs.topic))vs.topic=topics[0].id;
    const activeTopic=topics.find(t=>t.id===vs.topic);

    const votes=getVotes(session.id,activeTopic.id);
    const myVote=me?votes.find(v=>v.member===me.id):null;
    const myChoice=normChoice(myVote?.choice);
    const sum=summarizeVotes(session.id,activeTopic.id);
    const yesPct=sum.cast?Math.round(sum.yes/sum.cast*100):0;
    const noPct=sum.cast?100-yesPct:0;

    main.innerHTML=`<h1>Voting</h1>
      <section class="pf-board" aria-label="Cast Your Vote">
        <div class="pf-head">
          <div>
            <h2>${e(session.title)} <span class="badge Started">Started</span></h2>
            <p class="pf-muted">Session #${e(session.number)} &middot; ${e((session.date||'').replace('T',' '))} &middot; ${e(session.venue)}${session.officer?` &middot; Chair: ${e(session.officer)}`:''}</p>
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

        <div class="pf-summary-box">
          <strong>${e(activeTopic.title)}:</strong> ${e(activeTopic.statement)}
          ${activeTopic.meta?`<div class="pf-muted">${e(activeTopic.meta)}</div>`:''}
        </div>

        <div class="vote-tally vote-tally-3">
          <div class="vt vt-yes"><span>YES</span><b>${sum.yes}</b></div>
          <div class="vt vt-no"><span>NO</span><b>${sum.no}</b></div>
          <div class="vt vt-pend"><span>Total Voted</span><b>${sum.cast}</b></div>
        </div>

        ${sum.cast?`<div class="pf-bar-wrap" aria-label="Vote proportion"><div class="pf-bar-yes" style="width:${yesPct}%">${yesPct>12?`YES ${yesPct}%`:''}</div><div class="pf-bar-no" style="width:${noPct}%">${noPct>12?`NO ${noPct}%`:''}</div></div>`:''}

        ${me?`<div class="my-ballot">
          <div class="vote-rep">
            <div class="my-ballot-lbl">Cast Your Vote</div>
            <strong>${e(me.name)}</strong>${me.code?` <span class="vote-code">${e(me.code)}</span>`:''}
            <div class="vote-meta">${e(me.meta)}${myVote?.at?` · You voted <strong>${e(myChoice)}</strong> (${e(myVote.at)})`:' · You have not voted yet'}</div>
          </div>
          <div class="vote-btns" id="sv-my-vote">
            ${VOTE_CHOICES.map(c=>`<button type="button" class="v-opt v-${c.toLowerCase()}${myChoice===c?' on':''}" data-choice="${c}">${c}</button>`).join('')}
          </div>
        </div>`:''}

        <div class="vote-list-hdr">Votes Cast (${votes.length})</div>
        <div class="vote-list sv-list">
          ${votes.map(v=>{
            const ch=normChoice(v.choice);
            return `<div class="vote-row">
              <div class="vote-rep">
                <strong>${e(voterName(v))}</strong>${v.member===me?.id?' <span class="vote-code">You</span>':''}
                <div class="vote-meta">${v.at?`Voted ${e(v.at)}`:''}</div>
              </div>
              <span class="badge ${ch==='YES'?'Approved':'Rejected'}">${e(ch)}</span>
            </div>`;
          }).join('')||'<p class="vote-empty">No votes cast yet.</p>'}
        </div>
      </section>`;

    document.getElementById('sv-ses')?.addEventListener('change',ev=>{vs.sessionId=ev.target.value;vs.topic='';renderVotingPage()});
    document.getElementById('sv-topic')?.addEventListener('change',ev=>{vs.topic=ev.target.value;renderVotingPage()});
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

  return { renderBoard, bind, openVoteModal, renderDetails, renderVotingPage, sessionState, setSessionState };
})();

PSC.voting=()=>ParlFlow.renderVotingPage();

PSC.register('sessions',{title:'Parliamentary System',one:'session',title1:'title',cols:['number','title','date','venue','officer','sessionStatus'],
 fields:[F('number','Session Number',R),F('title','Meeting Title',R),F('date','Date and Time',{type:'datetime-local',req:1}),F('venue','Venue',R),F('officer','Presiding Officer'),F('sessionStatus','Session Status',{options:['Scheduled','Started','Ended'],def:'Scheduled'}),long('agenda','Agenda Items'),long('motions','Motions Presented'),long('proposals','Proposals'),long('discussion','Discussions and Deliberations'),long('actions','Proposed Actions'),long('votes','Voting Results'),long('decisions','Decisions and Approved Matters'),long('minutes','Meeting Minutes'),long('remarks','Remarks')],
 top:()=>ParlFlow.renderBoard(),
 after:()=>ParlFlow.bind(),
 rowActions:r=>{
  const st=ParlFlow.sessionState(r);
  if(PSC.isAdmin())return st==='Started'?'<button class="del" data-a="end">End Session</button>':'<button class="pf-start-btn" data-a="start">Start Session</button>';
  return '<button class="vote-btn" data-a="vote">VOTE</button>';
 },
 onAction:(action,r)=>{
  if(action==='start'){ParlFlow.setSessionState(r.id,'Started');return true}
  if(action==='end'){if(confirm('End this session?'))ParlFlow.setSessionState(r.id,'Ended');return true}
  if(action==='vote'){ParlFlow.openVoteModal(r,()=>PSC.render());return true}
  return false;
 },
 extra:r=>`${ParlFlow.renderDetails(r)}<h3>Recorded motions</h3>${DB.get('motions').filter(m=>m.session===r.id).map(m=>`<div>${PSC.esc(m.number)}: ${PSC.esc(m.description)} (${PSC.esc(m.status)}${m.result?` &mdash; ${PSC.esc(m.result)}`:''})</div>`).join('')||'None.'}`});
