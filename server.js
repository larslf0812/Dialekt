const express=require('express'),multer=require('multer'),PDF=require('pdfkit'),fs=require('fs'),path=require('path'),crypto=require('crypto'),os=require('os'),{execFileSync}=require('child_process');
const D=process.env.DATA_DIR||path.join(__dirname,'data'),DB=path.join(D,'db.json'),DAYS=30;
for(const d of['audio','deleted','backups','logs'])fs.mkdirSync(path.join(D,d),{recursive:true});
const now=()=>new Date().toISOString(),id=()=>crypto.randomBytes(6).toString('hex'),P=(...a)=>path.join(D,...a);
let db=fs.existsSync(DB)?JSON.parse(fs.readFileSync(DB)):{users:[],words:[],settings:{publicLogin:false}};
const save=()=>fs.writeFileSync(DB,JSON.stringify(db,null,1));
const hash=(p,s=crypto.randomBytes(8).toString('hex'))=>s+':'+crypto.scryptSync(p,s,32).toString('hex');
if(!db.users.length){db.users.push({username:'admin',hash:hash(process.env.ADMIN_PASS||'admin'),role:'admin',email:process.env.ADMIN_EMAIL||'admin@example.com',active:true,created_at:now()});save();console.log('Skapade användare admin. Byt lösenord och e-postadress!')}
const S={},LV={reader:1,editor:2,expert:3,admin:4};
const user=r=>{const n=S[(/sid=(\w+)/.exec(r.headers.cookie||'')||[])[1]],u=n&&db.users.find(x=>x.username==n&&x.active);return u&&{username:u.username,role:u.role,email:u.email}};
const need=role=>(q,s,n)=>{const u=user(q);if(role=='public'?db.settings.publicLogin&&!u:!u||LV[u.role]<LV[role])return s.status(u?403:401).send('Behörighet saknas');q.u=u;n()};
const live=()=>db.words.filter(w=>!w.del),find=i=>live().find(w=>w.id==i),pub=w=>({...w,pending:undefined,audio:w.audio.filter(a=>!a.del)});
const trash=f=>{try{fs.renameSync(P('audio',f),P('deleted',f));fs.utimesSync(P('deleted',f),new Date,new Date)}catch{}};
const ST=w=>w.status||'godkand',isX=u=>LV[u.role]>=LV.expert,EM=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const pubP=w=>({...pub(w),status:undefined,decision:undefined,submitted_by:undefined,submitted_at:undefined});
const content=w=>JSON.parse(JSON.stringify({term:w.term,meanings:w.meanings,samples:(w.samples||[]).map(s=>({text:s.text,translation:s.translation})),links:w.links}));
const audit=(u,w,action,detail)=>{(db.audit=db.audit||[]).push({id:id(),at:now(),user:u.username,role:u.role,word:w.id,term:w.term,action,detail:detail||null})};
const touch=(w,u)=>{w.status='vantar';w.submitted_by=u.username;w.submitted_at=now();delete w.decision};
let mailer=null;try{if(process.env.SMTP_HOST)mailer=require('nodemailer').createTransport({host:process.env.SMTP_HOST,port:+process.env.SMTP_PORT||587,secure:process.env.SMTP_SECURE=='true',auth:process.env.SMTP_USER?{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}:undefined})}catch(e){console.error('nodemailer saknas: kör npm install')}
const mail=async(to,subject,text)=>{if(!db.settings.mailEnabled){fs.appendFileSync(P('logs','mail-outbox.log'),`--- ${now()} (PAUSAD, ej skickat)\nTill: ${to}\nÄmne: ${subject}\n${text}\n`);return 'pausad: e-postavisering är inte aktiverad (sparat i logs/mail-outbox.log)'}
 if(!mailer){fs.appendFileSync(P('logs','mail-outbox.log'),`--- ${now()}\nTill: ${to}\nÄmne: ${subject}\n${text}\n`);return 'ej skickat: SMTP är inte konfigurerat (sparat i logs/mail-outbox.log)'}
 try{await mailer.sendMail({from:process.env.SMTP_FROM||process.env.SMTP_USER,to,subject,text});return 'skickat'}catch(e){return 'misslyckades: '+e.message}};
