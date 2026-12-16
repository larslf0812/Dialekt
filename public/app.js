const M=document.body.dataset.mode,$=s=>document.querySelector(s),e=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let me={},words=[],swap=false,rec=null;
async function api(u,b,m){const o={method:m||(b?'POST':'GET')};if(b instanceof FormData)o.body=b;else if(b){o.headers={'Content-Type':'application/json'};o.body=JSON.stringify(b)}
 const r=await fetch(u,o);if(r.status==401||r.status==403){$('#login').showModal();throw 0}if(!r.ok){alert(await r.text());throw 0}return r}
const J=async(...a)=>(await api(...a)).json();
$('#lf').onsubmit=async ev=>{ev.preventDefault();const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:$('#lu').value,password:$('#lp').value})});r.ok?location.reload():alert('Fel användarnamn eller lösenord')};
const H={t:'Uppslagsord',p:'Ordklass & böjning',m:'Betydelse (svenska)',s:'Socken / By',x:'Språkprov',a:'Ljud till ordet'};
const lines=a=>a.map(x=>`<div>${e(x)||'&nbsp;'}</div>`).join('');
const players=l=>l.map(a=>`<div class="au"><audio preload="none" src="/audio/${e(a.file)}"></audio><button data-act="play" title="Spela" aria-label="Spela"><i class="i i-play"></i></button><button data-act="stop" title="Stopp" aria-label="Stopp"><i class="i i-stop"></i></button><button data-act="rw" title="Spola bakåt" aria-label="Spola bakåt"><i class="i i-rew"></i></button>${M=='edit'?`<button data-act="dela" data-a="${a.id}" title="Radera ljudfil" aria-label="Radera ljudfil"><i class="i i-trash"></i></button>`:''}<small>${e(a.by)}, ${e(a.at.slice(0,10))}</small></div>`).join('');
const adders=s=>M=='edit'?`<label class="ic" title="Ladda upp ljudfil" aria-label="Ladda upp ljudfil"><i class="i i-upload"></i><input type="file" class="addaud" data-s="${s}" accept="audio/*" multiple hidden></label><button data-act="rec" data-s="${s}" title="Spela in" aria-label="Spela in"><i class="i i-rec"></i></button>`:'';
const audio=w=>players(w.audio.filter(x=>!x.sample))+adders('');
function draw(){const ord=swap?'mtpsxa':'tpmsxa';
 $('#tbl').innerHTML=`<table><thead><tr>${[...ord].map(k=>`<th>${H[k]}</th>`).join('')}</tr></thead><tbody>${words.map(w=>{const c={
  t:`<b class="term">${e(w.term)}</b>${(w.links||[]).map(l=>`<div><a href="${e(l)}" target="_blank" rel="noopener">Mer information</a></div>`).join('')}<small>Skapad av ${e(w.created_by)}, ${e(w.created_at.slice(0,10))}${w.updated_by?`<br>Ändrad av ${e(w.updated_by)}, ${e(w.updated_at.slice(0,10))}`:''}</small>${M=='edit'?'<button data-act="edit" title="Redigera" aria-label="Redigera"><i class="i i-edit"></i></button> <button data-act="delw" title="Radera ord" aria-label="Radera ord"><i class="i i-trash"></i></button>':''}`,
  p:lines(w.meanings.map(m=>m.pos)),m:lines(w.meanings.map(m=>m.meaning)),s:lines(w.meanings.map(m=>m.places.join(', '))),
  x:w.samples.map(s=>`<div class="smp">„${e(s.text)}” (${e(s.translation)})<small>${e(s.by)}, ${e(s.at.slice(0,10))}</small>${players(w.audio.filter(x=>x.sample==s.id))}${adders(s.id)}</div>`).join(''),a:audio(w)};
  return `<tr data-id="${w.id}">${[...ord].map(k=>`<td>${c[k]}</td>`).join('')}</tr>`}).join('')||'<tr><td colspan="6">Inga ord hittades.</td></tr>'}</tbody></table>`}
async function load(){words=await J(`/api/words?q=${encodeURIComponent($('#q').value)}&sort=${swap?'meaning':'term'}`);draw()}
function toolbar(){$('#list').innerHTML=`<div class="bar"><input id="q" type="search" placeholder="Sök på ord, betydelse eller by"><button data-act="swap">Visa svenska först</button><a class="btn" href="/api/report.pdf" target="_blank">Ordbok som PDF</a>${M=='edit'?'<button data-act="new">+ Nytt ord</button>':''}</div><div id="tbl"></div>`;
 $('#q').oninput=()=>{clearTimeout(window.tm);window.tm=setTimeout(load,250)};load()}
