PSC.register('resolutions',{title:'Resolutions Passed',one:'resolution',title1:'title',noAdd:true,cols:['number','title','date','author','status'],
 fields:[F('number','Resolution Number',R),F('title','Resolution Title',R),F('date','Date Passed',{type:'date',req:1}),F('description','Description',{type:'textarea'}),F('author','Proponent / Author',R),F('session','Session or Meeting Reference',{ref:'sessions'}),F('status','Status',{req:1,options:['Passed','Pending Implementation','Implemented']}),F('remarks','Remarks',{type:'textarea'}),F('file','Attached Document',{type:'file'})],
 check:(r,o)=>o.some(x=>x.number===r.number)&&'Resolution number already exists.',
 viewHtml:r=>{
  const e=PSC.esc,m=PSC.mods.resolutions;
  const fByKey=k=>m.fields.find(f=>f.k===k);
  const renderVal=k=>{
   const f=fByKey(k),v=r[k];
   if(!f)return '-';
   if(k==='status')return v?`<span class="badge ${e(v)}">${e(v)}</span>`:'-';
   if(f.type==='file'&&v?.data?.startsWith('data:'))return v.data.startsWith('data:image/')?`<img class="ph" src="${e(v.data)}" alt="">`:`<a download="${e(v.name)}" href="${e(v.data)}">${e(v.name)}</a>`;
   return e(PSC.text(f,r))||'-';
  };
  const cell=(k,full=false)=>{
   const f=fByKey(k);
   return `<div class="res-det-item${full?' res-det-full':''}"><div class="rep-det-lbl">${e(f.label)}</div><div class="rep-det-val${k==='description'?' res-det-desc':''}">${renderVal(k)}</div></div>`;
  };
  return `<div class="res-det-modal">
   <h3 class="res-det-title">RESOLUTION DETAILS</h3>
   <div class="res-det-grid">
    ${cell('number')}
    ${cell('date')}
    ${cell('title')}
    ${cell('status')}
    ${cell('author')}
    ${cell('session')}
    ${cell('description',true)}
    ${cell('remarks')}
    ${cell('file')}
   </div>
  </div>`;
 }});