const notify=async(w,res,by,comment)=>{for(const n of new Set([w.created_by,w.submitted_by].filter(Boolean))){const u=db.users.find(x=>x.username==n);
  if(n==by.username){audit(by,w,'avisering',{till:n,resultat:'hoppades över: mottagaren är samma person som fattade beslutet'});continue}
  if(!u||!u.email){audit(by,w,'avisering',{till:n,resultat:'ingen e-postadress registrerad'});continue}
  const ok=res=='godkand',subj=`Din post "${w.term}" är ${ok?'godkänd':'inte godkänd'}`,
  text=`Hej ${u.username},\n\nPosten "${w.term}" har ${ok?'godkänts':'inte godkänts'} av ${by.username} (${now().slice(0,10)}).\n${comment?'\nKommentar: '+comment+'\n':''}${process.env.BASE_URL?'\n'+process.env.BASE_URL+'/edit.html\n':''}\nOrdbok på Härjedalska`;
  audit(by,w,'avisering',{till:u.email,ämne:subj,resultat:await mail(u.email,subj,text)})}save()};
let RULES=[];try{RULES=JSON.parse(fs.readFileSync(path.join(__dirname,'public','spelling-rules.json'),'utf8'))}catch(e){console.error('Kunde inte läsa spelling-rules.json',e.message)}
const nm=f=>Buffer.from(f.originalname,'latin1').toString('utf8');
const up=multer({storage:multer.diskStorage({destination:P('audio'),filename:(q,f,cb)=>cb(null,id()+path.extname(f.originalname).toLowerCase())})});
const fill=(b,w,u)=>{w.term=String(b.term||'').trim();
 w.meanings=(b.meanings||[]).map(m=>({pos:m.pos||'',meaning:m.meaning||'',places:[].concat(m.places||[])}));
 w.links=(b.links||[]).filter(l=>/^https?:\/\//.test(l));
 const old=new Map((w.samples||[]).map(s=>[s.id,s]));
 w.samples=(b.samples||[]).filter(s=>s.text).map(s=>Object.assign(old.get(s.id)||{id:id(),by:u,at:now()},{text:s.text,translation:s.translation||''}));
 (w.audio||[]).forEach(a=>{if(a.sample&&!w.samples.some(s=>s.id==a.sample))delete a.sample})};
const csv=t=>{t=t.replace(/^\uFEFF/,'');const d=(l=>l.includes(';')?';':l.includes('\t')?'\t':',')(t.split('\n')[0]),rows=[];let r=[],f='',q=false;
 for(let i=0;i<t.length;i++){const c=t[i];if(q){if(c=='"'){if(t[i+1]=='"'){f+='"';i++}else q=false}else f+=c}
 else if(c=='"')q=true;else if(c==d){r.push(f);f=''}else if(c=='\n'||c=='\r'){if(c=='\r'&&t[i+1]=='\n')i++;r.push(f);f='';rows.push(r);r=[]}else f+=c}
 if(f||r.length){r.push(f);rows.push(r)}return rows.filter(r=>r.some(x=>x.trim()))};
const mklog=(typ,user,rows)=>{const f=now().replace(/[:.]/g,'-')+'_'+typ+'.csv',q=x=>'"'+String(x).replace(/"/g,'""')+'"';
 fs.writeFileSync(P('logs',f),'\uFEFF'+['tid;anvandare;typ;rad_eller_fil;uppslagsord;utfall;orsak',...rows.map(r=>[now(),user,typ,...r].map(q).join(';'))].join('\n'));
 const c={};rows.forEach(r=>c[r[2]]=(c[r[2]]||0)+1);return{file:f,lyckade:c.lyckad||0,tveksamma:c.tveksam||0,felande:c.felande||0}};
const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[-\s]/g,'');
const ls=d=>fs.readdirSync(P(d)).sort().reverse();
const tar=f=>execFileSync('tar',['czf',f,'--exclude=./backups','-C',D,'.']);
const backup=()=>{const f=P('backups','backup_'+now().replace(/[:.]/g,'-')+'.tar.gz');tar(f);ls('backups').slice(14).forEach(x=>fs.unlinkSync(P('backups',x)));return f};
const purge=()=>{const lim=Date.now()-DAYS*864e5;db.words=db.words.filter(w=>!w.del||Date.parse(w.del)>lim);save();
 for(const f of fs.readdirSync(P('deleted')))if(fs.statSync(P('deleted',f)).mtimeMs<lim)fs.unlinkSync(P('deleted',f))};

const app=express();app.set('trust proxy',1);app.use(express.json({limit:'20mb'}));
app.use(express.static(path.join(__dirname,'public')));
app.get('/api/version',(q,s)=>s.json({version:require('./package.json').version}));
app.get('/api/me',(q,s)=>s.json(user(q)||{}));
app.post('/api/login',(q,s)=>{const u=db.users.find(x=>x.username==q.body.username&&x.active);
 if(!u||!(()=>{try{return crypto.timingSafeEqual(Buffer.from(hash(q.body.password||'',u.hash.split(':')[0])),Buffer.from(u.hash))}catch{return false}})())return s.status(401).send('Fel');
 const t=crypto.randomBytes(24).toString('hex');S[t]=u.username;s.setHeader('Set-Cookie',`sid=${t}; HttpOnly; Path=/; SameSite=Lax${q.secure?'; Secure':''}`);s.json({ok:1})});
app.post('/api/logout',(q,s)=>{delete S[(/sid=(\w+)/.exec(q.headers.cookie||'')||[])[1]];s.end()});

app.get('/api/words',need('public'),(q,s)=>{const t=(q.query.q||'').toLowerCase(),k=q.query.sort=='meaning'?w=>w.meanings[0]?.meaning||'':w=>w.term,
 full=q.query.edit=='1'&&q.u&&LV[q.u.role]>=LV.editor,f=q.query.status||'',ok=w=>full?(!f||(f=='ejgodkand'?ST(w)!='godkand':ST(w)==f)):ST(w)=='godkand';
 s.json(live().filter(ok).filter(w=>!t||[w.term,...w.meanings.flatMap(m=>[m.meaning,...m.places])].join('\n').toLowerCase().includes(t)).sort((a,b)=>k(a).localeCompare(k(b),'sv')).map(full?pub:pubP))});
app.get('/audio/:f',need('public'),(q,s)=>s.sendFile(P('audio',path.basename(q.params.f))));
app.get('/api/report.pdf',need('public'),(q,s)=>{const d=new PDF({margin:50});s.type('pdf');d.pipe(s);d.font('Helvetica-Bold').fontSize(20).text('Ordbok på Härjedalska').moveDown();
 live().filter(w=>ST(w)=='godkand').sort((a,b)=>a.term.localeCompare(b.term,'sv')).forEach(w=>{d.font('Helvetica-Bold').fontSize(12).text(w.term,{continued:true}).font('Helvetica').text('  '+w.meanings.map(m=>[m.pos,m.meaning,m.places.length?'('+m.places.join(', ')+')':''].filter(Boolean).join(' ')).join('; '));
 w.samples.forEach(x=>d.fontSize(10).text(`"${x.text}" (${x.translation})`,{indent:15}));d.moveDown(.5)});d.end()});

app.post('/api/words',need('editor'),(q,s)=>{const w={id:id(),created_by:q.u.username,created_at:now(),audio:[],samples:[],status:'vantar'};fill(q.body,w,q.u.username);
 if(!w.term)return s.status(400).send('Uppslagsord saknas');touch(w,q.u);db.words.push(w);audit(q.u,w,'skapad',{after:content(w)});save();s.json(pub(w))});
app.put('/api/words/:id',need('editor'),(q,s)=>{const w=find(q.params.id);if(!w)return s.status(404).end();const before=content(w);fill(q.body,w,q.u.username);
 if(!w.term)return s.status(400).send('Uppslagsord saknas');w.updated_by=q.u.username;w.updated_at=now();touch(w,q.u);audit(q.u,w,'ändrad',{before,after:content(w)});save();s.json(pub(w))});
app.delete('/api/words/:id',need('editor'),(q,s)=>{const w=find(q.params.id);if(!w)return s.status(404).end();
 w.del=now();w.deleted_by=q.u.username;w.audio.forEach(a=>{if(!a.del){a.del=now();trash(a.file)}});audit(q.u,w,'raderad',{before:content(w)});save();s.end()});
app.post('/api/words/:id/audio',need('editor'),up.single('file'),(q,s)=>{const w=find(q.params.id);if(!w||!q.file)return s.status(400).end();
 w.audio.push({id:id(),file:q.file.filename,name:nm(q.file),by:q.u.username,at:now(),sample:w.samples.some(x=>x.id==q.body.sample)?q.body.sample:undefined});touch(w,q.u);audit(q.u,w,'ljud tillagt',{fil:nm(q.file),språkprov:q.body.sample||null});save();s.json(pub(w))});
app.delete('/api/words/:id/audio/:a',need('editor'),(q,s)=>{const w=find(q.params.id),a=w&&w.audio.find(x=>x.id==q.params.a&&!x.del);if(!a)return s.status(404).end();a.del=now();trash(a.file);touch(w,q.u);audit(q.u,w,'ljud raderat',{fil:a.name});save();s.end()});

const decide=res=>(q,s)=>{const w=find(q.params.id);if(!w)return s.status(404).end();const c=String(q.body.comment||'').trim();
 w.status=res;w.decision={by:q.u.username,at:now(),comment:c};audit(q.u,w,res=='godkand'?'godkänd':'ej godkänd',{kommentar:c});save();s.json(pub(w));notify(w,res,q.u,c).catch(console.error)};
app.post('/api/words/:id/approve',need('expert'),decide('godkand'));app.post('/api/words/:id/reject',need('expert'),decide('nekad'));
app.get('/api/audit',need('expert'),(q,s)=>s.json((db.audit||[]).slice().reverse().filter(a=>!q.query.word||a.word==q.query.word).slice(0,Math.min(+q.query.limit||200,5000))));
app.get('/api/audit.csv',need('expert'),(q,s)=>{const c=x=>'"'+String(x??'').replace(/"/g,'""')+'"';s.type('text/csv').attachment('granskningslogg.csv');
 s.send('\uFEFF'+['tid;anvandare;roll;uppslagsord;handelse;detalj',...(db.audit||[]).map(a=>[a.at,a.user,a.role,a.term,a.action,JSON.stringify(a.detail||'')].map(c).join(';'))].join('\n'))});
app.post('/api/import/csv',need('editor'),(q,s)=>{const rows=csv(q.body.text||'');if(!rows.length)return s.status(400).send('Tom fil');
 const hn=x=>{x=x.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');return({ord:'uppslagsord',svenska:'betydelse',betydelse_svenska:'betydelse',sprakprov:'sprakprov_1',oversattning:'oversattning_1',lankar:'lank',ljud:'ljudfil',socken:'socken_by',by:'socken_by'})[x]||x},h=rows.shift().map(hn),log=[],u=q.u.username;
 rows.forEach((r,i)=>{const o={};h.forEach((k,j)=>o[k]=(r[j]||'').trim());const L=(res,why)=>log.push([i+2,o.uppslagsord||'',res,why]),why=[];
  if(r.length>h.length)return L('felande','Fler kolumner än rubriker');
  if(!o.uppslagsord||!o.betydelse)return L('felande','Uppslagsord eller betydelse saknas');
  if((o.lank||'').split('|').some(x=>x&&!/^https?:\/\//.test(x)))return L('felande','Ogiltig webbadress');
  RULES.filter(r=>new RegExp(r.pattern,r.flags).test(o.uppslagsord)).forEach(r=>why.push('Uppslagsordet '+r.message));
  const sv=({godkand:'godkand',ejgodkand:'vantar',vantar:'vantar',vantarpagranskning:'vantar',ejgranskad:'vantar',ickegodkand:'nekad',nekad:'nekad'})[(o.status||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z]/g,'')];
  if(!sv)return L('felande','Status saknas eller är ogiltig (godkänd, ej godkänd eller icke godkänd)');
  const eff=isX(q.u)?sv:'vantar';if(eff!=sv)why.push('Status "'+o.status+'" kräver Expert, satt till väntar på granskning');
  const setSt=(w,st)=>{w.status=st;if(st=='vantar'){w.submitted_by=q.u.username;w.submitted_at=now();delete w.decision}else w.decision={by:q.u.username,at:now(),comment:'Status angiven vid import'}};
  let w=live().find(x=>x.term.toLowerCase()==o.uppslagsord.toLowerCase());
  const by=o.skapad_av||u,at=o.skapad_datum||now();
  const addS=()=>{let k=0;for(let n=1;n<=5;n++){const t=o['sprakprov_'+n];if(!t||(w.samples||[]).some(x=>x.text==t))continue;if(!o['oversattning_'+n])why.push('Språkprov '+n+' saknar översättning');w.samples.push({id:id(),text:t,translation:o['oversattning_'+n]||'',by,at});k++}return k};
  if(w&&w.meanings.some(m=>m.meaning.toLowerCase()==o.betydelse.toLowerCase())){const k=addS();
   if(k){setSt(w,eff);audit(q.u,w,'import (CSV)',{status:eff,språkprov:k})}return k?L(why.length?'tveksam':'lyckad','Befintlig betydelse, '+k+' språkprov tillagda'+(why.length?'; '+why.join('; '):'')):L('tveksam','Möjlig dubblett, hoppades över')}
  if(!w){w={id:id(),term:o.uppslagsord,created_by:by,created_at:at,meanings:[],samples:[],audio:[],links:[],pending:[],status:isX(q.u)?'godkand':'vantar'};db.words.push(w)}
  w.meanings.push({pos:o.ordklass_bojning||'',meaning:o.betydelse,places:(o.socken_by||'').split('|').map(x=>x.trim()).filter(Boolean)});
  addS();setSt(w,eff);audit(q.u,w,'import (CSV)',{betydelse:o.betydelse,status:eff});
  (o.lank||'').split('|').filter(Boolean).forEach(l=>w.links.push(l));(w.pending=w.pending||[]).push(...(o.ljudfil||'').split('|').filter(Boolean));
  L(why.length?'tveksam':'lyckad',why.join('; '))});
 save();s.json(mklog('csv',u,log))});
app.post('/api/import/audio',need('editor'),up.array('files',1000),(q,s)=>{const log=[];
 (q.files||[]).forEach(f=>{const n=nm(f),base=n.replace(/\.[^.]+$/,'').replace(/_\d+$/,''),L=(r,y)=>log.push([n,base,r,y]),ok=live();
  if(!/\.(mp3|wav|m4a|ogg|webm)$/i.test(n)){fs.unlinkSync(f.path);return L('felande','Filformatet stöds inte')}
  let c=ok.filter(w=>(w.pending||[]).includes(n)),res='lyckad',why='';
  if(!c.length)c=ok.filter(w=>w.term.toLowerCase()==base.toLowerCase());
  if(!c.length){c=ok.filter(w=>norm(w.term)==norm(base));res='tveksam';why='Matchning först efter normalisering'}
  if(!c.length){fs.unlinkSync(f.path);return L('felande','Inget matchande uppslagsord')}
  if(c.length>1){res='tveksam';why='Flera ord matchar, kopplad till första'}
  c[0].audio.push({id:id(),file:f.filename,name:n,by:q.u.username,at:now()});touch(c[0],q.u);audit(q.u,c[0],'ljud tillagt (import)',{fil:n});L(res,why)});
 save();s.json(mklog('ljud',q.u.username,log))});
const upt=multer({dest:os.tmpdir()});
app.post('/api/import/backup',need('admin'),upt.single('file'),(q,s)=>{if(!q.file)return s.status(400).send('Ingen fil');
 const x=fs.mkdtempSync(path.join(os.tmpdir(),'imp'));
 try{execFileSync('tar',['xzf',q.file.path,'-C',x]);
  if(!fs.existsSync(path.join(x,'db.json')))return s.status(400).send('Filen är ingen export eller backup (db.json saknas)');
  const inc=(JSON.parse(fs.readFileSync(path.join(x,'db.json'))).words||[]).filter(w=>!w.del),log=[];let nya=0,over=0,saknas=0;
  inc.forEach(w=>{w.audio=(w.audio||[]).filter(a=>!a.del);const miss=[];
   w.audio=w.audio.filter(a=>{const f=path.join(x,'audio',path.basename(a.file));if(!fs.existsSync(f)){miss.push(a.file);return false}fs.copyFileSync(f,P('audio',path.basename(a.file)));return true});
   saknas+=miss.length;
   const ex=live().find(e=>e.id==w.id)||live().find(e=>e.term.toLowerCase()==w.term.toLowerCase());
   if(ex){const keep=new Set(w.audio.map(a=>a.file));ex.audio.forEach(a=>{if(!a.del&&!keep.has(a.file))trash(a.file)});db.words[db.words.indexOf(ex)]={...w,id:ex.id};over++}
   else{db.words.push(w);nya++}
   log.push([w.id,w.term,miss.length?'tveksam':'lyckad',(ex?'Överskriven':'Ny')+(miss.length?'; ljudfiler saknas i filen: '+miss.join(', '):'')])});
  save();s.json({...mklog('aterstallning',q.u.username,log),nya,over,saknas})}
 catch(e){console.error(e);s.status(400).send('Kunde inte läsa filen: '+e.message)}
 finally{fs.rmSync(x,{recursive:true,force:true});fs.unlink(q.file.path,()=>{})}});
app.get('/api/logs',need('editor'),(q,s)=>s.json(ls('logs')));
app.get('/api/logs/:f',need('editor'),(q,s)=>s.download(P('logs',path.basename(q.params.f))));

app.get('/api/users',need('admin'),(q,s)=>s.json(db.users.map(({hash,...u})=>u)));
app.post('/api/users',need('admin'),(q,s)=>{const{username:n,password:p,role,email}=q.body;if(!n||!LV[role])return s.status(400).send('Ogiltiga uppgifter');if(!EM.test(String(email||'').trim()))return s.status(400).send('En giltig e-postadress krävs');
 let u=db.users.find(x=>x.username==n);if(!u){if(!p)return s.status(400).send('Lösenord krävs för ny användare');u={username:n,created_at:now()};db.users.push(u)}
 if(p)u.hash=hash(p);u.email=email.trim();u.role=role;u.active=true;save();s.end()});
app.delete('/api/users/:n',need('admin'),(q,s)=>{if(q.params.n==q.u.username)return s.status(400).send('Du kan inte ta bort dig själv');db.users=db.users.filter(x=>x.username!=q.params.n);save();s.end()});
app.get('/api/settings',need('admin'),(q,s)=>s.json(db.settings));
app.put('/api/settings',need('admin'),(q,s)=>{for(const k of['publicLogin','mailEnabled'])if(k in q.body)db.settings[k]=!!q.body[k];save();s.end()});
app.get('/api/backups',need('admin'),(q,s)=>s.json(ls('backups')));
app.get('/api/backups/:f',need('admin'),(q,s)=>s.download(P('backups',path.basename(q.params.f))));
app.get('/api/backup',need('admin'),(q,s)=>s.download(backup()));
app.get('/api/export',need('admin'),(q,s)=>{const f=path.join(os.tmpdir(),'export_'+Date.now()+'.tar.gz');tar(f);s.download(f,'harjedalsk-ordbok-export.tar.gz',()=>fs.unlink(f,()=>{}))});

const tick=()=>{try{const l=ls('backups')[0];if(!l||Date.now()-fs.statSync(P('backups',l)).mtimeMs>828e5)backup();purge()}catch(e){console.error(e)}};
tick();setInterval(tick,36e5);
app.listen(process.env.PORT||3000,()=>console.log('Ordbok på port '+(process.env.PORT||3000)));