const mrow=m=>`<div class="mr"><input placeholder="Ordklass &amp; böjning" value="${e(m.pos)}"><input placeholder="Betydelse (svenska)" value="${e(m.meaning)}"><input placeholder="Socken/By (kommaavgränsat)" value="${e((m.places||[]).join(', '))}"></div>`;
const srow=s=>`<div class="sr" data-id="${e(s.id)}"><input placeholder="Språkprov" value="${e(s.text)}"><input placeholder="Översättning" value="${e(s.translation)}"></div>`;
function form(w){w=w||{meanings:[{}],samples:[],links:[]};const d=$('#f');
 d.innerHTML=`<form><h2>${w.id?'Redigera ord':'Nytt ord'}</h2><input id="ft" placeholder="Uppslagsord" value="${e(w.term)}" required><h3>Betydelser</h3><div id="ms">${w.meanings.map(m=>mrow(m)).join('')}</div><button type="button" data-act="addm">+ Betydelse</button><h3>Språkprov</h3><div id="ss">${w.samples.map(s=>srow(s)).join('')}</div><button type="button" data-act="adds">+ Språkprov</button><h3>Länkar (en per rad)</h3><textarea id="fl">${e((w.links||[]).join('\n'))}</textarea><div class="row"><button>Spara ord</button><button type="button" data-act="cancel">Avbryt</button></div></form>`;
 d.querySelector('form').onsubmit=async ev=>{ev.preventDefault();const g=(i,f)=>[...$(i).children].map(f),v=r=>r.querySelectorAll('input');
  const body={term:$('#ft').value,meanings:g('#ms',r=>{const i=v(r);return{pos:i[0].value,meaning:i[1].value,places:i[2].value.split(',').map(x=>x.trim()).filter(Boolean)}}).filter(m=>m.meaning||m.pos),
   samples:g('#ss',r=>({id:r.dataset.id,text:v(r)[0].value,translation:v(r)[1].value})),links:$('#fl').value.split('\n').map(x=>x.trim()).filter(Boolean)};
  await api(w.id?'/api/words/'+w.id:'/api/words',body,w.id?'PUT':'POST');d.close();load()};d.showModal()}
async function record(b,w,sid){if(rec){rec.stop();return}let st;try{st=await navigator.mediaDevices.getUserMedia({audio:true})}catch{return alert('Mikrofonen kräver HTTPS och ditt tillstånd.')}
 const ch=[];rec=new MediaRecorder(st);rec.ondataavailable=x=>ch.push(x.data);
 rec.onstop=async()=>{st.getTracks().forEach(t=>t.stop());const fd=new FormData(),mt=rec.mimeType;rec=null;if(sid)fd.append('sample',sid);fd.append('file',new Blob(ch,{type:mt}),'inspelning.'+(mt.includes('mp4')?'m4a':'webm'));await api(`/api/words/${w.id}/audio`,fd);load()};
 rec.start();b.innerHTML='<i class="i i-stop"></i>';b.title='Stoppa inspelning'}
document.addEventListener('click',async ev=>{const b=ev.target.closest('[data-act]');if(!b)return;ev.preventDefault();
 const a=b.dataset.act,au=b.closest('.au')?.querySelector('audio'),tr=b.closest('tr'),w=tr&&words.find(x=>x.id==tr.dataset.id);
 if(a=='play')au.play();else if(a=='pause')au.pause();else if(a=='stop'){au.pause();au.currentTime=0}else if(a=='rw')au.currentTime=Math.max(0,au.currentTime-5);else if(a=='ff')au.currentTime+=5;
 else if(a=='swap'){swap=!swap;b.textContent=swap?'Visa ord först':'Visa svenska först';load()}
 else if(a=='out'){await fetch('/api/logout',{method:'POST'});location.reload()}else if(a=='in')$('#login').showModal();
 else if(a=='new')form();else if(a=='edit')form(w);else if(a=='rec')record(b,w,b.dataset.s);else if(a=='cancel')$('#f').close();
 else if(a=='addm')$('#ms').insertAdjacentHTML('beforeend',mrow({}));else if(a=='adds')$('#ss').insertAdjacentHTML('beforeend',srow({}));
 else if(a=='delw'&&confirm(`Är du säker på att "${w.term}" och all tillhörande information ska raderas? Det flyttas till raderade filer och sparas i 1 månad.`)){await api('/api/words/'+w.id,null,'DELETE');load()}
 else if(a=='dela'&&confirm('Är du säker på att ljudfilen ska raderas? Den flyttas till raderade filer.')){await api(`/api/words/${w.id}/audio/${b.dataset.a}`,null,'DELETE');load()}
 else if(a=='deluser'&&confirm('Ta bort användaren?')){await api('/api/users/'+encodeURIComponent(b.dataset.u),null,'DELETE');admin()}});
