{
const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rid=(n)=>{const a='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789',b=crypto.getRandomValues(new Uint8Array(n));return [...b].map(x=>a[x%a.length]).join('')};
const newItemId=()=>'i'+Date.now().toString(36)+rid(5);
const ls={get(k,d){try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};

let toastT,undoFn=null;
function toast(msg,undo){$('tmsg').textContent=msg;undoFn=undo||null;$('undo').hidden=!undo;$('toast').style.display='flex';clearTimeout(toastT);toastT=setTimeout(()=>$('toast').style.display='none',6000)}
$('undo').addEventListener('click',()=>{undoFn?.();undoFn=null;$('toast').style.display='none'});

async function api(path,opts={}){
  const r=await fetch(path,{...opts,headers:{'Content-Type':'application/json'}});
  if(!r.ok){const e=new Error((await r.json().catch(()=>({}))).error||('HTTP '+r.status));e.status=r.status;throw e}
  return r.status===204?null:r.json();
}

// Lists this device knows about: [{id,name,seen}]
const known={
  all(){return ls.get('myLists',[])},
  remember(id,name){const a=known.all().filter(l=>l.id!==id);a.unshift({id,name,seen:Date.now()});ls.set('myLists',a.slice(0,100))},
  forget(id){ls.set('myLists',known.all().filter(l=>l.id!==id))},
};

const m=location.pathname.match(/^\/l\/([A-Za-z0-9_-]{12,40})\/?$/);
if(m)openList(m[1]);else showHome();

// ---------------- home ----------------
function showHome(){
  $('home').hidden=false;document.title='Shopping lists';
  const draw=()=>{
    const a=known.all();
    $('noLists').hidden=a.length>0;
    $('lists').innerHTML=a.map(l=>`<li><a href="/l/${esc(l.id)}">${esc(l.name||'Untitled list')}</a><button class="link" type="button" data-forget="${esc(l.id)}" aria-label="Remove ${esc(l.name)} from this device">Remove</button></li>`).join('');
  };
  draw();
  $('lists').addEventListener('click',e=>{
    const id=e.target.closest('[data-forget]')?.dataset.forget;if(!id)return;
    const l=known.all().find(x=>x.id===id);known.forget(id);draw();
    toast(`Removed “${l?.name||'list'}” from this device`,()=>{known.remember(l.id,l.name);draw()});
  });
  $('newForm').addEventListener('submit',async e=>{
    e.preventDefault();
    const name=$('newName').value.trim()||'Shopping list',id=rid(16),btn=e.submitter;
    if(btn)btn.disabled=true;
    try{await api('/api/lists?id='+id,{method:'PUT',body:JSON.stringify({name})})}
    catch(err){if(err.status!==503){toast('Couldn\u2019t create the list. Check your connection and try again.');if(btn)btn.disabled=false;return}
      ls.set('local:'+id,{name,items:[]}); /* no database yet: keep it on this device */}
    known.remember(id,name);location.href='/l/'+id;
  });
}

// ---------------- one list ----------------
function openList(listId){
  let shared=true,name='',items=new Map(),loaded=false,inFlight=0,gen=0,lastJson='';
  $('back').hidden=false;$('listView').hidden=false;$('stats').hidden=false;
  $('title').textContent='Loading…';$('sub').textContent='';

  const sorted=()=>[...items.values()].sort((a,b)=>(a.done-b.done)||((a.ts||0)-(b.ts||0)));
  function setName(n){name=n||'Shopping list';$('title').textContent=name;document.title=name;known.remember(listId,name)}
  function saveLocal(){if(!shared)ls.set('local:'+listId,{name,items:[...items.values()]})}
  async function write(fn){
    gen++;inFlight++;
    try{await fn();status(shared?'Shared · saved':'Saved on this device only')}
    catch{status('Not saved yet, check your connection')}
    finally{inFlight--}
  }
  function status(s){$('status').textContent=s}

  function rowHtml(i){
    const n=esc(i.name);
    return `<li class="it${i.done?' done':''}" data-id="${esc(i.id)}">
<button class="grip" type="button" aria-label="Move ${n}. Drag, or use the up and down arrow keys" title="Drag to move">⋮⋮</button>
<input class="tick" type="checkbox" ${i.done?'checked':''} aria-label="Got ${n}">
<div class="nm">${n}</div>
<div class="side"><div class="qty"><button type="button" data-d="-1" aria-label="Fewer ${n}">−</button><output>${i.qty||1}</output><button type="button" data-d="1" aria-label="More ${n}">+</button></div>
${i.note?'':'<button class="link addnote" type="button">Note</button>'}<button class="link rm" type="button" aria-label="Remove ${n}">Remove</button></div>
${i.note?`<textarea class="note" rows="1" placeholder="Note" aria-label="Note for ${n}">${esc(i.note)}</textarea>`:''}
</li>`;
  }
  let dragging=null;
  function render(){
    if(dragging)return; // don't redraw under the user's finger; drop() redraws
    const list=$('items'),arr=sorted(),focused=document.activeElement;
    const fid=focused?.closest?.('.it')?.dataset.id;
    const sameRows=arr.length===list.children.length&&arr.every((i,k)=>list.children[k].dataset.id===i.id);
    if(fid&&focused.classList.contains('note')&&sameRows){
      // patch rows in place so the note being typed keeps focus
      for(const i of arr){const li=list.querySelector(`[data-id="${CSS.escape(i.id)}"]`);li.classList.toggle('done',!!i.done);li.querySelector('.tick').checked=!!i.done;li.querySelector('output').textContent=i.qty||1;const n=li.querySelector('.note');if(n&&n!==focused&&n.value!==(i.note||''))n.value=i.note||''}
    }else{
      list.innerHTML=arr.map(rowHtml).join('');
      if(fid){const li=list.querySelector(`[data-id="${CSS.escape(fid)}"]`);const sel=focused.classList.contains('tick')?'.tick':focused.classList.contains('grip')?'.grip':focused.dataset?.d?`[data-d="${focused.dataset.d}"]`:focused.classList.contains('note')?'.note':null;if(li&&sel)li.querySelector(sel)?.focus()}
    }
    $('noItems').hidden=arr.length>0||!loaded;
    $('clearDone').hidden=!arr.some(i=>i.done);
    $('sCount').textContent=arr.length;
    $('sLeft').textContent=arr.filter(i=>!i.done).length;
  }

  function save(arr){
    for(const i of arr)items.set(i.id,i);render();
    if(shared)write(()=>api('/api/items?list='+listId,{method:'POST',body:JSON.stringify({items:arr})}));else saveLocal();
  }
  function remove(ids){
    const gone=ids.map(id=>items.get(id)).filter(Boolean);
    for(const id of ids)items.delete(id);render();
    if(shared)write(()=>api(`/api/items?list=${listId}&ids=${ids.join(',')}`,{method:'DELETE'}));else saveLocal();
    return gone;
  }

  // "2 bread", "2x bread", "bread x2", "- milk", "[ ] eggs"
  function parseLine(line){
    let s=line.replace(/^\s*(?:[-*•·]|\[[ xX]?\]|\d+[.)](?=\s))\s*/,'').trim();
    let qty=1,r;
    if((r=s.match(/^(\d{1,3})\s*(?:x|×)?\s+(.+)$/i)))[qty,s]=[+r[1],r[2]];
    else if((r=s.match(/^(.+?)\s*(?:x|×)\s*(\d{1,3})$/i)))[s,qty]=[r[1],+r[2]];
    if(!s)return null;
    s=s[0].toUpperCase()+s.slice(1); // "bread" -> "Bread"
    return {name:s.slice(0,200),qty:Math.max(1,qty)};
  }
  function addMany(entries){
    const out=new Map(),byName=new Map([...items.values()].map(i=>[i.name.toLowerCase(),i])),bumped=new Set();
    let t=Date.now(),added=0;
    for(const {name,qty} of entries){
      const k=name.toLowerCase(),ex=out.get(k)||byName.get(k);
      if(ex){out.set(k,{...ex,qty:Math.min(999,(ex.qty||1)+qty),done:false});if(byName.has(k))bumped.add(k)}
      else{out.set(k,{id:newItemId(),name,qty,note:'',done:false,ts:t++});added++}
    }
    const arr=[...out.values()];
    if(!arr.length)return;
    for(let i=0;i<arr.length;i+=300)save(arr.slice(i,i+300));
    toast([added&&`Added ${added} item${added>1?'s':''}`,bumped.size&&`${bumped.size} already on the list, so the quantity went up`].filter(Boolean).join('. '));
  }

  // ---- reorder: drag the ⋮⋮ handle, or focus it and press up/down ----
  // Order is kept in each item's ts; a moved item gets a ts between its new neighbours.
  function placeAt(id,ids){
    const arr=ids.map(x=>items.get(x)).filter(Boolean),k=ids.indexOf(id),me=items.get(id);
    if(!me||k<0)return;
    const prev=arr[k-1],next=arr[k+1];
    const same=x=>x&&!!x.done===!!me.done; // ticked items always stay at the bottom
    const a=same(prev)?prev.ts:null,b=same(next)?next.ts:null;
    let ts=a!=null&&b!=null?(a+b)/2:a!=null?a+1000:b!=null?b-1000:me.ts;
    if((a!=null&&ts<=a)||(b!=null&&ts>=b)){ // no room left between them: renumber this group
      const group=arr.filter(same);save(group.map((x,j)=>({...x,ts:Date.now()+j})));return;
    }
    if(ts!==me.ts)save([{...me,ts}]);else render();
  }
  function rowAt(y,except){
    return [...$('items').children].find(li=>li!==except&&(r=>y<r.top+r.height/2)(li.getBoundingClientRect()));
  }
  $('items').addEventListener('pointerdown',e=>{
    const g=e.target.closest('.grip');if(!g||e.button>0)return;
    e.preventDefault();
    const li=g.closest('.it');dragging={li,id:li.dataset.id,pid:e.pointerId};
    g.setPointerCapture(e.pointerId);li.classList.add('drag');
  });
  $('items').addEventListener('pointermove',e=>{
    if(!dragging||e.pointerId!==dragging.pid)return;
    const list=$('items'),before=rowAt(e.clientY,dragging.li);
    if(before)list.insertBefore(dragging.li,before);else list.appendChild(dragging.li);
  });
  const drop=e=>{
    if(!dragging||e.pointerId!==dragging.pid)return;
    const {li,id}=dragging;dragging=null;li.classList.remove('drag');
    placeAt(id,[...$('items').children].map(x=>x.dataset.id));
  };
  $('items').addEventListener('pointerup',drop);
  $('items').addEventListener('pointercancel',drop);
  $('items').addEventListener('keydown',e=>{
    const g=e.target.closest('.grip');if(!g||(e.key!=='ArrowUp'&&e.key!=='ArrowDown'))return;
    e.preventDefault();
    const ids=sorted().map(x=>x.id),id=g.closest('.it').dataset.id,k=ids.indexOf(id),t=k+(e.key==='ArrowUp'?-1:1);
    if(t<0||t>=ids.length)return;
    ids.splice(k,1);ids.splice(t,0,id);placeAt(id,ids);
  });

  $('addForm').addEventListener('submit',e=>{
    e.preventDefault();const p=parseLine($('addName').value);if(p)addMany([p]);$('addName').value='';$('addName').focus();
  });
  $('bulkForm').addEventListener('submit',e=>{
    e.preventDefault();
    const entries=$('bulkText').value.split(/\r?\n/).map(parseLine).filter(Boolean);
    if(!entries.length){$('bulkText').focus();return}
    addMany(entries);$('bulkText').value='';$('bulk').open=false;
  });

  $('items').addEventListener('click',e=>{
    const li=e.target.closest('.it');if(!li)return;const i=items.get(li.dataset.id);if(!i)return;
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.d){const q=Math.min(999,Math.max(1,(i.qty||1)+Number(b.dataset.d)));if(q!==i.qty)save([{...i,qty:q}])}
    else if(b.classList.contains('rm')){const gone=remove([i.id]);toast(`Removed ${i.name}`,()=>save(gone))}
    else if(b.classList.contains('addnote')){b.remove();li.insertAdjacentHTML('beforeend',`<textarea class="note" rows="1" placeholder="Note (brand, size, who it's for…)" aria-label="Note for ${esc(i.name)}"></textarea>`);li.querySelector('.note').focus()}
  });
  $('items').addEventListener('change',e=>{
    const li=e.target.closest('.it'),i=li&&items.get(li.dataset.id);
    if(i&&e.target.classList.contains('tick'))save([{...i,done:e.target.checked}]);
  });
  const noteTimers={};
  $('items').addEventListener('input',e=>{
    if(!e.target.classList.contains('note'))return;
    const id=e.target.closest('.it').dataset.id,val=e.target.value;
    clearTimeout(noteTimers[id]);
    noteTimers[id]=setTimeout(()=>{const i=items.get(id);if(i&&i.note!==val){i.note=val;save([{...i}])}},600);
  });
  $('items').addEventListener('focusout',e=>{
    if(!e.target.classList?.contains('note'))return;
    const id=e.target.closest('.it')?.dataset.id,i=items.get(id);
    clearTimeout(noteTimers[id]);
    if(i&&i.note!==e.target.value)save([{...i,note:e.target.value}]);else if(i&&!i.note)setTimeout(render);
  });
  $('clearDone').addEventListener('click',()=>{
    const ids=[...items.values()].filter(i=>i.done).map(i=>i.id);if(!ids.length)return;
    const gone=remove(ids);toast(`Removed ${ids.length} ticked item${ids.length>1?'s':''}`,()=>save(gone));
  });

  $('share').addEventListener('click',async()=>{
    if(!shared){toast('Sharing isn\u2019t switched on yet. This list is only on this device.');return}
    const url=location.origin+'/l/'+listId;
    if(navigator.share){try{await navigator.share({title:name,text:`Shopping list: ${name}`,url});return}catch(e){if(e.name==='AbortError')return}}
    try{await navigator.clipboard.writeText(url);toast('Link copied. Anyone with the link can see and edit this list.')}
    catch{prompt('Copy this link to share the list:',url)}
  });
  $('copy').addEventListener('click',async()=>{
    const txt=name+'\n'+sorted().map(i=>`${i.done?'[x]':'[ ]'} ${(i.qty||1)>1?i.qty+' x ':''}${i.name}${i.note?' ('+i.note+')':''}`).join('\n');
    try{await navigator.clipboard.writeText(txt);toast('List copied as text')}catch{toast('Copy was blocked by the browser')}
  });
  $('rename').addEventListener('click',async()=>{
    const n=prompt('List name',name);if(n==null||!n.trim()||n.trim()===name)return;
    setName(n.trim().slice(0,80));
    if(shared)write(()=>api('/api/lists?id='+listId,{method:'PUT',body:JSON.stringify({name})}));else saveLocal();
  });

  // keep everyone in step: check for changes every few seconds while the page is open
  async function pull(first){
    if(!shared||(inFlight&&!first))return;
    const g=gen;
    try{
      const r=await api('/api/items?list='+listId);
      if(!first&&(g!==gen||inFlight))return; // a local change happened meanwhile; next pull picks it up
      if(r.list.name!==name)setName(r.list.name);
      status('Shared · saved');
      const json=JSON.stringify(r.items.slice().sort((a,b)=>a.id<b.id?-1:1));
      if(json===lastJson)return;
      lastJson=json;items=new Map(r.items.map(i=>[i.id,i]));loaded=true;render();
    }catch(e){
      if(first)throw e;
      if(e.status===404){location.reload();return}
      status('Offline, changes will show when you\u2019re back');
    }
  }
  (async()=>{
    try{
      await pull(true);loaded=true;render();
      setInterval(()=>{if(document.visibilityState==='visible')pull()},6000);
      document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')pull()});
    }catch(e){
      const local=ls.get('local:'+listId,null);
      if(e.status===503&&local){shared=false;setName(local.name);items=new Map(local.items.map(i=>[i.id,i]));loaded=true;status('Saved on this device only');render();return}
      if(e.status===404||e.status===400||e.status===503){$('listView').hidden=true;$('stats').hidden=true;$('missing').hidden=false;$('title').textContent='List not found';known.forget(listId);return}
      $('title').textContent='Couldn\u2019t load this list';status('Check your connection and reload');
    }
  })();
}
}
