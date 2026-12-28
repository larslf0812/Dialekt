const express=require('express'),multer=require('multer'),fs=require('fs'),path=require('path'),crypto=require('crypto'),os=require('os'),{spawn}=require('child_process'),{DatabaseSync}=require('node:sqlite');
let PDF=null;try{PDF=require('pdfkit')}catch{console.error('pdfkit saknas: kör npm install')}
const D=process.env.DATA_DIR||path.join(__dirname,'data'),DAYS=30,KEEP=+process.env.BACKUP_KEEP_DAYS||14,VER=require('./package.json').version;
for(const d of['audio','deleted','backups','backups/audio','logs','reports','exports','tmp'])fs.mkdirSync(path.join(D,d),{recursive:true});
const now=()=>new Date().toISOString(),id=()=>crypto.randomBytes(6).toString('hex'),P=(...a)=>path.join(D,...a);
const tick1=()=>new Promise(r=>setImmediate(r));

/* ---------- Databas (SQLite) ---------- */
const db=new DatabaseSync(P('ordbok.db'));
db.exec(`PRAGMA journal_mode=WAL;PRAGMA synchronous=NORMAL;
CREATE TABLE IF NOT EXISTS users(username TEXT PRIMARY KEY,hash TEXT,role TEXT,email TEXT,active INTEGER DEFAULT 1,created_at TEXT);
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT);
CREATE TABLE IF NOT EXISTS words(id TEXT PRIMARY KEY,term TEXT,term_lc TEXT,term_norm TEXT,sk TEXT,msk TEXT,status TEXT,search TEXT,created_by TEXT,created_at TEXT,deleted_at TEXT,body TEXT);
CREATE INDEX IF NOT EXISTS w_term ON words(term_lc);CREATE INDEX IF NOT EXISTS w_norm ON words(term_norm);
CREATE INDEX IF NOT EXISTS w_list ON words(deleted_at,status,sk);CREATE INDEX IF NOT EXISTS w_listm ON words(deleted_at,status,msk);
CREATE TABLE IF NOT EXISTS pending(name TEXT,word_id TEXT);CREATE INDEX IF NOT EXISTS p_name ON pending(name);
CREATE TABLE IF NOT EXISTS audit(n INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT,at TEXT,user TEXT,role TEXT,word TEXT,term TEXT,action TEXT,detail TEXT);
CREATE INDEX IF NOT EXISTS a_word ON audit(word);`);
const C=new Map(),st=s=>{let x=C.get(s);if(!x){x=db.prepare(s);C.set(s,x)}return x};
const tx=f=>{db.exec('BEGIN');try{const r=f();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};
const SET={publicLogin:false,mailEnabled:false};
for(const r of st('SELECT k,v FROM settings').all())SET[r.k]=r.v=='1';
const setS=(k,v)=>{SET[k]=!!v;st('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k,v?'1':'0')};

const hash=(p,s=crypto.randomBytes(8).toString('hex'))=>s+':'+crypto.scryptSync(p,s,32).toString('hex');
const ST=w=>w.status||'godkand',norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[-\s]/g,'');
const sk=s=>String(s||'').toLowerCase().replace(/å/g,'{1').replace(/ä/g,'{2').replace(/ö/g,'{3').replace(/ł/g,'l').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9{ ]/g,'').trim();
let lastChange=Date.now();
const UPS='INSERT INTO words(id,term,term_lc,term_norm,sk,msk,status,search,created_by,created_at,deleted_at,body) VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET term=excluded.term,term_lc=excluded.term_lc,term_norm=excluded.term_norm,sk=excluded.sk,msk=excluded.msk,status=excluded.status,search=excluded.search,deleted_at=excluded.deleted_at,body=excluded.body';
const saveWord=w=>{w.status=ST(w);w.meanings=w.meanings||[];w.samples=w.samples||[];w.audio=w.audio||[];w.links=w.links||[];
 st(UPS).run(w.id,w.term,w.term.toLowerCase(),norm(w.term),sk(w.term),sk((w.meanings[0]||{}).meaning),w.status,[w.term,...w.meanings.flatMap(m=>[m.meaning,...(m.places||[])])].join('\n').toLowerCase(),w.created_by||'',w.created_at||'',w.del||null,JSON.stringify(w));lastChange=Date.now()};
const getWord=i=>{const r=st('SELECT body FROM words WHERE id=? AND deleted_at IS NULL').get(i);return r&&JSON.parse(r.body)};
const findTerm=lc=>{const r=st('SELECT body FROM words WHERE term_lc=? AND deleted_at IS NULL ORDER BY created_at LIMIT 1').get(lc);return r&&JSON.parse(r.body)};
const addPending=(w,names)=>names.forEach(n=>st('INSERT INTO pending(name,word_id) VALUES(?,?)').run(n,w.id));
const audit=(u,w,action,detail)=>st('INSERT INTO audit(id,at,user,role,word,term,action,detail) VALUES(?,?,?,?,?,?,?,?)').run(id(),now(),u.username,u.role,w.id,w.term,action,JSON.stringify(detail||null));
const getUser=n=>st('SELECT * FROM users WHERE username=?').get(n);
const pub=w=>({...w,audio:(w.audio||[]).filter(a=>!a.del)});
const pubP=w=>({...pub(w),status:undefined,decision:undefined,submitted_by:undefined,submitted_at:undefined});
const content=w=>JSON.parse(JSON.stringify({term:w.term,meanings:w.meanings,samples:(w.samples||[]).map(s=>({text:s.text,translation:s.translation})),links:w.links}));
const touch=(w,u)=>{w.status='vantar';w.submitted_by=u.username;w.submitted_at=now();delete w.decision};

/* ---------- Migrering från version 1.x (db.json) ---------- */
(function migrate(){const f=P('db.json');if(!fs.existsSync(f)||st('SELECT COUNT(*) n FROM words').get().n||st('SELECT COUNT(*) n FROM users').get().n)return;
 console.log('Migrerar db.json till SQLite ...');const j=JSON.parse(fs.readFileSync(f,'utf8'));
 tx(()=>{for(const u of j.users||[])st('INSERT OR REPLACE INTO users(username,hash,role,email,active,created_at) VALUES(?,?,?,?,?,?)').run(u.username,u.hash||'',u.role,u.email||null,u.active===false?0:1,u.created_at||now());
  for(const k of['publicLogin','mailEnabled'])if(j.settings&&k in j.settings)setS(k,j.settings[k]);
  for(const w of j.words||[]){const pend=w.pending||[];delete w.pending;saveWord(w);addPending(w,pend)}
  for(const a of j.audit||[])st('INSERT INTO audit(id,at,user,role,word,term,action,detail) VALUES(?,?,?,?,?,?,?,?)').run(a.id||id(),a.at,a.user,a.role,a.word,a.term,a.action,JSON.stringify(a.detail||null))});
 fs.renameSync(f,f+'.v1-migrerad');console.log('Migrering klar:',(j.words||[]).length,'poster,',(j.users||[]).length,'användare,',(j.audit||[]).length,'loggposter. Gamla filen är sparad som db.json.v1-migrerad')})();
if(!st('SELECT COUNT(*) n FROM users').get().n){st('INSERT INTO users(username,hash,role,email,active,created_at) VALUES(?,?,?,?,1,?)').run('admin',hash(process.env.ADMIN_PASS||'admin'),'admin',process.env.ADMIN_EMAIL||'admin@example.com',now());console.log('Skapade användare admin. Byt lösenord och e-postadress!')}

/* ---------- Behörighet ---------- */
const S={},LV={reader:1,editor:2,expert:3,admin:4},isX=u=>LV[u.role]>=LV.expert,EM=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const user=r=>{const n=S[(/sid=(\w+)/.exec(r.headers.cookie||'')||[])[1]];if(!n)return;const u=st('SELECT username,role,email FROM users WHERE username=? AND active=1').get(n);return u&&{username:u.username,role:u.role,email:u.email}};
const need=role=>(q,s,n)=>{const u=user(q);if(role=='public'?SET.publicLogin&&!u:!u||LV[u.role]<LV[role])return s.status(u?403:401).send('Behörighet saknas');q.u=u;n()};
const trash=f=>{try{fs.renameSync(P('audio',f),P('deleted',f));fs.utimesSync(P('deleted',f),new Date,new Date)}catch{}};

/* ---------- E-post ---------- */
let mailer=null;try{if(process.env.SMTP_HOST)mailer=require('nodemailer').createTransport({host:process.env.SMTP_HOST,port:+process.env.SMTP_PORT||587,secure:process.env.SMTP_SECURE=='true',auth:process.env.SMTP_USER?{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS}:undefined})}catch(e){console.error('nodemailer saknas: kör npm install')}
const mail=async(to,subject,text)=>{if(!SET.mailEnabled){fs.appendFileSync(P('logs','mail-outbox.log'),`--- ${now()} (PAUSAD, ej skickat)\nTill: ${to}\nÄmne: ${subject}\n${text}\n`);return 'pausad: e-postavisering är inte aktiverad (sparat i logs/mail-outbox.log)'}
 if(!mailer){fs.appendFileSync(P('logs','mail-outbox.log'),`--- ${now()}\nTill: ${to}\nÄmne: ${subject}\n${text}\n`);return 'ej skickat: SMTP är inte konfigurerat (sparat i logs/mail-outbox.log)'}
 try{await mailer.sendMail({from:process.env.SMTP_FROM||process.env.SMTP_USER,to,subject,text});return 'skickat'}catch(e){return 'misslyckades: '+e.message}};
const notify=async(w,res,by,comment)=>{for(const n of new Set([w.created_by,w.submitted_by].filter(Boolean))){const u=getUser(n);
  if(n==by.username){audit(by,w,'avisering',{till:n,resultat:'hoppades över: mottagaren är samma person som fattade beslutet'});continue}
  if(!u||!u.email){audit(by,w,'avisering',{till:n,resultat:'ingen e-postadress registrerad'});continue}
  const ok=res=='godkand',subj=`Din post "${w.term}" är ${ok?'godkänd':'inte godkänd'}`,
  text=`Hej ${u.username},\n\nPosten "${w.term}" har ${ok?'godkänts':'inte godkänts'} av ${by.username} (${now().slice(0,10)}).\n${comment?'\nKommentar: '+comment+'\n':''}${process.env.BASE_URL?'\n'+process.env.BASE_URL+'/edit.html\n':''}\nOrdbok på Härjedalska`;
  const r=await mail(u.email,subj,text);audit(by,w,'avisering',{till:u.email,ämne:subj,resultat:r})}};

/* ---------- Hjälpare ---------- */
let RULES=[];try{RULES=JSON.parse(fs.readFileSync(path.join(__dirname,'public','spelling-rules.json'),'utf8'))}catch(e){console.error('Kunde inte läsa spelling-rules.json',e.message)}
const rmf=f=>{try{fs.unlinkSync(f)}catch{}};
const nm=f=>Buffer.from(f.originalname,'latin1').toString('utf8');
const up=multer({storage:multer.diskStorage({destination:P('audio'),filename:(q,f,cb)=>cb(null,id()+path.extname(f.originalname).toLowerCase())})});
const upt=multer({dest:P('tmp')});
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
const LOGH='tid;anvandare;typ;rad_eller_fil;uppslagsord;utfall;orsak\n',lq=x=>'"'+String(x).replace(/"/g,'""')+'"',lrow=(typ,user,r)=>[now(),user,typ,...r].map(lq).join(';');
const counts=rows=>{const c={};rows.forEach(r=>c[r[2]]=(c[r[2]]||0)+1);return{lyckade:c.lyckad||0,tveksamma:c.tveksam||0,felande:c.felande||0}};
const mklog=(typ,user,rows)=>{const f=now().replace(/[:.]/g,'-')+'_'+typ+'.csv';fs.writeFileSync(P('logs',f),'\uFEFF'+LOGH+rows.map(r=>lrow(typ,user,r)).join('\n'));return{file:f,...counts(rows)}};
const runLogs={};
const run=(c,a)=>new Promise((res,rej)=>{const p=spawn(c,a);let e='';p.stderr.on('data',d=>e+=d);p.on('error',rej);p.on('close',code=>code?rej(new Error(e||c+' misslyckades')):res())});
const lsd=(d,rx)=>fs.readdirSync(P(d)).filter(f=>!rx||rx.test(f)).sort().reverse();

/* ---------- Bakgrundsjobb ---------- */
const jobs=new Map();
const newJob=(type,role)=>{const j={id:id(),type,role,state:'running',done:0,total:0,result:null,error:null,at:Date.now()};jobs.set(j.id,j);return j};
setInterval(()=>{for(const[k,j]of jobs)if(Date.now()-j.at>36e5)jobs.delete(k)},6e5).unref();
const sqlq=f=>"'"+f.replace(/'/g,"''")+"'";

/* ---------- Server ---------- */
const app=express();app.set('trust proxy',1);app.use(express.json({limit:'50mb'}));
app.use(express.static(path.join(__dirname,'public')));
app.get('/api/version',(q,s)=>s.json({version:VER}));
app.get('/api/me',(q,s)=>s.json(user(q)||{}));
app.post('/api/login',(q,s)=>{const u=getUser(String(q.body.username||''));
 if(!u||!u.active||!(()=>{try{return crypto.timingSafeEqual(Buffer.from(hash(q.body.password||'',u.hash.split(':')[0])),Buffer.from(u.hash))}catch{return false}})())return s.status(401).send('Fel');
 const t=crypto.randomBytes(24).toString('hex');S[t]=u.username;s.setHeader('Set-Cookie',`sid=${t}; HttpOnly; Path=/; SameSite=Lax${q.secure?'; Secure':''}`);s.json({ok:1})});
app.post('/api/logout',(q,s)=>{delete S[(/sid=(\w+)/.exec(q.headers.cookie||'')||[])[1]];s.end()});
app.get('/api/jobs/:id',need('public'),(q,s)=>{const j=jobs.get(q.params.id);if(!j)return s.status(404).end();
 if(j.role!='public'&&(!q.u||LV[q.u.role]<LV[j.role]))return s.status(403).end();const{id,type,state,done,total,result,error}=j;s.json({id,type,state,done,total,result,error})});

/* Ordlista med sidindelning */
app.get('/api/words',need('public'),(q,s)=>{const full=q.query.edit=='1'&&q.u&&LV[q.u.role]>=LV.editor,f=q.query.status||'',t=(q.query.q||'').toLowerCase(),meaning=q.query.sort=='meaning',
 letter=String(q.query.letter||'').slice(0,2),size=Math.min(Math.max(+q.query.size||50,1),200),page=Math.max(+q.query.page||1,1),key=meaning?'msk':'sk',where=['deleted_at IS NULL'],args=[];
 if(full){if(f=='ejgodkand')where.push("status!='godkand'");else if(f){where.push('status=?');args.push(f)}}else where.push("status='godkand'");
 if(t){where.push('instr(search,?)>0');args.push(t)}
 if(letter){where.push(key+' LIKE ?');args.push(sk(letter).replace(/[%_]/g,'')+'%')}
 const W=where.join(' AND '),total=st(`SELECT COUNT(*) n FROM words WHERE ${W}`).get(...args).n,
 rows=st(`SELECT body FROM words WHERE ${W} ORDER BY ${key},term_lc LIMIT ? OFFSET ?`).all(...args,size,(page-1)*size);
 s.json({total,page,size,pages:Math.max(Math.ceil(total/size),1),items:rows.map(r=>(full?pub:pubP)(JSON.parse(r.body)))})});
app.get('/audio/:f',need('public'),(q,s)=>s.sendFile(P('audio',path.basename(q.params.f))));

/* PDF-ordbok (bakgrundsjobb) */
let reportCache=null;
app.post('/api/report',need('public'),(q,s)=>{
 if(reportCache&&reportCache.at>lastChange&&fs.existsSync(P('reports',reportCache.file)))return s.json({ready:reportCache.file});
 if(!PDF)return s.status(500).send('pdfkit saknas på servern');
 const j=newJob('pdf','public'),file='ordbok_'+now().replace(/[:.]/g,'-')+'.pdf',out=fs.createWriteStream(P('reports',file)),d=new PDF({margin:50});
 j.total=st("SELECT COUNT(*) n FROM words WHERE deleted_at IS NULL AND status='godkand'").get().n;d.pipe(out);
 d.font('Helvetica-Bold').fontSize(20).text('Ordbok på Härjedalska').moveDown();
 out.on('finish',()=>{j.state='done';j.result={file};reportCache={file,at:Date.now()};lsd('reports',/\.pdf$/).slice(3).forEach(x=>fs.unlink(P('reports',x),()=>{}))});out.on('error',e=>{j.state='error';j.error=e.message});
 let off=0;const step=()=>{try{const rows=st("SELECT body FROM words WHERE deleted_at IS NULL AND status='godkand' ORDER BY sk,term_lc LIMIT 500 OFFSET ?").all(off);
  rows.forEach(r=>{const w=JSON.parse(r.body);d.font('Helvetica-Bold').fontSize(12).text(w.term,{continued:true}).font('Helvetica').text('  '+w.meanings.map(m=>[m.pos,m.meaning,(m.places||[]).length?'('+m.places.join(', ')+')':''].filter(Boolean).join(' ')).join('; '));
   w.samples.forEach(x=>d.fontSize(10).text(`"${x.text}" (${x.translation})`,{indent:15}));d.moveDown(.5)});
  off+=rows.length;j.done=off;if(rows.length<500)d.end();else setImmediate(step)}catch(e){j.state='error';j.error=e.message}};
 setImmediate(step);s.json({job:j.id})});
app.get('/api/report/:f',need('public'),(q,s)=>s.download(P('reports',path.basename(q.params.f)),'ordbok-pa-harjedalska.pdf'));

/* Poster */
app.post('/api/words',need('editor'),(q,s)=>{const w={id:id(),created_by:q.u.username,created_at:now(),audio:[],samples:[],status:'vantar'};fill(q.body,w,q.u.username);
 if(!w.term)return s.status(400).send('Uppslagsord saknas');touch(w,q.u);tx(()=>{saveWord(w);audit(q.u,w,'skapad',{after:content(w)})});s.json(pub(w))});
app.put('/api/words/:id',need('editor'),(q,s)=>{const w=getWord(q.params.id);if(!w)return s.status(404).end();const before=content(w);fill(q.body,w,q.u.username);
 if(!w.term)return s.status(400).send('Uppslagsord saknas');w.updated_by=q.u.username;w.updated_at=now();touch(w,q.u);tx(()=>{saveWord(w);audit(q.u,w,'ändrad',{before,after:content(w)})});s.json(pub(w))});
app.delete('/api/words/:id',need('editor'),(q,s)=>{const w=getWord(q.params.id);if(!w)return s.status(404).end();
 w.del=now();w.deleted_by=q.u.username;w.audio.forEach(a=>{if(!a.del){a.del=now();trash(a.file)}});tx(()=>{saveWord(w);audit(q.u,w,'raderad',{before:content(w)})});s.end()});
app.post('/api/words/:id/audio',need('editor'),up.single('file'),(q,s)=>{const w=getWord(q.params.id);if(!w||!q.file)return s.status(400).end();
 w.audio.push({id:id(),file:q.file.filename,name:nm(q.file),by:q.u.username,at:now(),sample:w.samples.some(x=>x.id==q.body.sample)?q.body.sample:undefined});touch(w,q.u);
 tx(()=>{saveWord(w);audit(q.u,w,'ljud tillagt',{fil:nm(q.file),språkprov:q.body.sample||null})});s.json(pub(w))});
app.delete('/api/words/:id/audio/:a',need('editor'),(q,s)=>{const w=getWord(q.params.id),a=w&&w.audio.find(x=>x.id==q.params.a&&!x.del);if(!a)return s.status(404).end();
 a.del=now();trash(a.file);touch(w,q.u);tx(()=>{saveWord(w);audit(q.u,w,'ljud raderat',{fil:a.name})});s.end()});
const decide=res=>(q,s)=>{const w=getWord(q.params.id);if(!w)return s.status(404).end();const c=String(q.body.comment||'').trim();
 w.status=res;w.decision={by:q.u.username,at:now(),comment:c};tx(()=>{saveWord(w);audit(q.u,w,res=='godkand'?'godkänd':'ej godkänd',{kommentar:c})});s.json(pub(w));notify(w,res,q.u,c).catch(console.error)};
app.post('/api/words/:id/approve',need('expert'),decide('godkand'));app.post('/api/words/:id/reject',need('expert'),decide('nekad'));

/* Granskningslogg */
const arow=r=>({...r,detail:r.detail?JSON.parse(r.detail):null});
app.get('/api/audit',need('expert'),(q,s)=>{const lim=Math.min(+q.query.limit||50,500),off=Math.max(+q.query.offset||0,0);
 const rows=q.query.word?st('SELECT * FROM audit WHERE word=? ORDER BY n DESC LIMIT ? OFFSET ?').all(q.query.word,lim,off):st('SELECT * FROM audit ORDER BY n DESC LIMIT ? OFFSET ?').all(lim,off);
 s.json({total:st('SELECT COUNT(*) n FROM audit').get().n,items:rows.map(arow)})});
app.get('/api/audit.csv',need('expert'),async(q,s)=>{const c=x=>'"'+String(x??'').replace(/"/g,'""')+'"';s.type('text/csv').attachment('granskningslogg.csv');
 s.write('\uFEFFtid;anvandare;roll;uppslagsord;handelse;detalj\n');let n=0;
 for(;;){const rows=st('SELECT * FROM audit WHERE n>? ORDER BY n LIMIT 2000').all(n);if(!rows.length)break;n=rows[rows.length-1].n;s.write(rows.map(a=>[a.at,a.user,a.role,a.term,a.action,a.detail||''].map(c).join(';')).join('\n')+'\n');await tick1()}
 s.end()});

/* Import: CSV (bakgrundsjobb) */
const hn=x=>{x=x.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');return({ord:'uppslagsord',svenska:'betydelse',betydelse_svenska:'betydelse',sprakprov:'sprakprov_1',oversattning:'oversattning_1',lankar:'lank',ljud:'ljudfil',socken:'socken_by',by:'socken_by'})[x]||x};
const SV={godkand:'godkand',ejgodkand:'vantar',vantar:'vantar',vantarpagranskning:'vantar',ejgranskad:'vantar',ickegodkand:'nekad',nekad:'nekad'};
function runCsv(j,rows,u){const h=rows.shift().map(hn),log=[];j.total=rows.length;let i=0;
 const setSt=(w,s)=>{w.status=s;if(s=='vantar'){w.submitted_by=u.username;w.submitted_at=now();delete w.decision}else w.decision={by:u.username,at:now(),comment:'Status angiven vid import'}};
 const row=(r,ln)=>{const o={};h.forEach((k,j)=>o[k]=(r[j]||'').trim());const why=[],L=(res,y)=>log.push([ln,o.uppslagsord||'',res,y]);
  if(r.length>h.length)return L('felande','Fler kolumner än rubriker');
  if(!o.uppslagsord||!o.betydelse)return L('felande','Uppslagsord eller betydelse saknas');
  if((o.lank||'').split('|').some(x=>x&&!/^https?:\/\//.test(x)))return L('felande','Ogiltig webbadress');
  RULES.filter(r=>new RegExp(r.pattern,r.flags).test(o.uppslagsord)).forEach(r=>why.push('Uppslagsordet '+r.message));
  const sv=SV[(o.status||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z]/g,'')];
  if(!sv)return L('felande','Status saknas eller är ogiltig (godkänd, ej godkänd eller icke godkänd)');
  const eff=isX(u)?sv:'vantar';if(eff!=sv)why.push('Status "'+o.status+'" kräver Expert, satt till väntar på granskning');
  let w=findTerm(o.uppslagsord.toLowerCase());const by=o.skapad_av||u.username,at=o.skapad_datum||now();
  const addS=()=>{let k=0;for(let n=1;n<=5;n++){const t=o['sprakprov_'+n];if(!t||w.samples.some(x=>x.text==t))continue;if(!o['oversattning_'+n])why.push('Språkprov '+n+' saknar översättning');w.samples.push({id:id(),text:t,translation:o['oversattning_'+n]||'',by,at});k++}return k};
  if(w&&w.meanings.some(m=>m.meaning.toLowerCase()==o.betydelse.toLowerCase())){const k=addS();
   if(k){setSt(w,eff);saveWord(w);audit(u,w,'import (CSV)',{status:eff,språkprov:k})}
   return k?L(why.length?'tveksam':'lyckad','Befintlig betydelse, '+k+' språkprov tillagda'+(why.length?'; '+why.join('; '):'')):L('tveksam','Möjlig dubblett, hoppades över')}
  if(!w)w={id:id(),term:o.uppslagsord,created_by:by,created_at:at,meanings:[],samples:[],audio:[],links:[],status:'vantar'};
  w.meanings.push({pos:o.ordklass_bojning||'',meaning:o.betydelse,places:(o.socken_by||'').split('|').map(x=>x.trim()).filter(Boolean)});
  addS();setSt(w,eff);(o.lank||'').split('|').filter(Boolean).forEach(l=>w.links.push(l));saveWord(w);audit(u,w,'import (CSV)',{betydelse:o.betydelse,status:eff});
  addPending(w,(o.ljudfil||'').split('|').filter(Boolean));L(why.length?'tveksam':'lyckad',why.join('; '))};
 const step=()=>{try{const end=Math.min(i+500,rows.length);tx(()=>{for(;i<end;i++)row(rows[i],i+2)});j.done=i;
  if(i<rows.length)return setImmediate(step);j.result=mklog('csv',u.username,log);j.state='done'}catch(e){console.error(e);j.state='error';j.error=e.message}};
 setImmediate(step)}
app.post('/api/import/csv',need('editor'),(q,s)=>{const rows=csv(q.body.text||'');if(rows.length<2)return s.status(400).send('Tom fil eller bara rubrikrad');
 const j=newJob('csv','editor');runCsv(j,rows,q.u);s.json({job:j.id})});

/* Import: ljudkatalog (skickas i omgångar om högst 300 filer) */
app.post('/api/import/audio',need('editor'),up.array('files',300),(q,s)=>{const log=[],run=String(q.body.run||id()).replace(/\W/g,'');
 tx(()=>(q.files||[]).forEach(f=>{const n=nm(f),base=n.replace(/\.[^.]+$/,'').replace(/_\d+$/,''),L=(r,y)=>log.push([n,base,r,y]);
  if(!/\.(mp3|wav|m4a|ogg|webm)$/i.test(n)){rmf(f.path);return L('felande','Filformatet stöds inte')}
  let c=st('SELECT w.body FROM pending p JOIN words w ON w.id=p.word_id WHERE p.name=? AND w.deleted_at IS NULL').all(n).map(r=>JSON.parse(r.body)),res='lyckad',why='';
  if(!c.length)c=st('SELECT body FROM words WHERE term_lc=? AND deleted_at IS NULL').all(base.toLowerCase()).map(r=>JSON.parse(r.body));
  if(!c.length){c=st('SELECT body FROM words WHERE term_norm=? AND deleted_at IS NULL').all(norm(base)).map(r=>JSON.parse(r.body));res='tveksam';why='Matchning först efter normalisering'}
  if(!c.length){rmf(f.path);return L('felande','Inget matchande uppslagsord')}
  if(c.length>1){res='tveksam';why='Flera ord matchar, kopplad till första'}
  const w=c[0];w.audio.push({id:id(),file:f.filename,name:n,by:q.u.username,at:now()});touch(w,q.u);saveWord(w);audit(q.u,w,'ljud tillagt (import)',{fil:n});L(res,why)}));
 const lf=runLogs[run]||(runLogs[run]=now().replace(/[:.]/g,'-')+'_ljud.csv');
 if(!fs.existsSync(P('logs',lf)))fs.writeFileSync(P('logs',lf),'\uFEFF'+LOGH);
 fs.appendFileSync(P('logs',lf),log.map(r=>lrow('ljud',q.u.username,r)).join('\n')+(log.length?'\n':''));
 s.json({file:lf,...counts(log)})});

/* Import: export eller backup (bakgrundsjobb). Stöder version 2 (ordbok.db) och version 1 (db.json) */
app.post('/api/import/backup',need('admin'),upt.single('file'),(q,s)=>{if(!q.file)return s.status(400).send('Ingen fil');const j=newJob('backup','admin');s.json({job:j.id});
 restore(j,q.file.path,q.u).catch(e=>{console.error(e);j.state='error';j.error=e.message})});
async function restore(j,file,u){const x=fs.mkdtempSync(P('tmp','imp'));let src=null;
 try{await run('tar',['xzf',file,'-C',x]);let page,total;
  if(fs.existsSync(path.join(x,'ordbok.db'))){src=new DatabaseSync(path.join(x,'ordbok.db'),{readOnly:true});total=src.prepare('SELECT COUNT(*) n FROM words WHERE deleted_at IS NULL').get().n;
   page=(o,n)=>src.prepare('SELECT body FROM words WHERE deleted_at IS NULL ORDER BY rowid LIMIT ? OFFSET ?').all(n,o).map(r=>JSON.parse(r.body))}
  else if(fs.existsSync(path.join(x,'db.json'))){const a=(JSON.parse(fs.readFileSync(path.join(x,'db.json'),'utf8')).words||[]).filter(w=>!w.del);total=a.length;page=(o,n)=>a.slice(o,o+n)}
  else throw new Error('Filen är ingen export eller backup (ordbok.db eller db.json saknas)');
  j.total=total;const log=[];let nya=0,over=0,saknas=0;
  for(let o=0;o<total;o+=200){tx(()=>page(o,200).forEach(w=>{const pend=w.pending||[];delete w.pending;w.audio=(w.audio||[]).filter(a=>!a.del);const miss=[];
    w.audio=w.audio.filter(a=>{const f=path.join(x,'audio',path.basename(a.file));if(!fs.existsSync(f)){miss.push(a.file);return false}fs.copyFileSync(f,P('audio',path.basename(a.file)));return true});saknas+=miss.length;
    const ex=getWord(w.id)||findTerm(w.term.toLowerCase());
    if(ex){const keep=new Set(w.audio.map(a=>a.file));ex.audio.forEach(a=>{if(!a.del&&!keep.has(a.file))trash(a.file)});w.id=ex.id;over++}else nya++;
    saveWord(w);addPending(w,pend);log.push([w.id,w.term,miss.length?'tveksam':'lyckad',(ex?'Överskriven':'Ny')+(miss.length?'; ljudfiler saknas i filen: '+miss.join(', '):'')])}));
   j.done=Math.min(o+200,total);await tick1()}
  j.result={...mklog('aterstallning',u.username,log),nya,over,saknas};j.state='done'}
 finally{if(src)src.close();fs.rmSync(x,{recursive:true,force:true});fs.unlink(file,()=>{})}}
app.get('/api/logs',need('editor'),(q,s)=>s.json(lsd('logs').slice(0,200)));
app.get('/api/logs/:f',need('editor'),(q,s)=>s.download(P('logs',path.basename(q.params.f))));

/* Användare och inställningar */
app.get('/api/users',need('admin'),(q,s)=>s.json(st('SELECT username,role,email,active,created_at FROM users ORDER BY username').all().map(u=>({...u,active:!!u.active}))));
app.post('/api/users',need('admin'),(q,s)=>{const{username:n,password:p,role,email}=q.body;if(!n||!LV[role])return s.status(400).send('Ogiltiga uppgifter');if(!EM.test(String(email||'').trim()))return s.status(400).send('En giltig e-postadress krävs');
 const u=getUser(n);if(!u){if(!p)return s.status(400).send('Lösenord krävs för ny användare');st('INSERT INTO users(username,hash,role,email,active,created_at) VALUES(?,?,?,?,1,?)').run(n,hash(p),role,email.trim(),now())}
 else st('UPDATE users SET hash=?,role=?,email=?,active=1 WHERE username=?').run(p?hash(p):u.hash,role,email.trim(),n);s.end()});
app.delete('/api/users/:n',need('admin'),(q,s)=>{if(q.params.n==q.u.username)return s.status(400).send('Du kan inte ta bort dig själv');st('DELETE FROM users WHERE username=?').run(q.params.n);s.end()});
app.get('/api/settings',need('admin'),(q,s)=>s.json(SET));
app.put('/api/settings',need('admin'),(q,s)=>{for(const k of['publicLogin','mailEnabled'])if(k in q.body)setS(k,!!q.body[k]);s.end()});

/* Backup (databas varje dygn, ljudfiler inkrementellt) och export (bakgrundsjobb) */
let backing=false;
async function backupNow(){if(backing)throw new Error('En backup pågår redan');backing=true;try{
 const f='ordbok_'+now().replace(/[:.]/g,'-')+'.db';db.exec('VACUUM INTO '+sqlq(P('backups',f)));
 let n=0;for(const a of fs.readdirSync(P('audio'))){const d=P('backups','audio',a);if(!fs.existsSync(d)){await fs.promises.copyFile(P('audio',a),d);n++}}
 const lim=Date.now()-KEEP*864e5;for(const a of fs.readdirSync(P('backups','audio')))if(!fs.existsSync(P('audio',a))&&!fs.existsSync(P('deleted',a))&&fs.statSync(P('backups','audio',a)).mtimeMs<lim)fs.unlinkSync(P('backups','audio',a));
 lsd('backups',/\.db$/).slice(KEEP).forEach(x=>fs.unlinkSync(P('backups',x)));return{file:f,nyaLjudfiler:n}}finally{backing=false}}
app.get('/api/backups',need('admin'),(q,s)=>s.json(lsd('backups',/\.db$/)));
app.get('/api/backups/:f',need('admin'),(q,s)=>s.download(P('backups',path.basename(q.params.f))));
app.post('/api/backup',need('admin'),(q,s)=>{const j=newJob('backup-now','admin');backupNow().then(r=>{j.result=r;j.state='done'}).catch(e=>{j.state='error';j.error=e.message});s.json({job:j.id})});
app.post('/api/export',need('admin'),(q,s)=>{const j=newJob('export','admin'),stg=fs.mkdtempSync(P('tmp','exp')),f='export_'+now().replace(/[:.]/g,'-')+'.tar.gz';
 try{db.exec('VACUUM INTO '+sqlq(path.join(stg,'ordbok.db')))}catch(e){return s.status(500).send(e.message)}
 run('tar',['czf',P('exports',f),'-C',D,'audio','deleted','logs','-C',stg,'ordbok.db']).then(()=>{j.result={file:f};j.state='done'}).catch(e=>{j.state='error';j.error=e.message}).finally(()=>fs.rmSync(stg,{recursive:true,force:true}));
 lsd('exports').slice(3).forEach(x=>fs.unlink(P('exports',x),()=>{}));s.json({job:j.id})});
app.get('/api/exports/:f',need('admin'),(q,s)=>s.download(P('exports',path.basename(q.params.f)),'ordbok-pa-harjedalska-export.tar.gz'));

const purge=()=>{const lim=Date.now()-DAYS*864e5,iso=new Date(lim).toISOString();tx(()=>{st('DELETE FROM pending WHERE word_id IN (SELECT id FROM words WHERE deleted_at<?)').run(iso);st('DELETE FROM words WHERE deleted_at<?').run(iso)});
 for(const f of fs.readdirSync(P('deleted')))if(fs.statSync(P('deleted',f)).mtimeMs<lim)fs.unlinkSync(P('deleted',f))};
const tick=async()=>{try{const l=lsd('backups',/\.db$/)[0];if(!l||Date.now()-fs.statSync(P('backups',l)).mtimeMs>828e5)await backupNow();purge()}catch(e){console.error(e)}};
tick();setInterval(tick,36e5).unref();
app.listen(process.env.PORT||3000,()=>console.log(`Ordbok på Härjedalska v${VER} på port ${process.env.PORT||3000}`));
