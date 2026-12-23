'use strict';
const $=i=>document.getElementById(i),esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const LS=(k,v)=>{try{if(v===undefined)return JSON.parse(localStorage.getItem(k));localStorage.setItem(k,JSON.stringify(v))}catch(e){return null}};
const X='<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
/* ---- storage: books in IndexedDB; places, bookmarks and highlights in ST (localStorage, optionally synced) ---- */
const db=new Promise((ok,no)=>{const r=indexedDB.open('reader',1);r.onupgradeneeded=()=>{r.result.createObjectStore('meta',{keyPath:'id'});r.result.createObjectStore('data',{keyPath:'id'})};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const tx=async(st,mode,f)=>{const d=await db;return new Promise((ok,no)=>{const t=d.transaction(st,mode),r=f(t);t.oncomplete=()=>ok(r&&r.result);t.onerror=t.onabort=()=>no(t.error)})};
let ST=LS('rd-state')||{books:{}};
const rec=id=>ST.books[id]=ST.books[id]||{pos:null,bm:{},hl:{}};
const save=()=>{LS('rd-state',ST);syncSoon()};
let set=Object.assign({fs:Math.min(screen.width,screen.height)>=700?21:19,ff:0,lh:1,mg:1,t:'auto',j:true},LS('rd-set'));
let foot=LS('rd-foot')||0,cps=LS('rd-cps')||20;
const FF=[['New York','ui-serif,"New York",Georgia,serif'],['Georgia','Georgia,serif'],['Palatino','Palatino,"Palatino Linotype",serif'],['Charter','Charter,Georgia,serif'],['Iowan','"Iowan Old Style",Palatino,serif'],['Sans','system-ui,sans-serif']];
const dark=matchMedia('(prefers-color-scheme:dark)');
function theme(){const t=set.t==='auto'?(dark.matches?'black':'white'):set.t;document.documentElement.dataset.t=t;document.querySelector('meta[name=theme-color]').content={white:'#fbfaf6',sepia:'#f3e8d2',grey:'#38393b',black:'#000000'}[t]}
dark.addEventListener('change',theme);theme();

/* ---- library ---- */
let urls=[];
async function library(){B=null;LS('rd-open',null);wake(false);$('rd').hidden=true;$('lib').hidden=false;document.title='Reader';
  const L=(await tx('meta','readonly',t=>t.objectStore('meta').getAll())).sort((a,b)=>((rec(b.id).pos||{}).t||b.added)-((rec(a.id).pos||{}).t||a.added));
  urls.forEach(u=>URL.revokeObjectURL(u));urls=[];
  $('shelf').innerHTML=L.map(b=>{let c=`<span>${esc(b.title)}</span>`;if(b.cover){const u=URL.createObjectURL(new Blob([b.cover.data],{type:b.cover.type}));urls.push(u);c=`<img src="${u}" alt="">`}
    const p=rec(b.id).pos;return `<div class="bk" data-id="${b.id}"><button><span class="cv">${c}</span><span class="bt">${esc(b.title)}</span><span class="bs">${esc(b.author)}</span><span class="bs">${p?pct(b,p)+'%':'New'}</span></button><button class="ic bx" aria-label="Remove ${esc(b.title)}">${X}</button></div>`}).join('')+'<button id="add"><span class="cv">Add a book</span></button>';
  $('add').onclick=()=>$('file').click();
  for(const e of document.querySelectorAll('.bk')){const id=e.dataset.id;e.children[0].onclick=()=>open_(id);e.children[1].onclick=()=>ask(L.find(b=>b.id===id))}}
const msg=t=>$('libmsg').textContent=t||'';
function ask(b){sheet(`<div class="in"><h2>Remove ${esc(b.title)}?</h2><p>Your place and highlights are kept.</p><div class="act"><button class="go" id="y">Remove</button><button class="gh" id="n">Cancel</button></div></div>`);
  $('n').onclick=()=>dlg.close();$('y').onclick=async()=>{await tx(['meta','data'],'readwrite',t=>{t.objectStore('meta').delete(b.id);t.objectStore('data').delete(b.id)});dlg.close();library()}}
async function addBook(buf){
  const b=await EPUB.parse(buf),id=[...new Uint8Array(await crypto.subtle.digest('SHA-256',buf))].slice(0,10).map(x=>x.toString(16).padStart(2,'0')).join('');
  const lens=b.sections.map(s=>s.len);
  await tx(['meta','data'],'readwrite',t=>{t.objectStore('meta').put({id,title:b.title,author:b.author,lang:b.lang,lens,total:lens.reduce((x,y)=>x+y,0)||1,toc:b.toc,pages:b.pages,added:Date.now(),cover:b.images[b.cover]||null});t.objectStore('data').put({id,sections:b.sections,images:b.images})});
  if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});return id}
