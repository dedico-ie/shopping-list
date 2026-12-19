{
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl=u=>typeof u==='string'&&/^https:\/\//i.test(u)?u:'';
const eur=n=>'€'+(Number(n)||0).toFixed(2);
const parsePrice=p=>{const m=String(p??'').replace(',','.').match(/\d+(\.\d+)?/);return m?Number(m[0]):null};
const local={get(){try{return JSON.parse(localStorage.getItem('dunnesList')||'[]')}catch{return[]}},set(a){try{localStorage.setItem('dunnesList',JSON.stringify(a))}catch{}}};

// shared = list saved on the server for everyone; otherwise this device only
let shared=false,items=new Map(),loaded=false,lastRemoved=null,toastT,searchOn=false,ctl=null;
let inFlight=0,gen=0,lastJson='';

// ---- server ----
async function api(path,opts={}){
  const r=await fetch(path,{...opts,headers:{'Content-Type':'application/json',...(opts.headers||{})}});
  if(!r.ok){const e=new Error((await r.json().catch(()=>({}))).error||('HTTP '+r.status));e.status=r.status;throw e}
  return r.status===204?null:r.json();
}
async function write(fn){
  gen++;inFlight++;
  try{await fn();status('Shared list · saved')}
  catch(e){status('Could not save, will retry when you\u2019re back online')}
  finally{inFlight--}
}

function sorted(){return [...items.values()].sort((a,b)=>(a.done-b.done)||((a.ts||0)-(b.ts||0)))}
function stats(){
  const all=[...items.values()];
  $('sCount').textContent=all.length;
  $('sLeft').textContent=all.filter(i=>!i.done).length;
  $('sTotal').textContent=eur(all.reduce((s,i)=>s+(i.price||0)*(i.qty||1),0));
}
const pending=new Set();
function rowHtml(i){
  const u=safeUrl(i.url);
  const price=i.price!=null?`<span>${eur(i.price)} each</span>`:pending.has(i.id)?'<span>Looking up price…</span>':searchOn?'<button class="rm fp" type="button">Find price</button>':'';
  return `<li class="it${i.done?' done':''}" data-id="${esc(i.id)}">
<input class="tick" type="checkbox" ${i.done?'checked':''} aria-label="Got ${esc(i.name)}">
<div><div class="nm">${esc(i.name)}</div><div class="meta">${price}${u?`<a href="${esc(u)}" target="_blank" rel="noopener">View on Dunnes</a>`:''}</div></div>
<div class="side"><div class="qty"><button type="button" data-d="-1" aria-label="Fewer ${esc(i.name)}">−</button><output>${i.qty||1}</output><button type="button" data-d="1" aria-label="More ${esc(i.name)}">+</button></div><button class="rm" type="button">Remove</button></div>
<textarea class="note" rows="1" placeholder="Add a note (size, colour, who it's for…)" aria-label="Note for ${esc(i.name)}">${esc(i.note||'')}</textarea>
</li>`;
}
function render(){
  const list=$('list'),arr=sorted();
  const focused=document.activeElement;
  const fid=focused?.closest?.('.it')?.dataset.id;
  const sameRows=arr.length===list.children.length&&arr.every((i,k)=>list.children[k].dataset.id===i.id);
  if(fid&&focused.classList.contains('note')&&sameRows){
    // patch rows in place so the note being typed in keeps focus
    for(const i of arr){const li=list.querySelector(`[data-id="${CSS.escape(i.id)}"]`);if(!li)continue;li.classList.toggle('done',!!i.done);li.querySelector('.tick').checked=!!i.done;li.querySelector('output').textContent=i.qty||1;const n=li.querySelector('.note');if(n!==focused&&n.value!==(i.note||''))n.value=i.note||''}
  }else{
    list.innerHTML=arr.map(rowHtml).join('');
    if(fid){const li=list.querySelector(`[data-id="${CSS.escape(fid)}"]`);const sel=focused.classList.contains('tick')?'.tick':focused.dataset?.d?`[data-d="${focused.dataset.d}"]`:null;if(li&&sel)li.querySelector(sel)?.focus()}
  }
  $('empty').hidden=arr.length>0||!loaded;
  stats();
}

function save(i){
  items.set(i.id,i);render();
  if(shared)write(()=>api('/api/items?id='+encodeURIComponent(i.id),{method:'PUT',body:JSON.stringify(i)}));
  else local.set([...items.values()]);
}
function del(id){
  const i=items.get(id);items.delete(id);render();
  if(shared)write(()=>api('/api/items?id='+encodeURIComponent(id),{method:'DELETE'}));
  else local.set([...items.values()]);
  return i;
}
function status(s){$('status').textContent=s}
function toast(msg,undo=false){$('tmsg').textContent=msg;$('undo').hidden=!undo;$('toast').style.display='flex';clearTimeout(toastT);toastT=setTimeout(()=>$('toast').style.display='none',6000)}

function addItem({name,price,url}){
  name=String(name||'').trim();if(!name)return;
  const existing=[...items.values()].find(i=>i.name.toLowerCase()===name.toLowerCase()&&(i.url||'')===(safeUrl(url)||''));
  if(existing){const q=(existing.qty||1)+1;save({...existing,qty:q});toast(`${name}: quantity now ${q}`);return}
  const id='i'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
  const it={id,name,price:parsePrice(price),url:safeUrl(url)||'',qty:1,note:'',done:false,ts:Date.now()};
  save(it);toast(`Added ${name}`);
  if(it.price==null&&searchOn)lookupItem(id);
}

// ---- list events ----
$('list').addEventListener('click',e=>{
  const li=e.target.closest('.it');if(!li)return;const i=items.get(li.dataset.id);if(!i)return;
  const b=e.target.closest('button');
  if(b?.classList.contains('fp')){lookupItem(i.id);return}
  if(b?.dataset.d){const q=Math.max(1,(i.qty||1)+Number(b.dataset.d));if(q!==i.qty)save({...i,qty:q})}
  else if(b?.classList.contains('rm')){lastRemoved=del(i.id);toast(`Removed ${i.name}`,true)}
});
$('list').addEventListener('change',e=>{
  const li=e.target.closest('.it');if(!li)return;const i=items.get(li.dataset.id);if(!i)return;
  if(e.target.classList.contains('tick'))save({...i,done:e.target.checked});
});
const noteTimers={};
$('list').addEventListener('input',e=>{
  if(!e.target.classList.contains('note'))return;
  const id=e.target.closest('.it').dataset.id,val=e.target.value;
  clearTimeout(noteTimers[id]);
  noteTimers[id]=setTimeout(()=>{const i=items.get(id);if(i&&i.note!==val)save({...i,note:val})},600);
});
$('list').addEventListener('focusout',e=>{
  if(!e.target.classList?.contains('note'))return;
  const id=e.target.closest('.it')?.dataset.id,i=items.get(id);
  clearTimeout(noteTimers[id]);
  if(i&&i.note!==e.target.value)save({...i,note:e.target.value});
});
$('undo').addEventListener('click',()=>{if(lastRemoved){save(lastRemoved);lastRemoved=null}$('toast').style.display='none'});

$('mform').addEventListener('submit',e=>{
  e.preventDefault();
  addItem({name:$('mName').value,price:$('mPrice').value,url:$('mUrl').value});
  $('mform').reset();$('mName').focus();
});

$('copy').addEventListener('click',async()=>{
  const txt='Dunnes Christmas list\n'+sorted().map(i=>`${i.done?'[x]':'[ ]'} ${i.qty||1} x ${i.name}${i.price!=null?' ('+eur(i.price)+')':''}${i.note?' — '+i.note:''}${i.url?'\n    '+i.url:''}`).join('\n');
  try{await navigator.clipboard.writeText(txt);toast('List copied')}catch{status('Copy was blocked by the browser')}
});

// ---- price lookup (only when Claude search is switched on) ----
async function lookupItem(id){
  const i=items.get(id);if(!i||pending.has(id)||!searchOn)return;
  pending.add(id);render();
  let f=null;
  try{const r=await api('/api/search',{method:'POST',body:JSON.stringify({name:i.name,url:i.url})});if(r?.price!=null)f=r}catch{}
  pending.delete(id);
  const cur=items.get(id);
  if(cur&&f&&cur.price==null)save({...cur,price:f.price,url:cur.url||safeUrl(f.url)});
  else{render();if(!f)toast(`Couldn't find a price for ${i.name}`)}
}

// ---- search ----
function googleLink(q){return 'https://www.google.com/search?q='+encodeURIComponent('site:dunnesstores.com OR site:dunnesstoresgrocery.com '+q)}
function showResults(arr,q){
  const r=$('results');
  if(!arr.length){r.innerHTML=`<p class="hint">Nothing found for “${esc(q)}”. <a href="${esc(googleLink(q))}" target="_blank" rel="noopener">Try Dunnes on Google</a> or add it by hand below.</p>`;return}
  r.innerHTML=arr.map((p,k)=>{const u=safeUrl(p.url);return `<div class="res"><div class="nm">${esc(p.name)}</div>${p.price?`<div class="pr">${esc(p.price)}</div>`:''}<div class="ft">${u?`<a href="${esc(u)}" target="_blank" rel="noopener">View on Dunnes</a>`:'<span></span>'}<button class="pri" type="button" data-k="${k}">Add</button></div></div>`}).join('')+
  `<p class="hint" style="grid-column:1/-1">Not what you wanted? <a href="${esc(googleLink(q))}" target="_blank" rel="noopener">Search Dunnes on Google</a>.</p>`;
  r.onclick=e=>{const b=e.target.closest('button[data-k]');if(!b)return;addItem(arr[b.dataset.k]);b.textContent='Added';b.disabled=true};
}
$('sform').addEventListener('submit',async e=>{
  e.preventDefault();
  const q=$('q').value.trim();if(!q)return;
  if(!searchOn){
    window.open(googleLink(q),'_blank','noopener');
    $('results').innerHTML=`<p class="hint">Opened Dunnes results for “${esc(q)}” on Google in a new tab. <a href="${esc(googleLink(q))}" target="_blank" rel="noopener">Open again</a>. Found it? Add it by hand below.</p>`;
    $('manual').open=true;return;
  }
  ctl?.abort();ctl=new AbortController();
  $('sbtn').disabled=true;$('results').innerHTML='<p class="hint">Searching Dunnes… this can take up to a minute.</p>';
  try{
    const res=await api('/api/search',{method:'POST',body:JSON.stringify({q}),signal:ctl.signal});
    showResults(res.products||[],q);
  }catch(err){
    if(err?.name==='AbortError')return;
    const msg=err?.status===429?'Too many searches just now, try again later.':'Search didn\u2019t work this time.';
    $('results').innerHTML=`<p class="hint">${esc(msg)} <a href="${esc(googleLink(q))}" target="_blank" rel="noopener">Search Dunnes on Google</a> instead.</p>`;
  }finally{$('sbtn').disabled=false}
});

// ---- sync: poll the shared list so everyone sees changes ----
async function pull(){
  if(!shared||inFlight)return;
  const g=gen;
  try{
    const {items:arr}=await api('/api/items');
    if(g!==gen||inFlight)return; // a local change happened meanwhile; the next pull picks it up
    const json=JSON.stringify(arr.slice().sort((a,b)=>a.id<b.id?-1:1));
    status('Shared list · saved');
    if(json===lastJson)return;
    lastJson=json;items=new Map(arr.map(i=>[i.id,i]));render();
  }catch{status('Offline, changes will show when you\u2019re back')}
}

// ---- boot ----
render();
(async()=>{
  try{const r=await api('/api/search');searchOn=!!r.enabled}catch{}
  if(searchOn){$('shint').textContent='Searches dunnesstores.com and the Dunnes grocery site. Prices can be out of date, so check the link.';$('manual').open=false;render()}
})();
(async()=>{
  try{
    const {items:arr}=await api('/api/items');
    shared=true;loaded=true;
    // first time on a device that had a local-only list: move those items to the shared list
    const mine=local.get().filter(i=>i&&i.id&&!arr.some(x=>x.id===i.id));
    items=new Map(arr.map(i=>[i.id,i]));
    for(const i of mine)save(i);
    if(mine.length)local.set([]);
    status('Shared list · saved');render();
    setInterval(()=>{if(document.visibilityState==='visible')pull()},4000);
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')pull()});
  }catch{
    loaded=true;items=new Map(local.get().map(i=>[i.id,i]));
    status('Saved on this device only');render();
  }
})();
}
