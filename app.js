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

  // Rows are kept in one order (ts). A heading row starts a group; the items under it belong to it.
  const sorted=()=>[...items.values()].sort((a,b)=>((a.ts||0)-(b.ts||0))||(a.id<b.id?-1:1));
  const isHead=i=>i?.kind==='heading';
  let addTarget=null; // heading id that new items go under, or null for the end of the list
  function setName(n){name=n||'Shopping list';$('title').textContent=name;document.title=name;known.remember(listId,name)}
  function saveLocal(){if(!shared)ls.set('local:'+listId,{name,items:[...items.values()]})}
  async function write(fn){
    gen++;inFlight++;
    try{await fn();status(shared?'Saved for everyone':'Saved on this device only')}
    catch{status('Not saved yet, check your connection')}
    finally{inFlight--}
  }
  function status(s){$('status').textContent=s}

  // Each group gets one of six aisle colours, in order; items carry their group's colour on a rail.
  function rowHtml(i,g,left){
    const n=esc(i.name),c=g==null?'':` style="--g:var(--g${g%6})"`;
    if(isHead(i))return `<li class="it hd${addTarget===i.id?' target':''}" data-id="${esc(i.id)}"${c}>
<button class="grip" type="button" aria-label="Move heading ${n}. Drag, or use the up and down arrow keys" title="Drag to move"></button>
<h3 class="nm"><button class="renh" type="button" aria-label="Rename heading ${n}" title="Rename">${n}</button></h3>
<span class="left">${left?`${left} to get`:'All got'}</span>
<button class="addhere" type="button" aria-label="Add items under ${n}">+ Add</button>
<button class="rm x" type="button" aria-label="Remove heading ${n}" title="Remove heading">×</button>
</li>`;
    return `<li class="it${i.done?' done':''}${g==null?'':' grouped'}" data-id="${esc(i.id)}"${c}>
<button class="grip" type="button" aria-label="Move ${n}. Drag, or use the up and down arrow keys" title="Drag to move"></button>
<input class="tick" type="checkbox" ${i.done?'checked':''} aria-label="Got ${n}">
<button class="nm addnote" type="button" aria-label="${n}. Add or edit a note" title="Tap to add a note">${n}</button>
<div class="qty"><button type="button" data-d="-1" aria-label="Fewer ${n}">−</button><output>${i.qty||1}</output><button type="button" data-d="1" aria-label="More ${n}">+</button></div>
<button class="rm x" type="button" aria-label="Remove ${n}" title="Remove">×</button>
${i.note?`<textarea class="note" rows="1" placeholder="Note" aria-label="Note for ${n}">${esc(i.note)}</textarea>`:''}
</li>`;
  }
  function listHtml(arr){
    let g=null,out=[];
    arr.forEach((i,k)=>{
      if(isHead(i)){g=g==null?0:g+1;let left=0;for(let j=k+1;j<arr.length&&!isHead(arr[j]);j++)if(!arr[j].done)left++;out.push(rowHtml(i,g,left))}
      else out.push(rowHtml(i,g));
    });
    return out.join('');
  }
  let dragging=null;
  function render(){
    if(dragging)return; // don't redraw under the user's finger; drop() redraws
    const list=$('items'),arr=sorted(),focused=document.activeElement;
    const fid=focused?.closest?.('.it')?.dataset.id;
    const sameRows=arr.length===list.children.length&&arr.every((i,k)=>list.children[k].dataset.id===i.id);
    if(fid&&focused.classList.contains('note')&&sameRows){
      // patch rows in place so the note being typed keeps focus
      for(const i of arr){const li=list.querySelector(`[data-id="${CSS.escape(i.id)}"]`);if(isHead(i))continue;li.classList.toggle('done',!!i.done);li.querySelector('.tick').checked=!!i.done;li.querySelector('output').textContent=i.qty||1;const n=li.querySelector('.note');if(n&&n!==focused&&n.value!==(i.note||''))n.value=i.note||''}
    }else{
      list.innerHTML=listHtml(arr);
      if(fid){const li=list.querySelector(`[data-id="${CSS.escape(fid)}"]`);const sel=focused.classList.contains('tick')?'.tick':focused.classList.contains('grip')?'.grip':focused.dataset?.d?`[data-d="${focused.dataset.d}"]`:focused.classList.contains('note')?'.note':null;if(li&&sel)li.querySelector(sel)?.focus()}
    }
    const real=arr.filter(i=>!isHead(i));
    $('noItems').hidden=arr.length>0||!loaded;
    $('clearDone').hidden=!real.some(i=>i.done);
    $('sCount').textContent=real.length;
    $('sLeft').textContent=real.filter(i=>!i.done).length;
    showTarget();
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
  // "Dairy:" or "# Dairy" -> a heading
  function parseLine(line){
    const h=line.trim().match(/^#+\s*(.+)$|^(.+?):$/);
    if(h){const t=(h[1]||h[2]).trim();if(t)return {heading:true,name:t[0].toUpperCase()+t.slice(1,80)}}
    let s=line.replace(/^\s*(?:[-*•·]|\[[ xX]?\]|\d+[.)](?=\s))\s*/,'').trim();
    let qty=1,r;
    if((r=s.match(/^(\d{1,3})\s*(?:x|×)?\s+(.+)$/i)))[qty,s]=[+r[1],r[2]];
    else if((r=s.match(/^(.+?)\s*(?:x|×)\s*(\d{1,3})$/i)))[s,qty]=[r[1],+r[2]];
    if(!s)return null;
    s=s[0].toUpperCase()+s.slice(1); // "bread" -> "Bread"
    return {name:s.slice(0,200),qty:Math.max(1,qty)};
  }
  // ts range for new rows: after the last row of the target group (or the end), before the next heading
  function slot(){
    const arr=sorted();let k=arr.length; // insert index
    if(addTarget&&items.has(addTarget)){k=arr.findIndex(i=>i.id===addTarget)+1;while(k<arr.length&&!isHead(arr[k])&&!arr[k].done)k++}
    const lo=k>0?arr[k-1].ts:Date.now(),hi=k<arr.length?arr[k].ts:null;
    return {lo,hi};
  }
  function addMany(entries){
    const out=new Map(),bumped=new Set();
    const byName=new Map([...items.values()].filter(i=>!isHead(i)).map(i=>[i.name.toLowerCase(),i]));
    let added=0,heads=0;const fresh=[];
    for(const e of entries){
      if(e.heading){const h={id:newItemId(),kind:'heading',name:e.name,qty:1,note:'',done:false};fresh.push(h);out.set('#'+h.id,h);heads++;continue}
      const k=e.name.toLowerCase(),ex=out.get(k)||byName.get(k);
      if(ex){out.set(k,{...ex,qty:Math.min(999,(ex.qty||1)+e.qty),done:false});if(byName.has(k))bumped.add(k)}
      else{const it={id:newItemId(),name:e.name,qty:e.qty,note:'',done:false};fresh.push(it);out.set(k,it);added++}
    }
    // spread the new rows' ts evenly inside the slot, keeping their typed order
    const {lo,hi}=slot(),n=fresh.length;
    fresh.forEach((r,j)=>{r.ts=hi==null?Math.max(lo,Date.now()-n)+j+1:lo+(hi-lo)*(j+1)/(n+1)});
    const arr=[...out.values()];
    if(!arr.length)return;
    for(let i=0;i<arr.length;i+=300)save(arr.slice(i,i+300));
    const where=addTarget&&items.get(addTarget)?` under ${items.get(addTarget).name}`:'';
    const parts=[added&&`${added} item${added>1?'s':''}${where}`,heads&&`${heads} heading${heads>1?'s':''}`].filter(Boolean);
    toast([parts.length&&'Added '+parts.join(' and '),bumped.size&&`${bumped.size} already on the list, so the quantity went up`].filter(Boolean).join('. '));
  }
  // Ticked items move to the bottom of their own group; unticked ones go back above the ticked ones.
  function tickedTs(me,done){
    const arr=sorted().filter(x=>x.id!==me.id),pos=sorted().findIndex(x=>x.id===me.id);
    let start=pos-1;while(start>=0&&!isHead(sorted()[start]))start--; // heading index or -1
    const head=start>=0?sorted()[start]:null;
    const k0=head?arr.indexOf(head)+1:0;let k1=k0;while(k1<arr.length&&!isHead(arr[k1]))k1++;
    const group=arr.slice(k0,k1);
    let k=done?k1:k0+group.filter(x=>!x.done).length; // insert index in arr
    const lo=k>0?arr[k-1].ts:null,hi=k<arr.length?arr[k].ts:null;
    if(lo==null&&hi==null)return me.ts;
    return lo==null?hi-1000:hi==null?lo+1000:(lo+hi)/2;
  }
  function showTarget(){
    const h=addTarget&&items.get(addTarget);
    if(addTarget&&!h)addTarget=null;
    $('addName').placeholder=h?`Add to ${h.name}`:'Add an item';
    $('target').hidden=!h;
    if(h)$('targetName').textContent=h.name;
  }
  function setTarget(id){addTarget=id;render();$('addName').focus()}
  $('targetClear').addEventListener('click',()=>{addTarget=null;render();$('addName').focus()});
  $('addName').addEventListener('keydown',e=>{if(e.key==='Escape'&&addTarget){addTarget=null;render()}});
  $('newHeading').addEventListener('click',()=>{
    const n=prompt('Heading name, for example Fruit & veg');if(!n||!n.trim())return;
    addTarget=null;const t=n.trim();addMany([{heading:true,name:t[0].toUpperCase()+t.slice(1,80)}]);
    const h=sorted().filter(isHead).pop();if(h)setTarget(h.id);
  });

  // ---- reorder: drag the ⋮⋮ handle, or focus it and press up/down ----
  // Order is kept in each item's ts; a moved item gets a ts between its new neighbours.
  function placeAt(id,ids){
    const arr=ids.map(x=>items.get(x)).filter(Boolean),k=ids.indexOf(id),me=items.get(id);
    if(!me||k<0)return;
    const prev=arr[k-1],next=arr[k+1];
    const a=prev?prev.ts:null,b=next?next.ts:null;
    let ts=a!=null&&b!=null?(a+b)/2:a!=null?a+1000:b!=null?b-1000:me.ts;
    if((a!=null&&ts<=a)||(b!=null&&ts>=b)){ // no room left between them: renumber this group
      const base=Date.now();save(arr.map((x,j)=>({...x,ts:base+j*1000})));return;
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
    if(b.classList.contains('addhere')){setTarget(i.id);return}
    if(b.classList.contains('renh')){const n=prompt('Heading name',i.name);if(n&&n.trim()&&n.trim()!==i.name)save([{...i,name:n.trim().slice(0,80)}]);return}
    if(b.dataset.d){const q=Math.min(999,Math.max(1,(i.qty||1)+Number(b.dataset.d)));if(q!==i.qty)save([{...i,qty:q}])}
    else if(b.classList.contains('rm')){const gone=remove([i.id]);toast(`Removed ${i.name}`,()=>save(gone))}
    else if(b.classList.contains('addnote')){let t=li.querySelector('.note');if(!t){li.insertAdjacentHTML('beforeend',`<textarea class="note" rows="1" placeholder="Note: brand, size, who it's for" aria-label="Note for ${esc(i.name)}"></textarea>`);t=li.querySelector('.note')}t.focus()}
  });
  $('items').addEventListener('change',e=>{
    const li=e.target.closest('.it'),i=li&&items.get(li.dataset.id);
    if(i&&e.target.classList.contains('tick'))save([{...i,done:e.target.checked,ts:tickedTs(i,e.target.checked)}]);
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
    const txt=name+'\n'+sorted().map(i=>isHead(i)?`\n${i.name}:`:`${i.done?'[x]':'[ ]'} ${(i.qty||1)>1?i.qty+' x ':''}${i.name}${i.note?' ('+i.note+')':''}`).join('\n');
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
      status('Saved for everyone');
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