$('file').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;msg('Adding…');try{await addBook(await f.arrayBuffer());msg('');library()}catch(x){console.error(x);msg(x.user?x.message:'That book couldn\'t be opened.')}};

/* ---- books that come with the link: encrypted beside this page; the bit after the # is the key ---- */
const linkKey=()=>{const h=location.hash.slice(1);if(/^[\w-]{20,}$/.test(h)){LS('rd-key',h);return h}return LS('rd-key')};
async function decrypt(b,k){const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(k),'PBKDF2',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt:b.slice(0,16),iterations:200000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['decrypt']);
  return crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(16,28)},key,b.slice(28))}
async function fromLink(){const k=linkKey(),got=LS('rd-got')||[];let list;
  try{const r=await fetch('shelf.json',{cache:'no-cache'});if(!r.ok)throw 0;list=await r.json()}catch(e){return}
  const todo=list.filter(f=>!got.includes(f));if(!todo.length)return;
  if(!k){if(!got.length)msg('Open your private link to load your books.');return}
  for(const f of todo){msg('Loading your book…');
    try{const r=await fetch(f);if(!r.ok)throw 0;const raw=await r.arrayBuffer();let pt;try{pt=await decrypt(raw,k)}catch(e){msg('That link\'s key doesn\'t fit. Open the full link again.');return}
      await addBook(pt);got.push(f);LS('rd-got',got);msg('')}
    catch(e){console.error(e);msg('Couldn\'t load your book. It will try again next time.');return}}
  if(!B)library()}

/* ---- reader ---- */
let B=null,D=null,s=-1,o=0,page=0,pages=1,W=1,cols=1,P=1,M=20,nodes=[],imgs=[],back=null,backN=0,turnAt=0,run=0;
const view=$('view'),flow=$('flow');
const before=(b,q)=>{let n=q.o;for(let i=0;i<q.s;i++)n+=b.lens[i];return n};
const pct=(b,q)=>Math.min(100,Math.round(before(b,q)/b.total*100));
const less=(a,b)=>a.s<b.s||a.s===b.s&&a.o<=b.o;
async function open_(id){
  const [m,d]=[await tx('meta','readonly',t=>t.objectStore('meta').get(id)),await tx('data','readonly',t=>t.objectStore('data').get(id))];if(!m||!d)return library();
  B=m;D=d;LS('rd-open',id);$('lib').hidden=true;$('rd').hidden=false;document.title=m.title;flow.lang=m.lang;menu(false);hideBack();s=-1;wake(true);
  const p=rec(id).pos;let q={s:0,o:0};if(p&&p.s<m.lens.length)q={s:p.s,o:p.o};
  await go(q);if(!p)place();sync()}
let job=0;
async function go(q){const j=++job;stop();
  q={s:Math.max(0,Math.min(B.lens.length-1,q.s)),o:q.o};
  if(q.s!==s){s=q.s;flow.style.opacity=0;imgs.forEach(u=>URL.revokeObjectURL(u));imgs=[];
    const t=document.createElement('template');t.innerHTML=D.sections[s].html;const plate=!D.sections[s].text.trim(),I=[...t.content.querySelectorAll('img')];
    for(const i of I){const f=D.images[i.dataset.src];if(f){const u=URL.createObjectURL(new Blob([f.data],{type:f.type}));imgs.push(u);i.src=u}if(plate)i.className='pl'}
    flow.replaceChildren(t.content);
    nodes=[];let n=0;const w=document.createTreeWalker(flow,4);while(w.nextNode()){const x=w.currentNode;nodes.push([x,n]);n+=x.length}
    for(let i=0;i<2;i++){const e=document.createElement('div');e.className='tail';flow.append(e)}
    await Promise.all(I.map(i=>i.decode().catch(()=>{})));if(j!==job||!B)return false}
  o=q.o;layout();flow.style.opacity=1;return true}