const show=r=>{$('#imp').innerHTML=`Lyckade: ${r.lyckade}, tveksamma: ${r.tveksamma}, felande: ${r.felande}. <a href="/api/logs/${encodeURIComponent(r.file)}">Ladda ner logg</a>`;load()};
document.addEventListener('change',async ev=>{const t=ev.target,tr=t.closest('tr'),w=tr&&words.find(x=>x.id==tr.dataset.id);
 if(t.classList.contains('addaud')){for(const f of t.files){const fd=new FormData();if(t.dataset.s)fd.append('sample',t.dataset.s);fd.append('file',f);await api(`/api/words/${w.id}/audio`,fd)}load()}
 else if(t.id=='csv'&&t.files[0])show(await J('/api/import/csv',{text:await t.files[0].text()}));
 else if(t.id=='aud'&&t.files.length){const fd=new FormData();[...t.files].forEach(f=>fd.append('files',f));show(await J('/api/import/audio',fd))}
 else if(t.id=='bkf'&&t.files[0]){if(!confirm('Befintliga ord med samma id eller uppslagsord skrivs över. Fortsätta?')){t.value='';return}const fd=new FormData();fd.append('file',t.files[0]);const r=await J('/api/import/backup',fd);t.value='';$('#bkres').innerHTML=`Nya ord: ${r.nya}, överskrivna: ${r.over}, ljudfiler som saknades: ${r.saknas}. <a href="/api/logs/${encodeURIComponent(r.file)}">Ladda ner logg</a>`;admin()} else if(t.id=='pl')await api('/api/settings',{publicLogin:t.checked},'PUT')});
async function admin(){const[u,s,l,b]=await Promise.all(['/api/users','/api/settings','/api/logs','/api/backups'].map(x=>J(x))),lk=(p,a)=>a.map(f=>`<div><a href="${p}${encodeURIComponent(f)}">${e(f)}</a></div>`).join('')||'<small>Inga ännu</small>';
 $('#list').innerHTML=`<section class="panel"><h2>Användare</h2><table><tr><th>Användare</th><th>Roll</th><th>Skapad</th><th></th></tr>${u.map(x=>`<tr><td>${e(x.username)}</td><td>${{reader:'Läsare',editor:'Redaktör',admin:'Administratör'}[x.role]}</td><td>${e((x.created_at||'').slice(0,10))}</td><td><button data-act="deluser" data-u="${e(x.username)}">Ta bort</button></td></tr>`).join('')}</table>
 <form id="uf" class="row"><input id="un" placeholder="Användarnamn" required><input id="up" type="password" placeholder="Lösenord"><select id="ur"><option value="reader">Läsare</option><option value="editor">Redaktör</option><option value="admin">Administratör</option></select><button>Spara användare</button></form><small>Finns användaren uppdateras rollen. Tomt lösenord behåller det gamla.</small></section>
 <section class="panel"><h2>Publik sida</h2><label><input type="checkbox" id="pl" ${s.publicLogin?'checked':''}> Kräv inloggning för att se ordlistan</label></section>
 <section class="panel"><h2>Backup och export</h2><p>Backup tas automatiskt en gång per dygn. Raderade ord och ljudfiler sparas i 1 månad.</p><a class="btn" href="/api/backup">Ta backup nu</a> <a class="btn" href="/api/export">Exportera hela systemet</a><h3>Sparade backuper</h3>${lk('/api/backups/',b)}<h3>Importloggar</h3>${lk('/api/logs/',l)}</section>
 <section class="panel"><h2>Importera export eller backup</h2><p>Välj en export- eller backupfil (.tar.gz). Ord med samma id eller uppslagsord skrivs över, nya läggs till. Användare och inställningar påverkas inte.</p><input type="file" id="bkf" accept=".gz,.tgz"><div id="bkres"></div></section>`;
 $('#uf').onsubmit=async ev=>{ev.preventDefault();await api('/api/users',{username:$('#un').value,password:$('#up').value,role:$('#ur').value});admin()}}
(async()=>{me=await(await fetch('/api/me')).json();
 $('#who').innerHTML=me.username?`${e(me.username)} (${me.role}) <a href="#" data-act="out">Logga ut</a>`:'<a href="#" data-act="in">Logga in</a>';
 const lv={reader:1,editor:2,admin:3},min={edit:2,admin:3}[M]||0;if((lv[me.role]||0)<min){document.querySelectorAll('.panel').forEach(x=>x.hidden=true);$('#list').innerHTML='<p>Du måste vara inloggad som '+(M=='admin'?'administratör':'redaktör')+' för att använda den här sidan.</p>';return $('#login').showModal()}M=='admin'?admin():toolbar()})();
