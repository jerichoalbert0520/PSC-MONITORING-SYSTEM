// Data layer. Replace these methods with API/Supabase calls for production.
const OFFICES=[
 'Provincial Statistical Office (PSO)',
 'Civil Registry System (CRS)',
 'Philippine Identification System (PhilSys)',
 'Statistical Operations and Coordination',
 'Statistical Information Services'
];
const COMMITTEES=[
 'Provincial Statistics Committee (PSC)',
 'Regional Statistics Committee (RSC)'
];
const POSITIONS=[
 'Chief Statistical Specialist',
 'Supervising Statistical Specialist',
 'Statistical Specialist II',
 'Statistical Specialist I',
 'Senior Statistical Analyst',
 'Statistical Analyst',
 'Statistical Assistant',
 'Information Officer I',
 'Registration Officer IV',
 'Registration Officer III',
 'Registration Officer II',
 'Registration Officer I',
 'Administrative Officer',
 'Accountant',
 'Administrative Assistant',
 'Clerk',
 'Driver',
 'Utility Worker'
];
const DB={
 get:k=>JSON.parse(localStorage.getItem('psc_'+k)||'[]'),
 set(k,v){try{localStorage.setItem('psc_'+k,JSON.stringify(v));return true}catch(e){alert('Storage is full. Remove large attachments or photos.');return false}},
 id:()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6),
 async hash(s){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')},
 async seed(){if(this.get('users').length)return;const u=[];for(const [n,r] of [['admin','Administrator'],['staff','Staff'],['viewer','Viewer']])u.push({id:n,username:n,name:r,role:r,password:await this.hash(n+'123')});this.set('users',u)}
};