function layout(){
  const w=view.clientWidth,h=view.clientHeight;if(!w||!h)return;
  cols=w>=900&&w>h?2:1;P=Math.floor(w/cols);W=P*cols;
  M=Math.round(Math.max(P*[.05,.075,.12][set.mg],(P-set.fs*[41,36,31][set.mg])/2,16));
  const st=document.documentElement.style;st.setProperty('--m',M+'px');st.setProperty('--h',Math.floor(h*.98)+'px');st.setProperty('--fs',set.fs+'px');st.setProperty('--lh',[1.35,1.5,1.7][set.lh]);st.setProperty('--ff',FF[set.ff][1]);
  flow.classList.toggle('j',set.j);Object.assign(flow.style,{width:W+'px',columnWidth:P-2*M+'px',columnGap:2*M+'px'});
  const t=flow.querySelector('.tail');pages=Math.max(1,Math.ceil(Math.round((left(t.getBoundingClientRect())-M)/P)/cols));
  page=Math.min(pages-1,o>=1e9?pages-1:pageOf(o));if(o>=1e9)o=startOf(page);snap();paint();show()}
const left=r=>r.left-view.getBoundingClientRect().left+view.scrollLeft;
const nodeAt=k=>{let a=0,b=nodes.length-1;while(a<b){const m=(a+b+1)>>1;nodes[m][1]<=k?a=m:b=m-1}return nodes[a]};
function rangeOf(a,b){const r=document.createRange(),x=nodeAt(a),y=nodeAt(Math.max(a,b-1));r.setStart(x[0],Math.min(x[0].length,a-x[1]));r.setEnd(y[0],Math.min(y[0].length,b-y[1]));return r}
function pageOf(k){const T=D.sections[s].text;if(!nodes.length)return 0;while(k<T.length&&/\s/.test(T[k]))k++;if(k>=T.length){k=T.length-1;while(k>0&&/\s/.test(T[k]))k--;if(k<0)return 0}
  const r=rangeOf(k,k+1).getClientRects()[0];return r?Math.max(0,Math.floor((left(r)+1)/W)):0}
function startOf(p){if(p<=0)return 0;let a=0,b=D.sections[s].len;while(a<b){const m=(a+b)>>1;pageOf(m)>=p?b=m:a=m+1}const T=D.sections[s].text;while(a<T.length&&/\s/.test(T[a]))a++;return Math.min(a,Math.max(0,T.length-1))}
const snap=()=>{view.scrollLeft=page*W};
let anim=0,dragging=false;
function stop(){if(anim){cancelAnimationFrame(anim);anim=0;snap()}}
function slide(){if(matchMedia('(prefers-reduced-motion:reduce)').matches)return snap();
  cancelAnimationFrame(anim);const a=view.scrollLeft,b=page*W,t0=performance.now();
  const f=t=>{const k=Math.min(1,(t-t0)/200);view.scrollLeft=a+(b-a)*(1-(1-k)**3);if(k<1)anim=requestAnimationFrame(f);else{anim=0;snap()}};anim=requestAnimationFrame(f)}
view.addEventListener('scroll',()=>{if(!anim&&!dragging&&Math.abs(view.scrollLeft-page*W)>1)snap()});
async function turn(d){if(!B)return;stop();learn(d);
  if(page+d>=0&&page+d<pages){page+=d;o=startOf(page);slide()}
  else if(d>0&&s<B.lens.length-1){if(!await go({s:s+1,o:0}))return}
  else if(d<0&&s>0){if(!await go({s:s-1,o:1e9}))return}
  else return slide();
  if(back&&++backN>=4)hideBack();clearFind();place();show()}
