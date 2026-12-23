// EPUB → a plain book object: sanitised section HTML, plain text (offsets match the rendered DOM), contents, print pages, images.
'use strict';
const EPUB=(()=>{
const err=m=>Object.assign(new Error(m),{user:true});
async function unzip(buf){
  const d=new DataView(buf),u=new Uint8Array(buf),files={};let e=u.length-22;
  while(e>=0&&d.getUint32(e,true)!==0x06054b50)e--;
  if(e<0)throw err('That file isn\'t an EPUB.');
  let p=d.getUint32(e+16,true),n=d.getUint16(e+10,true),sum=0;
  while(n--){
    const m=d.getUint16(p+10,true),cs=d.getUint32(p+20,true),us=d.getUint32(p+24,true),nl=d.getUint16(p+28,true),xl=d.getUint16(p+30,true),cl=d.getUint16(p+32,true),lo=d.getUint32(p+42,true);
    sum+=us;files[new TextDecoder().decode(u.subarray(p+46,p+46+nl))]={m,cs,lo};p+=46+nl+xl+cl}
  if(sum>4e8)throw err('That book is too big.');
  const bytes=async f=>{const x=files[f];if(!x)return null;
    const s=x.lo+30+d.getUint16(x.lo+26,true)+d.getUint16(x.lo+28,true),raw=u.slice(s,s+x.cs);
    if(!x.m)return raw;
    return new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())};
  return {files,bytes,text:async f=>{const b=await bytes(f);return b&&new TextDecoder().decode(b)}}}
const xml=s=>new DOMParser().parseFromString(s,'application/xml');
const tag=(d,n)=>[...d.getElementsByTagNameNS('*',n)];
function page(s){let d=new DOMParser().parseFromString(s,'application/xhtml+xml');
  if(d.getElementsByTagName('parsererror').length)d=new DOMParser().parseFromString(s.replace(/<(title|script|style|a|span|div|p|i|b|em)\b([^>]*)\/>/gi,'<$1$2></$1>'),'text/html');
  return d}
const join=(base,h)=>{const o=base.split('/').slice(0,-1);h=h.split('#')[0];try{h=decodeURIComponent(h)}catch(e){}
  for(const x of h.split('/'))x==='..'?o.pop():x!=='.'&&x&&o.push(x);return o.join('/')};
const OK=new Set('p div span h1 h2 h3 h4 h5 h6 em i b strong small sub sup br hr blockquote ul ol li dl dt dd table thead tbody tr td th caption figure figcaption pre code u s del ins cite q section article aside'.split(' '));
const DROP=new Set('script style head title link meta template iframe object embed audio video form input button textarea select nav'.split(' '));
const MIME={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',svg:'image/svg+xml'};
// from the publisher's CSS keep only alignment, emphasis and hidden text; the reader's own settings do the rest
function hints(st){const h=[],g=k=>st.getPropertyValue(k);
  const a=g('text-align');if(a)h.push(['a',a==='center'?'c':a==='right'||a==='end'?'r':'']);
  const i=g('font-style');if(i)h.push(['i',i==='italic'||i==='oblique'?'i':i==='normal'?'ni':'']);
  const w=g('font-weight');if(w)h.push(['w',w==='bold'||+w>=600?'w':'']);
  const c=g('font-variant-caps')||g('font-variant');if(c)h.push(['k',/all-small/.test(c)?'kk':/small/.test(c)?'k':'']);
  const t=g('text-transform');if(t)h.push(['u',t==='uppercase'?'u':'']);
  const d=g('display');if(d)h.push(['x',d==='none'?'x':'']);return h}
async function parse(buf){
  const z=await unzip(buf),con=await z.text('META-INF/container.xml');if(!con)throw err('That file isn\'t an EPUB.');
  const enc=await z.text('META-INF/encryption.xml');
  if(enc&&tag(xml(enc),'EncryptionMethod').some(m=>!/obfuscation|RC$/.test(m.getAttribute('Algorithm')||'')))throw err('That book is copy-protected, so it can\'t be opened here.');
  const opfP=tag(xml(con),'rootfile')[0].getAttribute('full-path'),opf=xml(await z.text(opfP));
  const t=n=>(tag(opf,n)[0]||{}).textContent||'';
  const man={};for(const i of tag(opf,'item'))man[i.getAttribute('id')]={p:join(opfP,i.getAttribute('href')),t:i.getAttribute('media-type')||'',r:i.getAttribute('properties')||''};
  const items=Object.values(man),book={title:t('title').trim()||'Untitled',author:tag(opf,'creator').map(x=>x.textContent.trim()).join(', '),lang:t('language').trim()||'en',sections:[],toc:[],pages:[],images:{},cover:''};
  const cm=tag(opf,'meta').find(m=>m.getAttribute('name')==='cover');
  const cv=items.find(i=>/cover-image/.test(i.r))||(cm&&man[cm.getAttribute('content')]);
  const sheets={},sheet=async p=>{if(!(p in sheets)){sheets[p]=null;const c=await z.text(p);if(c)try{const s=new CSSStyleSheet();s.replaceSync(c.replace(/@import[^;]+;/g,''));sheets[p]=[...s.cssRules].filter(r=>r.selectorText).map(r=>[r.selectorText,hints(r.style)]).filter(r=>r[1].length)}catch(e){}}return sheets[p]||[]};
  const image=async p=>{if(p in book.images)return true;const b=await z.bytes(p);if(!b)return false;book.images[p]={type:MIME[p.split('.').pop().toLowerCase()]||'image/jpeg',data:b.buffer};return true};
  if(cv&&/^image/.test(cv.t)&&await image(cv.p))book.cover=cv.p;
  const at={},first={};let pend=[];   // at: "path#id" → [section, offset]; first: path → section
  for(const ref of tag(opf,'itemref')){
    const it=man[ref.getAttribute('idref')];if(!it||ref.getAttribute('linear')==='no'&&/nav/.test(it.r)||!/html/.test(it.t))continue;
    const src=await z.text(it.p);if(!src)continue;
    const d=page(src),body=d.body||tag(d,'body')[0];if(!body)continue;
    const H=new Map();
    for(const l of tag(d,'link'))if(/stylesheet/.test(l.getAttribute('rel')||''))for(const [sel,h] of await sheet(join(it.p,l.getAttribute('href')||''))){let els;try{els=d.querySelectorAll(sel)}catch(e){continue}for(const e of els){const m=H.get(e)||{};for(const [k,v] of h)m[k]=v;H.set(e,m)}}
    const out=document.implementation.createHTMLDocument(''),root=out.body,imgs=[];let off=0;const marks=[],pgs=[];
    const walk=(from,to)=>{for(const n of from.childNodes){
      if(n.nodeType===3||n.nodeType===4){const s=n.data;off+=s.length;to.append(s);continue}
      if(n.nodeType!==1)continue;
      const name=n.localName.toLowerCase();if(DROP.has(name))continue;
      const id=n.getAttribute('id')||(name==='a'&&n.getAttribute('name'));if(id)marks.push([id,off]);
      const ty=(n.getAttribute('epub:type')||n.getAttributeNS('http://www.idpf.org/2007/ops','type')||'')+' '+(n.getAttribute('role')||'');
      if(/pagebreak/.test(ty)){const lb=n.getAttribute('title')||n.getAttribute('aria-label')||n.textContent;const m=/([0-9]+|[ivxlc]+)\W*$/i.exec(lb.trim());if(m)pgs.push([off,m[1]]);continue}
      const h={...H.get(n)};if(n.getAttribute('style')&&n.style)for(const [k,v] of hints(n.style))h[k]=v;
      if(h.x)continue;
      if(name==='img'||name==='image'){const s=n.getAttribute('src')||n.getAttribute('href')||n.getAttributeNS('http://www.w3.org/1999/xlink','href');if(s&&!/^\w+:/.test(s)){const e=out.createElement('img');e.dataset.src=join(it.p,s);e.alt=n.getAttribute('alt')||'';imgs.push(e);to.append(e)}continue}
      let e=to;
      if(name==='a'){const hr=n.getAttribute('href')||'';if(hr){e=out.createElement('a');if(/^https?:/i.test(hr)){e.href=hr;e.target='_blank';e.rel='noopener noreferrer'}else if(!/^\w+:/.test(hr)){const f=hr.split('#')[1];e.dataset.to=(hr[0]==='#'?it.p:join(it.p,hr))+(f?'#'+f:'')}}}
      else if(name==='center'){e=out.createElement('div');h.a='c'}
      else if(OK.has(name)){e=out.createElement(name);for(const k of ['colspan','rowspan','start'])if(/^\d+$/.test(n.getAttribute(k)||''))e.setAttribute(k,n.getAttribute(k))}
      if(e!==to){const c=Object.values(h).filter(Boolean).join(' ');if(c)e.className=c;to.append(e)}
      walk(n,e)}};
    walk(body,root);
    for(const e of imgs)if(!await image(e.dataset.src))e.remove();
    const html=root.innerHTML,tp=document.createElement('template');tp.innerHTML=html;const text=tp.content.textContent,s=book.sections.length;
    if(!(it.p in first))first[it.p]=s;
    if(!text.trim()&&!root.querySelector('img')){pend.push(...pgs.map(x=>x[1]));for(const [id] of marks)at[it.p+'#'+id]=[s,0];continue}   // blank page: skip, but keep its page number and anchors
    for(const l of pend)book.pages.push([s,0,l]);pend=[];
    for(const [o,l] of pgs)book.pages.push([s,o,l]);
    for(const [id,o] of marks)at[it.p+'#'+id]=[s,o];
    book.sections.push({html,text,len:text.length})}
  if(!book.sections.length)throw err('No text found in that book.');
  const lim=p=>p&&p[0]<book.sections.length?p:null;
  const find=h=>lim(at[h])||lim(h.split('#')[0] in first?[first[h.split('#')[0]],0]:null);
  for(const s of book.sections)s.html=s.html.replace(/ data-to="([^"]*)"/g,(m,h)=>{const q=document.createElement('textarea');q.innerHTML=h;const p=find(q.value);return p?` data-go="${p[0]}:${p[1]}"`:''});
  const nav=items.find(i=>/\bnav\b/.test(i.r)),ncx=items.find(i=>/ncx/.test(i.t));
  const add=(label,p,h,l)=>{const q=h&&find(join(p,h)+(h.includes('#')?'#'+h.split('#')[1]:''));label=label.replace(/\s+/g,' ').trim();if(q&&label)book.toc.push({t:label,s:q[0],o:q[1],l})};
  if(nav){const d=page(await z.text(nav.p)),ns=tag(d,'nav'),ty=n=>n.getAttribute('epub:type')||n.getAttributeNS('http://www.idpf.org/2007/ops','type')||'',n=ns.find(n=>/\btoc\b/.test(ty(n)))||ns[0];
    if(n)for(const a of tag(n,'a')){let l=0,x=a;while((x=x.parentNode)&&x!==n)if(x.localName==='ol')l++;add(a.textContent,nav.p,a.getAttribute('href'),Math.max(0,l-1))}}
  if(!book.toc.length&&ncx)for(const p of tag(xml(await z.text(ncx.p)),'navPoint')){let l=0,x=p;while((x=x.parentNode)&&x.localName==='navPoint')l++;add(tag(p,'text')[0].textContent,ncx.p,tag(p,'content')[0].getAttribute('src'),l)}
  book.toc=book.toc.filter((x,i,a)=>!i||x.s!==a[i-1].s||x.o!==a[i-1].o);
  return book}
return {parse}})();
