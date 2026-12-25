PSC.register('contacts',{title:'Contact Details',one:'contact',title1:'name',source:'representatives',readOnly:true,upper:true,hideActions:()=>PSC.user?.role==='Staff',cols:['name','position','office','phone'],
 fields:[
  F('code','REPRESENTATIVE ID'),
  F('name','FULL NAME',R),
  F('position','POSITION',{options:POSITIONS}),
  F('office','OFFICE',{options:OFFICES}),
  F('district','COMMITTEE',{options:COMMITTEES}),
  F('phone','CONTACT NUMBER',{type:'tel',req:1}),
  F('email','EMAIL ADDRESS',{type:'email',req:1}),
  F('status','STATUS',{options:['Active','Inactive']})
 ],
 viewHtml:r=>{
  const e=PSC.esc,m=PSC.mods.contacts;
  const items=m.fields.map(f=>{
   const val=f.k==='status'?`<span class="badge ${e(r[f.k])}">${e(r[f.k])}</span>`:(e(PSC.text(f,r))||'-');
   return `<div class="rep-det-item"><div class="rep-det-lbl">${e(f.label)}</div><div class="rep-det-val">${val}</div></div>`;
  }).join('');
  return `<h3>Contact Details</h3><div class="rep-det-grid">${items}</div>`;
 }});