const place=()=>{rec(B.id).pos={s,o,t:Date.now()};rec(B.id).title=B.title;save()};
// reading speed, from ordinary page turns only
function learn(d){const n=Date.now(),t=(n-turnAt)/1000,e=page+1<pages?startOf(page+1):D.sections[s].len,c=e-o;turnAt=n;if(d>0&&t>4&&t<300&&c>150&&c/t<80){cps=cps*.85+c/t*.15;LS('rd-cps',cps)}}
async function jump(q){const from={s,o};stop();clearFind();if(!await go(q))return;place();back=from;backN=0;chip(`Back to ${pct(B,from)}%`,async()=>{const f=back;hideBack();await go(f);place()});menu(false)}
function chip(t,f){const c=$('chip');c.textContent=t;c.hidden=false;c.onclick=f}
function hideBack(){back=null;$('chip').hidden=true}
const chap=q=>{let r=null;for(const c of B.toc)if(less(c,q))r=c;return r};
const mins=c=>{const m=Math.round(c/cps/60);return m<1?'1 min':m<60?m+' min':Math.floor(m/60)+' h '+m%60+' min'};
function show(){if(!B)return;const end=page+1<pages?startOf(page+1):B.lens[s],here={s,o},c=chap({s,o:Math.max(o,end-1)});
  $('head').textContent=c?c.t:B.title;
  const nx=B.toc.find(x=>!less(x,{s,o:Math.max(o,end-1)})),chEnd=nx?before(B,nx):B.total;
  let pg=null;for(const p of B.pages)if(p[0]<s||p[0]===s&&p[1]<=Math.max(o,end-1))pg=p[2];
  const last=s===B.lens.length-1&&page===pages-1;
  const F=[mins(chEnd-before(B,here))+' left in chapter',pg?`Page ${pg} of ${B.pages[B.pages.length-1][2]}`:`${page+1} of ${pages} in chapter`,mins(B.total-before(B,here))+' left in book',''];
  $('fl').textContent=F[foot%4];$('fr').textContent=foot%4===3?'':(last?100:pct(B,here))+'%';
  $('seek').value=before(B,here)/B.total*1000;$('sl').innerHTML=`<span>${esc(c?c.t:'')}</span><span>${pg?'Page '+pg:pct(B,here)+'%'}</span>`;
  const on=marks().length>0;$('bbm').setAttribute('aria-pressed',on);$('ribbon').hidden=!on}
$('foot').onclick=()=>{foot=(foot+1)%4;LS('rd-foot',foot);show()};
const endOf=()=>page+1<pages?startOf(page+1):1e9;
const marks=()=>{const e=endOf();return Object.entries(rec(B.id).bm).filter(([,m])=>!m.del&&m.s===s&&m.o>=o&&m.o<e)};
$('bbm').onclick=()=>{const h=marks(),b=rec(B.id).bm,t=Date.now();if(h.length)for(const [k,m] of h)b[k]={...m,del:1,t};else b[s+':'+o]={s,o,t};save();show()};

/* taps and swipes */
let pd=null;
view.addEventListener('pointerdown',e=>{if(!e.isPrimary||e.button)return;const q=getSelection();stop();pd={x:e.clientX,y:e.clientY,t:e.timeStamp,sel:!q.isCollapsed,tp:e.pointerType}});
view.addEventListener('pointermove',e=>{if(!pd||pd.tp==='mouse'||!e.isPrimary)return;const dx=e.clientX-pd.x,dy=e.clientY-pd.y;
  if(!dragging){if(!getSelection().isCollapsed||pd.sel||Math.abs(dx)<10||Math.abs(dx)<Math.abs(dy)||e.timeStamp-pd.t>450)return;dragging=true;flow.classList.add('drag');getSelection().removeAllRanges();try{view.setPointerCapture(e.pointerId)}catch(x){}}
  const out=dx>0?page===0:page===pages-1;view.scrollLeft=page*W-(out?dx*.3:dx)});
