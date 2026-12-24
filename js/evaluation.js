const CRIT=['Meeting Organization','Agenda Relevance','Time Management','Participation of Members','Effectiveness of Discussions','Achievement of Objectives','Overall Meeting Satisfaction'];
const averages=a=>CRIT.map((c,i)=>a.length?+(a.reduce((s,r)=>s+ +r['c'+i],0)/a.length).toFixed(2):0);
PSC.register('evaluations',{title:'Meeting Evaluation',one:'evaluation',title1:'evaluator',cols:['date','session','evaluator','c6'],
 fields:[F('date','Date',{type:'date',req:1}),F('session','Meeting',{ref:'sessions',req:1}),F('evaluator','Evaluator',R),...CRIT.map((c,i)=>F('c'+i,c+' (1 Poor to 5 Excellent)',{req:1,options:['1','2','3','4','5']})),F('comments','Comments and Recommendations',{type:'textarea'})],
 top:()=>`<div class="panel"><h3>Average ratings</h3><canvas id="ev" height="110"></canvas></div><br>`,
 after(){if(window.Chart)PSC.chart('ev','bar',CRIT,averages(DB.get('evaluations')),{indexAxis:'y',scales:{x:{min:0,max:5}}})}});