const up=e=>{if(!pd||!e.isPrimary)return;const p=pd,dx=e.clientX-p.x,dt=e.timeStamp-p.t;pd=null;
  if(dragging){dragging=false;getSelection().removeAllRanges();setTimeout(()=>flow.classList.remove('drag'),50);if(e.type==='pointerup'&&(Math.abs(dx)>W*.18||Math.abs(dx)/dt>.35)){const d=dx<0?1:-1;return void turn(d)}return slide()}
  if(e.type!=='pointerup'||dt>400||Math.hypot(dx,e.clientY-p.y)>10)return;
  if(p.sel||!getSelection().isCollapsed){getSelection().removeAllRanges();return}
  const a=e.target.closest&&e.target.closest('a');if(a){if(a.dataset.go){const [x,y]=a.dataset.go.split(':');jump({s:+x,o:+y})}return}
  if($('rd').classList.contains('menu'))return menu(false);
  const f=(e.clientX-view.getBoundingClientRect().left)/view.clientWidth,v=(e.clientY)/innerHeight;
  if(v<.12)menu(true);else if(f<.28)turn(-1);else if(f>.42)turn(1);else menu(true)};
view.addEventListener('pointerup',up);view.addEventListener('pointercancel',up);
$('head').onclick=()=>menu(true);
view.addEventListener('dragstart',e=>e.preventDefault());
function menu(on){$('rd').classList.toggle('menu',on);$('top').inert=$('bot').inert=!on}
let wheel=0;view.addEventListener('wheel',e=>{const d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY,n=Date.now();if(Math.abs(d)<12||n-wheel<450)return;wheel=n;turn(d>0?1:-1)},{passive:true});
addEventListener('keydown',e=>{if(!B||dlg.open||e.target.tagName==='INPUT'||e.metaKey||e.ctrlKey||e.altKey)return;
  if(e.key==='ArrowRight'||e.key==='PageDown'||e.key===' '&&e.target.tagName!=='BUTTON'){e.preventDefault();turn(1)}else if(e.key==='ArrowLeft'||e.key==='PageUp'){e.preventDefault();turn(-1)}else if(e.key==='Escape')menu(!$('rd').classList.contains('menu'))});
const unbefore=n=>{let i=0;while(i<B.lens.length-1&&n>=B.lens[i])n-=B.lens[i++];return {s:i,o:Math.min(Math.round(n),Math.max(0,B.lens[i]-1))}};
$('seek').oninput=()=>{const q=unbefore($('seek').value/1000*B.total),c=chap(q);$('sl').innerHTML=`<span>${esc(c?c.t:'')}</span><span>${pct(B,q)}%</span>`};
$('seek').onchange=async()=>{await jump(unbefore($('seek').value/1000*B.total));menu(true)};
$('home').onclick=()=>{sync();library()};
let rz;new ResizeObserver(()=>{if(!B||s<0||$('rd').hidden)return;clearTimeout(rz);rz=setTimeout(()=>{if(B&&!anim)layout()},60)}).observe(view);

/* highlights */
const HL=self.Highlight&&CSS.highlights;let sel=null,selT,hits=null;
function paint(){if(!HL)return;const L=Object.values(rec(B.id).hl).filter(h=>!h.del&&h.s===s).map(h=>rangeOf(h.o,h.e));CSS.highlights.set('hl',new Highlight(...L));
  if(hits&&hits.s===s)CSS.highlights.set('find',new Highlight(rangeOf(hits.o,hits.e)));else CSS.highlights.delete('find')}
const clearFind=()=>{if(hits){hits=null;if(HL)CSS.highlights.delete('find')}};
document.addEventListener('selectionchange',()=>{if(!B||!HL)return;const q=getSelection();clearTimeout(selT);
  if(q.isCollapsed||!q.rangeCount||!flow.contains(q.getRangeAt(0).commonAncestorContainer)){selT=setTimeout(()=>{sel=null;$('mark').hidden=true},300);return}
  const r=q.getRangeAt(0),x=document.createRange();x.setStart(flow,0);x.setEnd(r.startContainer,r.startOffset);const a=x.toString().length,b=a+r.toString().length;if(b<=a)return;
  sel={s,o:a,e:b};sel.hit=Object.entries(rec(B.id).hl).filter(([,h])=>!h.del&&h.s===s&&h.o<b&&h.e>a);$('mark').textContent=sel.hit.length?'Remove highlight':'Highlight';$('mark').hidden=false});
$('mark').addEventListener('pointerdown',e=>e.preventDefault());
$('mark').onclick=()=>{if(!sel)return;const H=rec(B.id).hl,t=Date.now();if(sel.hit.length)for(const [k,h] of sel.hit)H[k]={...h,del:1,t};else H[sel.s+':'+sel.o+':'+sel.e]={s:sel.s,o:sel.o,e:sel.e,t};sel=null;$('mark').hidden=true;getSelection().removeAllRanges();save();paint()};

/* sheets */
const dlg=$('dlg');function sheet(h,full){dlg.className=full?'full':'';dlg.innerHTML=h;if(!dlg.open)dlg.showModal();dlg.scrollTop=0}
dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()});
const seg=(k,L)=>`<div class="seg" data-k="${k}">${L.map(([v,t,l])=>`<button data-v="${v}" aria-pressed="${String(set[k])===String(v)}"${l?` aria-label="${l}"`:''}>${t}</button>`).join('')}</div>`;
const lines=g=>`<svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" stroke-width="1.6"><path d="${[0,1,2].map(i=>`M2 ${10+(i-1)*g}h16`).join('')}"/></svg>`,marg=m=>`<svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" stroke-width="1.6"><path d="${[4,8,12,16].map(y=>`M${m} ${y}H${20-m}`).join('')}"/></svg>`;
$('baa').onclick=()=>{menu(false);aa()};
function aa(){sheet(`<div class="in"><div class="row"><span>Size</span><div class="seg"><button id="fm" aria-label="Smaller text" style="font-size:14px">A</button><button id="fp" aria-label="Larger text" style="font-size:22px">A</button></div></div>
  <div class="ff">${FF.map((f,i)=>`<button data-f="${i}" aria-pressed="${set.ff===i}" style='font-family:${f[1]}'>${f[0]}</button>`).join('')}</div>
  <div class="row"><span>Theme</span><div class="seg th" data-k="t">${[['auto','Auto','linear-gradient(90deg,#fbfaf6 50%,#000 50%)','transparent'],['white','White','#fbfaf6','#1d1c1a'],['sepia','Sepia','#f3e8d2','#3c2f1f'],['grey','Grey','#38393b','#dcdad5'],['black','Black','#000','#b8b5ae']].map(t=>`<button data-v="${t[0]}" aria-label="${t[1]}" aria-pressed="${set.t===t[0]}" style="background:${t[2]};color:${t[3]};width:44px">A</button>`).join('')}</div></div>
  <div class="row"><span>Spacing</span>${seg('lh',[[0,lines(4),'Tight'],[1,lines(5.5),'Normal'],[2,lines(7),'Loose']])}</div>
  <div class="row"><span>Margins</span>${seg('mg',[[0,marg(1),'Narrow'],[1,marg(3.5),'Normal'],[2,marg(6),'Wide']])}</div>
  <div class="row"><span>Justified</span>${seg('j',[[true,'On'],[false,'Off']])}</div></div>`);
  const ch=()=>{LS('rd-set',set);theme();const y=dlg.scrollTop;layout();aa();dlg.scrollTop=y};
  $('fm').onclick=()=>{set.fs=Math.max(13,set.fs-1);ch()};$('fp').onclick=()=>{set.fs=Math.min(40,set.fs+1);ch()};
  dlg.querySelectorAll('[data-f]').forEach(b=>b.onclick=()=>{set.ff=+b.dataset.f;ch()});
  dlg.querySelectorAll('[data-k] button').forEach(b=>b.onclick=()=>{const v=b.dataset.v,k=b.parentNode.dataset.k;set[k]=k==='t'?v:JSON.parse(v);ch()})}
let tab=0;$('btoc').onclick=()=>{menu(false);toc()};
function toc(){const R=rec(B.id),T=(q,n)=>D.sections[q.s].text.slice(q.o,q.e||q.o+90).replace(/\s+/g,' ').trim().slice(0,n),now=chap({s,o}),live=k=>Object.entries(R[k]).filter(([,x])=>!x.del&&D.sections[x.s]).sort((a,b)=>a[1].s-b[1].s||a[1].o-b[1].o);
  const row=(q,t,cls,k)=>`<div class="li ${cls}"><button data-go="${q.s}:${q.o}"><span>${esc(t)}</span><small>${pct(B,q)}%</small></button>${k?`<button class="ic" data-x="${esc(k)}" aria-label="Remove">${X}</button>`:''}</div>`;
  const key=tab===1?'bm':'hl',L=tab?live(key):[];
  sheet(`<div class="tabs">${['Contents','Bookmarks','Highlights'].map((t,i)=>`<button aria-pressed="${tab===i}">${t}</button>`).join('')}</div>`+(tab?L.map(([k,q])=>row(q,T(q,tab===1?90:400),'t',k)).join('')||`<p class="none">${tab===1?'No bookmarks yet.':'Select text to highlight it.'}</p>`:B.toc.map(c=>row(c,c.t,c===now?'now':'')).join('')||'<p class="none">No contents in this book.</p>'));
  dlg.querySelectorAll('.tabs button').forEach((b,i)=>b.onclick=()=>{tab=i;toc()});wire();
  dlg.querySelectorAll('[data-x]').forEach(b=>b.onclick=()=>{R[key][b.dataset.x]={...R[key][b.dataset.x],del:1,t:Date.now()};save();paint();show();toc()});
  const n=dlg.querySelector('.now');if(n)n.scrollIntoView({block:'center'})}
const wire=()=>dlg.querySelectorAll('[data-go]').forEach(b=>b.onclick=async()=>{const [x,y,e]=b.dataset.go.split(':').map(Number);dlg.close();await jump({s:x,o:y});if(e){hits={s:x,o:y,e};paint()}});
let lastQ='';$('bfind').onclick=()=>{menu(false);sheet(`<div class="tabs"><input class="fld" id="q" type="search" placeholder="Search" aria-label="Search this book" autocomplete="off" autocorrect="off" enterkeyhint="search"><button class="gh" id="qx">Close</button></div><div id="qr"></div>`,true);$('qx').onclick=()=>dlg.close();
  const q=$('q');q.value=lastQ;const norm=x=>x.replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/\s/g,' ').replace(/[A-ZÀ-Þ]/g,c=>c.toLowerCase());
  const f=()=>{lastQ=q.value;const w=norm(q.value.trim()),out=[];if(w.length>1)for(let i=0;i<D.sections.length&&out.length<200;i++){const S=D.sections[i],T=S.norm||(S.norm=norm(S.text));let k=-1;while((k=T.indexOf(w,k+1))>=0&&out.length<200)out.push([i,k])}
    $('qr').innerHTML=out.map(([i,k])=>{const T=D.sections[i].text,a=Math.max(0,k-35),e=k+w.length;return `<div class="li t"><button data-go="${i}:${k}:${e}"><span>${a?'…':''}${esc(T.slice(a,k))}<mark>${esc(T.slice(k,e))}</mark>${esc(T.slice(e,e+50))}…</span><small>${pct(B,{s:i,o:k})}%</small></button></div>`}).join('')||(w.length>1?'<p class="none">No matches.</p>':'');wire()};
  let t;q.oninput=()=>{clearTimeout(t);t=setTimeout(f,150)};q.onkeydown=e=>{if(e.key==='Enter')q.blur()};f();q.focus();q.select()};

/* keep the screen on while reading */
let wl=null;async function wake(on){try{if(on&&B&&!document.hidden&&navigator.wakeLock){if(!wl||wl.released)wl=await navigator.wakeLock.request('screen')}else if(wl){await wl.release();wl=null}}catch(e){}}

/* ---- sync (optional): places, bookmarks and highlight positions in one secret Gist; never any book text ---- */
const FILE='reader-progress.json',cfg=()=>LS('rd-sync')||{};
async function gh(p,q={},c=cfg()){const r=await fetch('https://api.github.com'+p,{...q,cache:'no-store',headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+c.token}});if(!r.ok)throw Object.assign(new Error('GitHub '+r.status),{code:r.status});return r.json()}
const newer=(a,b)=>!a?b:!b?a:(b.t||0)>(a.t||0)?b:a;
function merge(a,b){const r={books:{}};for(const id of new Set([...Object.keys(a.books||{}),...Object.keys(b.books||{})])){const x=(a.books||{})[id]||{},y=(b.books||{})[id]||{},m={title:x.title||y.title,pos:newer(x.pos,y.pos)||null};
  for(const k of ['bm','hl']){m[k]={};for(const i of [...new Set([...Object.keys(x[k]||{}),...Object.keys(y[k]||{})])].sort())m[k][i]=newer((x[k]||{})[i],(y[k]||{})[i])}r.books[id]=m}return r}
const canon=x=>JSON.stringify(x,(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:1)):v);
let syT,busy=false,again=false;const syncSoon=()=>{if(!cfg().token)return;clearTimeout(syT);syT=setTimeout(sync,12000)};
async function sync(){if(!cfg().token||!navigator.onLine)return;if(busy){again=true;return}busy=true;clearTimeout(syT);let e_=null;
  try{let c=cfg();if(!c.id){for(let p=1;p<6&&!c.id;p++){const l=await gh('/gists?per_page=100&page='+p),g=l.find(x=>x.files[FILE]);if(g)c.id=g.id;if(l.length<100)break}
      if(!c.id)c.id=(await gh('/gists',{method:'POST',body:JSON.stringify({description:'Reader progress',public:false,files:{[FILE]:{content:'{"books":{}}'}}})})).id;LS('rd-sync',c)}
    const f=(await gh('/gists/'+c.id)).files[FILE];let rem={books:{}};if(f)rem=JSON.parse(f.truncated?await(await fetch(f.raw_url,{cache:'no-store'})).text():f.content);
    const m=merge(ST,rem),was=canon(ST);if(canon(m)!==canon(rem))await gh('/gists/'+c.id,{method:'PATCH',body:JSON.stringify({files:{[FILE]:{content:JSON.stringify(m)}}})});
    if(canon(m)!==was){ST=merge(ST,m);LS('rd-state',ST);
      if(B){const p=rec(B.id).pos;paint();show();if(p&&(p.s!==s||p.o!==o)&&p.s<B.lens.length&&pct(B,p)!==undefined)chip(`Go to ${pct(B,p)}% (other device)`,async()=>{hideBack();await go(p)})}else library()}}
  catch(e){e_=e;console.warn('sync',e.message)}busy=false;if(again){again=false;syncSoon()}return e_}
$('more').onclick=()=>{const on=!!cfg().token;sheet(`<div class="in"><h2>Sync between devices</h2><p>${on?'On. Replace the token or turn it off below.':'Paste a GitHub token with only the "gist" permission, once on each device.'}</p><input class="fld" id="tk" type="password" placeholder="GitHub token" aria-label="GitHub token" autocomplete="off"><p id="tm" role="status" style="margin-top:10px"></p><div class="act"><button class="go" id="ts">${on?'Replace':'Turn on'}</button>${on?'<button class="gh" id="to">Turn off</button>':''}</div></div>`);
  $('ts').onclick=async()=>{const token=$('tk').value.trim();if(!token)return;const old=cfg();LS('rd-sync',{token});$('tm').textContent='Checking…';const e=await sync();if(e){LS('rd-sync',old);$('tm').textContent=e.code===401?'GitHub rejected that token.':e.code===403||e.code===404?'That token can\'t use Gists.':'Couldn\'t reach GitHub.'}else dlg.close()};
  if(on)$('to').onclick=()=>{LS('rd-sync',{});dlg.close()}};
document.addEventListener('visibilitychange',()=>{turnAt=0;wake(!document.hidden);sync()});addEventListener('online',()=>{sync();fromLink()});

(async()=>{const last=LS('rd-open');if(last)await open_(last);else await library();sync();fromLink();
  // updates: check on return to the app; once a new version is in, load it the next time the app comes back (the place is saved)
  if('serviceWorker' in navigator){const had=!!navigator.serviceWorker.controller;let fresh=false;navigator.serviceWorker.addEventListener('controllerchange',()=>{fresh=had});
    const reg=await navigator.serviceWorker.register('sw.js').catch(()=>null);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)return;if(fresh)location.reload();else if(reg)reg.update().catch(()=>{})})}})();
