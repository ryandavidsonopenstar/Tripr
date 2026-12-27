// Trip list, editor, drawing and GPX. A route is stored on its trip as "lat,lon[,ele];..." text.
{
const $=s=>document.querySelector(s),app=$('#app'),body=$('#body'),bar=$('#bar');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const TYPES={hike:'Hike',bike:'Bike',raft:'Raft',multi:'Multi'},STAT={idea:'Thinking about it',planned:'Planned',booked:'Booked',done:'Done'};
const DAY=864e5,mon=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const day=s=>{const m=/^(\d{4})-(\d\d)-(\d\d)$/.exec(s||'');return m?new Date(+m[1],m[2]-1,+m[3]):null};
const today=()=>{const d=new Date();return new Date(d.getFullYear(),d.getMonth(),d.getDate())};
const nice=d=>`${d.getDate()} ${mon[d.getMonth()]}${d.getFullYear()!==today().getFullYear()?' '+d.getFullYear():''}`;
const gap=d=>Math.round((d-today())/DAY);
const parseRaw=s=>String(s||'').split(';').map(p=>p.split(',').map(Number)).filter(p=>p.length>1&&p.every(Number.isFinite)&&Math.abs(p[0])<=90);
// Some GPX files give every point the same height (usually 0). That is no elevation data, so drop it.
const parse=s=>{const p=parseRaw(s);return p.length>2&&p[0][2]!=null&&p.every(q=>q[2]===p[0][2])?p.map(q=>[q[0],q[1]]):p};
const pack=a=>a.map(p=>p[0].toFixed(5)+','+p[1].toFixed(5)+(p[2]!=null?','+Math.round(p[2]):'')).join(';');
const kmOf=p=>{let k=0;for(let i=1;i<p.length;i++){const a=p[i-1],b=p[i],c=Math.cos((a[0]+b[0])/2*Math.PI/180);k+=111.2*Math.hypot(b[0]-a[0],(b[1]-a[1])*c)}return k};
let trips=new Map(),tab='trips',open=null,draw=null,query='',show=new Set(Object.keys(TYPES)),mapOk=false,note='';

/* ---- saving (see store.js) ---- */
const LS='tripr';
function put(t,del){if(del){trips.delete(t.id);STORE.remove(t.id)}else{trips.set(t.id,t);STORE.put(t)}}
function pull(){const m=STORE.live();if(edit.id&&trips.has(edit.id))m.set(edit.id,trips.get(edit.id));trips=m;refresh()}
const edit={id:null,timer:0};
function save(t,patch){const n={...t,...patch};trips.set(n.id,n);edit.id=n.id;clearTimeout(edit.timer);edit.timer=setTimeout(()=>{flush()},450);paint();return n}
function flush(){clearTimeout(edit.timer);const t=trips.get(edit.id);edit.id=null;if(t)put(t)}
addEventListener('pagehide',flush);

/* ---- map ---- */
const layer={trips:true,ideas:true};try{Object.assign(layer,JSON.parse(localStorage.getItem(LS+'-layers')||'{}'))}catch{}
function setLayer(k,on){layer[k]=on;$('#l-'+k).setAttribute('aria-pressed',on);try{localStorage.setItem(LS+'-layers',JSON.stringify(layer))}catch{}paint()}
const wanted=(t,n)=>show.has(t.type||t.t)&&(!query||(n+' '+(t.region||t.r||'')).toLowerCase().includes(query.toLowerCase()));
function paint(){
  if(!mapOk)return;const L=[];
  for(const t of trips.values()){const sel=open===t.id;if(draw&&draw.id===t.id){L.push({key:t.id,type:t.type,name:t.name||'Untitled trip',pts:draw.pts,sel:1});continue}
    if(sel||(layer.trips&&wanted(t,t.name)))L.push({key:t.id,type:t.type,name:t.name||'Untitled trip',pts:parse(t.path),sel})}
  const used=new Set([...trips.values()].map(t=>t.idea));
  if(!draw)for(const i of IDEAS){const k='idea:'+i.id,sel=open===k;if(sel||(layer.ideas&&!used.has(i.id)&&wanted(i,i.n)))L.push({key:k,type:i.t,name:i.n,pts:i.p,idea:!sel,sel})}
  MAP.setItems(L);
}

/* ---- list ---- */
const end=t=>{const s=day(t.start);return s&&new Date(s.getFullYear(),s.getMonth(),s.getDate()+Math.max(1,+t.days||1)-1)};
function when(t){const s=day(t.start);if(!s)return'';const e=end(t);return +e===+s?nice(s):`${nice(s)} to ${nice(e)}`}
function away(t){const s=day(t.start);if(t.status==='done')return'Done';if(!s)return STAT[t.status]||'';const g=gap(s);return g>1?`in ${g} days`:g===1?'tomorrow':g===0?'today':gap(end(t))>=0?'under way':'past'}
function sorted(){return[...trips.values()].sort((a,b)=>(a.status==='done')-(b.status==='done')||(a.start?0:1)-(b.start?0:1)||(a.start||'').localeCompare(b.start||'')||(a.name||'').localeCompare(b.name||''))}
function year(){
  const d=today(),s=new Date(d.getFullYear(),d.getMonth(),1),e=new Date(d.getFullYear()+1,d.getMonth(),1),span=e-s;
  const rows=sorted().filter(t=>t.status!=='done'&&day(t.start)&&day(t.start)<e&&end(t)>=s&&wanted(t,t.name));if(!rows.length)return'';
  return`<div id="year" aria-label="Next 12 months"><div class="mo">${Array.from({length:12},(_,i)=>`<span>${mon[(d.getMonth()+i)%12][0]}</span>`).join('')}</div>${rows.map(t=>{const a=Math.max(0,(day(t.start)-s)/span*100),w=((+t.days||1)*DAY)/span*100;return`<div class="tl" title="${esc(t.name)}"><i style="--c:var(--${TYPES[t.type]?t.type:'multi'});left:${Math.min(98,a).toFixed(2)}%;width:${Math.min(w,100-a).toFixed(2)}%"></i></div>`}).join('')}</div>`}
const item=(key,type,name,sub,right,cls='')=>`<li><button class="it ${cls}" data-open="${esc(key)}" style="--c:var(--${TYPES[type]?type:'multi'})"><span><b>${esc(name)}</b><small>${esc(sub)}</small></span><em>${esc(right)}</em></button></li>`;
function lists(){
  if(tab==='trips'){const r=sorted().filter(t=>wanted(t,t.name));
    return year()+(r.length?`<ul>${r.map(t=>item(t.id,t.type,t.name||'Untitled trip',[when(t),t.region,+t.km?`${+t.km} km`:''].filter(Boolean).join(', ')||'No date yet',away(t),t.status==='done'?'done':'')).join('')}</ul>`
      :trips.size?'<p>No trips match. Clear the search or turn an activity back on.</p>':`<h2>Where to first?</h2><p>Start a blank trip and tap out the route on the map, or take one of the ${IDEAS.length} ideas and put a date on it.</p><button class="b" data-act="ideas">Browse ideas</button>`)}
  const r=IDEAS.filter(i=>!i.shared&&wanted(i,i.n));
  return r.length?['hike','bike','raft'].map(t=>{const g=r.filter(i=>i.t===t);return g.length?`<h3>${{hike:'On foot',bike:'On the bike',raft:'On the river'}[t]}</h3><ul>${g.map(i=>item('idea:'+i.id,i.t,i.n,i.r+(i.km?`, about ${i.km} km`:''),i.d+(i.d>1?' days':' day'))).join('')}</ul>`:''}).join(''):'<p>No ideas match. Clear the search or turn an activity back on.</p>'}
function warn(){let w=$('#warn');if(!note){w&&w.remove();return}if(!w){w=document.createElement('p');w.id='warn';w.className='warn';body.prepend(w)}w.textContent=note}
function home(){
  body.innerHTML=`<div class="row"><input id="q" type="search" placeholder="Search ${tab}" aria-label="Search ${tab}" value="${esc(query)}" style="flex:1 1 130px">${tab==='trips'?'<button class="y" data-act="new" style="flex:0 0 auto">New trip</button>':''}</div><div id="list" style="margin-top:12px">${lists()}</div>${tab==='trips'?'<button class="b" data-act="settings" style="margin-top:18px">Sync, backup and settings</button>':''}`;warn()}

/* ---- detail ---- */
const climbOf=p=>{let u=0,base=p[0][2];for(const q of p){if(q[2]>base+5){u+=q[2]-base;base=q[2]}else if(q[2]<base)base=q[2]}return Math.round(u)};
function stats(p,km,days,type,est){
  const line=p.length>1,k=+km||0,hasE=p.length>2&&p.every(q=>q[2]!=null),out=[];
  if(k)out.push([k%1?k.toFixed(1):k,'km']);else if(line)out.push(['~'+Math.round(kmOf(p)),'km drawn']);
  if(+days)out.push([days,+days>1?'days':'day']);if(k&&+days>1)out.push([Math.round(k/days),'km a day']);
  if(hasE)out.push([climbOf(p).toLocaleString('en-NZ'),'m climb']);else if(line&&est!=null)out.push(['~'+(Math.round(est/10)*10).toLocaleString('en-NZ'),'m climb, from map']);
  return`<div class="st">${out.map(o=>`<div><b>${esc(o[0])}</b>${o[1]}</div>`).join('')}</div>`+(line&&(type!=='raft'||hasE)?'<svg id="prof" role="img" aria-label="Elevation profile"></svg>':'')}
const noEle=t=>{const p=parse(t.path);return p.length>1&&t.climb==null&&!(p.length>2&&p.every(q=>q[2]!=null))};
/* Climb for a route with no heights of its own, worked out from the terrain and kept as t.climb. The route itself isn't changed. */
async function elevation(id,quiet,full){const t=trips.get(id),was=t.path,b=$('[data-act=ele]');if(b){b.disabled=true;b.textContent='Calculating…'}
  try{const c=climbOf(await MAP.elevate(full||parse(was))),n=trips.get(id);if(!n||n.path!==was)return;put({...n,climb:c});
    if(open===id){const m=trips.get(id),p=parse(m.path);$('#stats').innerHTML=stats(p,m.km,m.days,m.type,m.climb);profile(p);$('[data-act=ele]')?.remove()}if(!quiet)toast('Climb calculated from the map terrain.')}
  catch{if(b){b.disabled=false;b.textContent='Calculate elevation'}if(!quiet)toast('Could not load the terrain for that route. Try again when you have signal.')}}
function profile(p){
  const s=$('#prof');if(!s||!mapOk||p.length<2)return;const w=s.clientWidth||340,h=92,has=p.every(q=>q[2]!=null),v=[];let cum=[0];for(let i=1;i<p.length;i++)cum.push(cum[i-1]+kmOf([p[i-1],p[i]]));const L=cum[cum.length-1]||1;
  for(let i=0,j=1;i<=140;i++){const d=L*i/140;while(j<p.length-1&&cum[j]<d)j++;const f=Math.min(1,Math.max(0,(d-cum[j-1])/((cum[j]-cum[j-1])||1))),a=p[j-1],b=p[j],m=(x,y)=>x+(y-x)*f;v.push(has?m(a[2],b[2]):MAP.height(m(a[0],b[0]),m(a[1],b[1])))}
  const hi=Math.max(...v),lo=Math.min(...v),pk=v.indexOf(hi),top=Math.max(hi,lo+120),X=i=>i/140*w,Y=e=>h-4-(e-lo)/(top-lo)*(h-30),x=X(pk);
  s.setAttribute('viewBox',`0 0 ${w} ${h}`);s.innerHTML=`<path d="M0,${h} ${v.map((e,i)=>`L${X(i).toFixed(1)},${Y(e).toFixed(1)}`).join(' ')} L${w},${h}Z" fill="#ffffff2b"/><path d="M${v.map((e,i)=>`${X(i).toFixed(1)},${Y(e).toFixed(1)}`).join(' L')}" fill="none" stroke="#ffd23f" stroke-width="2"/><circle cx="${x}" cy="${Y(hi)}" r="4" fill="#ffd23f"/><text x="${Math.min(w-92,Math.max(92,x))}" y="14" text-anchor="middle" font-size="14" fill="#fff">High point ${has?'':'about '}${Math.round(has?hi:Math.round(hi/10)*10).toLocaleString('en-NZ')} m</text>`}
function idea(i){
  if(i.shared){body.innerHTML=`<p class="note" style="margin-top:0">Route shared with you</p><h2>${esc(i.n)}</h2><div>${esc(i.r)}</div>${stats(i.p,i.km,i.d,i.t,i.shared.climb)}
  <div class="row"><button class="y" data-act="take">Add to my trips</button>${i.p.length>1?'<button class="b" data-act="fly">Fly the route</button><button class="b" data-act="save">Save GPX</button>':''}</div>
  <p class="note">Someone drew or recorded this route, so check it before you follow it. Check track, hut and river conditions with DOC or an operator before you commit.</p><button class="b" data-act="back">Close</button>`;profile(i.p);return}
  body.innerHTML=`<button class="b" data-act="back">All ideas</button><h2 style="margin-top:14px">${esc(i.n)}</h2><div>${esc(i.r)}. Best ${esc(i.b)}.</div>${stats(i.p,i.km,i.d,i.t)}<p>${esc(i.x)}</p>
  <div class="row"><button class="y" data-act="take">Add to my trips</button>${i.p.length>1?'<button class="b" data-act="fly">Fly the route</button>':''}</div>
  <p class="note">${{track:'The line follows the track as mapped on LINZ Topo50. Tracks move and close, so check it is current. ',ride:'The line follows mapped tracks and roads, and can differ from the signposted trail. Use the official GPX to ride it. '}[i.s]||(i.p.length>1?'The river line is estimated from the terrain. ':'')}Check track, hut and river conditions with DOC or an operator before you commit.</p>`;profile(i.p)}
function trip(t){
  const p=parse(t.path),o=(m,v)=>Object.entries(m).map(([k,n])=>`<option value="${k}"${k===v?' selected':''}>${n}</option>`).join('');
  body.innerHTML=`<div class="row"><button class="b" data-act="back">All trips</button><button class="b" data-act="del">Delete</button></div>
  <label class="f" style="margin-top:12px">Trip name<input id="f-name" data-k="name" value="${esc(t.name)}" maxlength="120" style="font-size:22px;font-weight:800"></label>
  <div id="stats">${stats(p,t.km,t.days,t.type,t.climb)}</div>
  <div class="row">${p.length>1?'<button class="y" data-act="fly">Fly the route</button>':''}<button class="${p.length?'b':'y'}" data-act="draw">${p.length>1?'Edit route':p.length?'Extend from pin':'Draw route or drop a pin'}</button><button class="b" data-act="gpx">Import GPX</button>${mapOk&&noEle(t)?'<button class="b" data-act="ele">Calculate elevation</button>':''}${p.length>1?'<button class="b" data-act="save">Save GPX</button>':''}${p.length?`<button class="b" data-act="share">${t.share?'Sharing on':'Share route'}</button>`:''}</div><div id="shr"></div>
  <div class="two" style="margin-top:16px"><label class="f">Activity<select id="f-type" data-k="type">${o({hike:'Hike',bike:'Bike',raft:'Raft or paddle',multi:'Multisport'},t.type)}</select></label><label class="f">Status<select id="f-status" data-k="status">${o(STAT,t.status)}</select></label>
  <label class="f">Start date<input id="f-start" data-k="start" type="date" value="${esc(t.start)}"></label><label class="f">Days<input id="f-days" data-k="days" type="number" inputmode="numeric" min="1" max="90" value="${esc(t.days)}"></label>
  <label class="f">Distance in km<input id="f-km" data-k="km" type="number" inputmode="decimal" min="0" step="0.1" value="${esc(t.km)}" placeholder="From route"></label><label class="f">Region<input id="f-region" data-k="region" value="${esc(t.region)}" maxlength="80"></label></div>
  <label class="f" style="margin-top:10px">Who's going<input id="f-crew" data-k="crew" value="${esc(t.crew)}" maxlength="300"></label>
  <h3>To do</h3><ul id="todo"></ul><form id="addtodo" class="row" style="margin-top:8px"><input id="f-todo" aria-label="New to-do" placeholder="Book huts, sort shuttle…" maxlength="200" style="flex:1 1 160px"><button class="b" style="flex:0 0 auto">Add</button></form>
  <label class="f" style="margin-top:16px">Notes<textarea id="f-notes" data-k="notes" maxlength="8000">${esc(t.notes)}</textarea></label>
  <label class="f" style="margin-top:10px">Link<input id="f-link" data-k="link" type="url" value="${esc(t.link)}" placeholder="https://"></label><p id="lk"></p><h3>No signal?</h3><div id="off"></div>`;
  todos(t);link(t);profile(p);offline(t);warn()}
/* ---- share a route ---- */
const shareUrl=c=>`${location.origin}/?r=${c}`;
function sharePanel(t){const e=$('#shr');if(!e||!t.share)return;e.innerHTML=`<label class="f" style="margin-top:12px">Link to this route<input id="shr-u" readonly value="${esc(shareUrl(t.share))}"></label><div class="row" style="margin-top:8px"><button class="y" data-act="copylink">Copy link</button>${navigator.share?'<button class="b" data-act="sendlink">Send…</button>':''}<button class="b" data-act="unshare">Stop sharing</button></div><p class="note">Anyone with the link can see the name, region, days and the full route, including where it starts and ends. They can't see dates, notes, to-dos or who's going. Later changes to the route show up too.</p>`}
async function shareRoute(b){flush();const t=cur();if(t.share&&STORE.user){const e=$('#shr');return e.innerHTML?void(e.innerHTML=''):sharePanel(t)}
  if(!STORE.user){go('settings');return toast('Sign in or create an account to share a route.')}
  b.disabled=true;b.textContent='Making link…';const id=t.id;
  try{const c=await STORE.share(id),n=trips.get(id);if(!n)return;put({...n,share:c});if(open===id){b.disabled=false;b.textContent='Sharing on';sharePanel(trips.get(id))}}
  catch{b.disabled=false;b.textContent='Share route';toast('Could not make the link. Check your connection and try again.')}}
async function unshare(){const id=open;try{await STORE.unshare(id);const{share,...r}=trips.get(id);put(r);if(open===id){$('#shr').innerHTML='';$('[data-act=share]').textContent='Share route'}toast('Sharing stopped. The link no longer works.')}catch{toast('Could not stop sharing. Check your connection and try again.')}}
async function copyLink(){const u=$('#shr-u');try{await navigator.clipboard.writeText(u.value);toast('Link copied.')}catch{u.focus();u.select();toast('Press and hold the link to copy it.')}}
async function openShared(){const c=new URLSearchParams(location.search).get('r');if(!c)return;history.replaceState(null,'',location.pathname);
  try{const t=/^[a-z0-9]{8}$/.test(c.toLowerCase())?await STORE.shared(c.toLowerCase()):null;if(!t||!parse(t.path).length)return toast('That shared route is no longer available.');
    IDEAS.push({id:'shared-'+c,t:t.type,n:t.name||'Shared route',r:t.region,km:t.km,d:t.days,b:'',x:'',p:parse(t.path),shared:t});go('idea:shared-'+c)}
  catch{toast('Could not load the shared route. Check your connection and open the link again.')}}
const link=t=>{const e=$('#lk');if(e)e.innerHTML=/^https:\/\//.test(t.link||'')?`<a href="${esc(t.link)}" target="_blank" rel="noopener">Open link</a>`:''};
const todos=t=>{$('#todo').innerHTML=(t.todo||[]).map((d,i)=>`<li class="td"><label><input type="checkbox" id="td-${i}" data-todo="${i}"${d.ok?' checked':''}><span>${esc(d.t)}</span></label><button data-rm="${i}" aria-label="Remove ${esc(d.t)}">Remove</button></li>`).join('')};
const cur=()=>trips.get(open);

function refresh(){ // redraw the panel unless someone is typing in it
  $('#t-trips').setAttribute('aria-selected',tab==='trips');$('#t-ideas').setAttribute('aria-selected',tab==='ideas');
  if(open&&open!=='settings'&&!open.startsWith('idea:')&&!trips.has(open))open=null;
  const a=document.activeElement,busy=body.contains(a)&&a.matches('input,textarea,select');
  if(!open){if(busy&&$('#list')){$('#list').innerHTML=lists();warn()}else home()}
  else if(open==='settings'){if(!busy)settings()}
  else if(open.startsWith('idea:'))idea(IDEAS.find(i=>'idea:'+i.id===open));
  else if(trips.has(open)&&!(busy&&$('#f-name')))trip(cur());
  paint()}
function go(key,move=true){
  flush();if(draw)endDraw(false);MAP.halt();open=key;if(key&&key!=='settings')tab=key.startsWith('idea:')?'ideas':'trips';document.activeElement?.blur();app.classList.remove('low');refresh();body.scrollTop=0;
  if(key&&key!=='settings'&&move&&mapOk){const p=key.startsWith('idea:')?IDEAS.find(i=>'idea:'+i.id===key).p:parse(cur().path);requestAnimationFrame(()=>requestAnimationFrame(()=>MAP.show(p)))}}
function add(x){const id='t'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),t={id,name:'',type:'hike',status:'idea',start:'',days:1,km:'',region:'',crew:'',notes:'',link:'',path:'',todo:[],...x};put(t);if(!layer.trips)setLayer('trips',true);return t}

/* ---- offline maps ---- */
let job=null;const offs=()=>{try{return JSON.parse(localStorage.getItem(LS+'-offline')||'{}')}catch{return{}}};
function offline(t){const e=$('#off');if(!e)return;const p=parse(t.path),o=offs()[t.id];
  if(job){e.innerHTML=job.id===t.id?`<p id="pg">Saving map…</p><button class="b" data-act="stopsave">Stop</button>`:'<p class="note">Another trip\'s map is being saved.</p>';return}
  if(!p.length){e.innerHTML='<p class="note">Add a route or a pin, then you can save its map to this device.</p>';return}
  if(!MAP.hasKey()){e.innerHTML='<p class="note">Add a LINZ key in Settings to save Topo50 for this trip.</p>';return}
  const l=styleName()==='aerial'?'aerial':'topo',n=MAP.planSave(p,l).length,big=n>9000;
  e.innerHTML=`${o?`<p class="note">${o.l==='aerial'?'Aerial':'Topo50'} saved on this device ${nice(new Date(o.at))}${o.path===t.path?'':'. The route has changed since, so save it again'}.</p>`:''}<button class="b" data-act="savemap"${big?' disabled':''}>Save ${l==='aerial'?'aerial':'Topo50'} map to this device</button><p class="note">${big?'This route is too long to save in this map type. Try Topo50, or split the trip.':`About ${Math.max(1,Math.round(n*(l==='aerial'?.03:.045)))} MB, covering 1.5 km either side of the route. Use the Home Screen app, since saved maps stay with the app you saved them in.`}</p>`}
async function saveMap(){const t=cur(),l=styleName()==='aerial'?'aerial':'topo',list=MAP.planSave(parse(t.path),l);job={id:t.id,stop:false};offline(t);
  let msg;try{const bad=await MAP.saveArea(list,(n,all)=>{const g=$('#pg');if(g)g.textContent=`Saving map… ${Math.round(n/all*100)}%`},()=>job.stop);if(job.stop)msg='Stopped. What was saved so far is kept.';else{const o=offs();o[t.id]={l,at:Date.now(),path:t.path};try{localStorage.setItem(LS+'-offline',JSON.stringify(o))}catch{}msg=bad?`Map saved, but ${bad} tiles are missing. Save again to fill them in.`:'Map saved. It will open with no signal.'}}
  catch(e){msg=e.message==='key'?'LINZ did not accept the map key.':e.name==='QuotaExceededError'?'This device is out of space for maps.':'The map did not finish saving. Check your connection and try again.'}
  job=null;toast(msg);if(cur())offline(cur())}

/* ---- settings: sync, backup, map key ---- */
function settings(){const u=STORE.user;
  body.innerHTML=`<button class="b" data-act="back">All trips</button><h2 style="margin-top:14px">Settings</h2>
  <h3>Sync between devices</h3>${!STORE.canSync?'<p>Sync is not set up yet, so trips are saved on this device only. Use a backup file to move them.</p>':u?`<p>Signed in as ${esc(u.email)}. ${esc(STORE.state)}</p><button class="b" data-act="signout">Sign out</button><p class="note">Signing out removes your trips from this device. They stay in your account.</p>`
  :`<form id="auth"><label class="f">Email<input id="a-mail" type="email" autocomplete="email" required></label><label class="f" style="margin-top:8px">Password<input id="a-pass" type="password" autocomplete="current-password" minlength="8" required></label><div class="row" style="margin-top:10px"><button class="y" value="in">Sign in</button><button class="b" value="up">Create account</button></div></form><p class="note" id="a-msg" role="status">Trips already on this device are added to your account.</p>`}
  <h3>Backup</h3><div class="row"><button class="b" data-act="export">Save backup</button><button class="b" data-act="import">Load backup</button></div>
  <h3>LINZ map key</h3><p class="note">Topo50 and aerial maps need a free key from <a href="https://basemaps.linz.govt.nz" target="_blank" rel="noopener">LINZ Basemaps</a>. ${CONFIG.linzKey?'One is built in. Add your own only to replace it.':'It is kept on this device.'}</p><form id="keyf" class="row"><input id="k-linz" aria-label="LINZ key" autocomplete="off" spellcheck="false" placeholder="${MAP.hasKey()?'Key saved':'Paste key'}" style="flex:1 1 180px"><button class="b" style="flex:0 0 auto">Save key</button></form>`}
async function signIn(f,up){const m=$('#a-msg');m.textContent='One moment…';try{const on=await STORE.auth(up,$('#a-mail').value.trim(),$('#a-pass').value);if(!on)m.textContent='Check your email to confirm the account, then sign in here.';else{document.activeElement.blur();go(null);toast('Signed in. Your trips are syncing.')}}catch(e){m.textContent=/invalid login/i.test(e.message)?'That email and password do not match an account.':e.message||'Sign in failed. Try again.'}}
$('#restore').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{const n=STORE.restore(await f.text());go(null);pull();toast(`Loaded ${n} trip${n===1?'':'s'}.`)}catch{toast('That is not a Tripr backup file.')}};

/* ---- toast ---- */
let tt=0;function toast(m,label,fn){const e=$('#toast');e.innerHTML=`<span></span><button></button>`;e.firstChild.textContent=m;const b=e.lastChild;b.textContent=label||'OK';b.onclick=()=>{e.hidden=true;fn&&fn()};e.hidden=false;clearTimeout(tt);tt=setTimeout(()=>e.hidden=true,8000)}

/* ---- drawing ---- */
let free=false;try{free=localStorage.getItem(LS+'-free')==='1'}catch{} // free: dragging draws, two fingers (or the wheel) move the map
const step=pts=>{draw.hist.push(draw.pts);draw.pts=pts};
function drawBar(){const n=draw.pts.length;bar.innerHTML=`<p>${free?(n>1?`About ${Math.round(kmOf(draw.pts)*10)/10} km. Drag again to carry on.`:'Drag on the map to draw. Move the map with two fingers, or scroll to zoom.'):n>1?`${n} points, about ${Math.round(kmOf(draw.pts)*10)/10} km. Drag a point to move it.`:n?'Start point set. Tap again for each turn.':'Tap the map to set your start point.'}</p><div class="seg" role="group" aria-label="How to draw"><button data-d="tap" aria-pressed="${!free}">Tap points</button><button data-d="free" aria-pressed="${free}">Drag to draw</button></div><button data-d="undo"${draw.hist.length?'':' disabled'}>Undo</button><button data-d="clear"${n?'':' disabled'}>Clear</button><button data-d="cancel">Cancel</button><button class="y" data-d="ok">Done</button>`;bar.hidden=false;MAP.setVerts(!free&&n<80?draw.pts:[]);paint()}
function startDraw(){flush();const t=cur();draw={id:t.id,pts:parse(t.path),hist:[]};app.classList.add('draw');MAP.halt();MAP.onTap=q=>{if(!draw)return;step([...draw.pts,q]);drawBar()};
  MAP.onStroke=(line,done)=>{if(!draw)return;const base=draw.base??=draw.pts;draw.pts=line?[...base,...line]:base;if(done){delete draw.base;if(line){draw.hist.push(base);drawBar()}else paint()}else paint()};
  MAP.setFree(free);drawBar();if(draw.pts.length)requestAnimationFrame(()=>requestAnimationFrame(()=>MAP.show(draw.pts)))}
function endDraw(ok){let again;const d=draw,t=trips.get(d.id);draw=null;MAP.onTap=null;MAP.onStroke=null;MAP.setFree(false);MAP.setVerts([]);bar.hidden=true;app.classList.remove('draw');if(ok&&t){const pts=d.pts.some(p=>p[2]==null)?d.pts.map(p=>[p[0],p[1]]):d.pts;const path=pack(pts),{climb,...r}=t;put(path===t.path?t:{...r,path});if(path!==t.path&&climb!=null)again=t.id}refresh();if(again)elevation(again,true)}
bar.onclick=e=>{const a=e.target.dataset.d;if(!a)return;if(a==='stop')return MAP.halt();if(a==='pause'){e.target.textContent=MAP.flyPause()?'Pause':'Play';return}if(a==='undo'){if(draw.hist.length)draw.pts=draw.hist.pop()}else if(a==='clear')step([]);else if(a==='tap'||a==='free'){free=a==='free';MAP.setFree(free);try{localStorage.setItem(LS+'-free',free?1:0)}catch{}}else return endDraw(a==='ok');drawBar()};

/* ---- GPX ---- */
function thin(p,max=700){ // Douglas-Peucker, loosening until it fits
  const run=eps=>{const keep=new Uint8Array(p.length);keep[0]=keep[p.length-1]=1;const st=[[0,p.length-1]];while(st.length){const[a,b]=st.pop();let m=0,k=0;const c=Math.cos(p[a][0]*Math.PI/180),ax=p[a][1]*c,ay=p[a][0],dx=p[b][1]*c-ax,dy=p[b][0]-ay,l=dx*dx+dy*dy;
    for(let i=a+1;i<b;i++){const x=p[i][1]*c-ax,y=p[i][0]-ay,t=l?Math.max(0,Math.min(1,(x*dx+y*dy)/l)):0,d=Math.hypot(x-t*dx,y-t*dy);if(d>m){m=d;k=i}}if(m>eps){keep[k]=1;st.push([a,k],[k,b])}}return p.filter((_,i)=>keep[i])};
  let e=5e-5,r=p;while(r.length>max){r=run(e);e*=1.7}return r}
$('#gpx').onchange=async e=>{const f=e.target.files[0];e.target.value='';const t=cur();if(!f||!t)return;
  try{const x=new DOMParser().parseFromString(await f.text(),'text/xml');let q=[...x.getElementsByTagName('trkpt')];if(!q.length)q=[...x.getElementsByTagName('rtept')];if(!q.length)q=[...x.getElementsByTagName('wpt')];
    let p=q.map(n=>{const el=n.getElementsByTagName('ele')[0],v=el?parseFloat(el.textContent):NaN;return[+n.getAttribute('lat'),+n.getAttribute('lon'),...(Number.isFinite(v)?[v]:[])]}).filter(a=>Number.isFinite(a[0])&&Number.isFinite(a[1]));
    if(!p.length)throw 0;const inNZ=p.some(a=>a[0]<-33&&a[0]>-48.5&&a[1]>165&&a[1]<180);if(!inNZ)return toast('That GPX is outside New Zealand, so it was not added.');
    if(!p.every(a=>a.length>2))p=p.map(a=>[a[0],a[1]]);const km=Math.round(kmOf(p)*10)/10,nm=x.querySelector('trk > name, rte > name')?.textContent.trim().slice(0,120);
    const{climb,...r}=t,n={...r,path:pack(thin(p)),km:km||t.km,name:t.name||nm||''};put(n);refresh();MAP.show(parse(n.path));toast(`Imported ${p.length.toLocaleString('en-NZ')} points.`,'Undo',()=>{put(t);refresh()});if(mapOk&&noEle(n))elevation(t.id,true,p)}
  catch{toast('No route found in that file. Export it as GPX with a track or route and try again.')}};
async function saveGpx(){const t=cur()||IDEAS.find(i=>'idea:'+i.id===open).shared;let p=parse(t.path);if(t.climb!=null&&p.some(q=>q[2]==null))try{p=(await MAP.elevate(p)).filter((_,i,l)=>i%2===0||i===l.length-1)}catch{}
  const x=`<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="NZ trip map" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(t.name)}</name><trkseg>\n${p.map(p=>`<trkpt lat="${+p[0].toFixed(6)}" lon="${+p[1].toFixed(6)}">${p[2]!=null?`<ele>${+p[2].toFixed(1)}</ele>`:''}</trkpt>`).join('\n')}\n</trkseg></trk></gpx>`;
  give((t.name||'trip').normalize('NFD').replace(/[^\w ]+/g,'').trim()+'.gpx',x,'application/gpx+xml')}
function give(name,text,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),4000)}

/* ---- events ---- */
function flyNow(){const p=open.startsWith('idea:')?IDEAS.find(i=>'idea:'+i.id===open).p:parse(cur().path);flush();app.classList.add('low');
  bar.innerHTML=`<p id="fl-t">Getting ready…</p><button class="b" data-d="pause" id="fl-p">Pause</button><button class="y" data-d="stop">Stop</button><div id="fl-s"><svg id="fl-g" viewBox="0 0 300 40" preserveAspectRatio="none" aria-hidden="true"></svg><i id="fl-d"></i><input id="fl-r" type="range" min="0" max="1000" value="0" aria-label="Position along the route"></div>`;bar.hidden=false;
  let ys=null,shown=0;const has=p.every(q=>q[2]!=null),end=()=>{if(!draw)bar.hidden=true;app.classList.remove('low');$('#prof-now')?.remove()};
  $('#fl-r').oninput=e=>MAP.flySeek(e.target.value/1000);
  MAP.fly(p,end,(t,L,q)=>{if(!$('#fl-g'))return;
    if(!ys){let cum=[0];for(let i=1;i<p.length;i++)cum.push(cum[i-1]+kmOf([p[i-1],p[i]]));const T=cum[cum.length-1]||1;ys=[];for(let i=0,j=1;i<=150;i++){const d=T*i/150;while(j<p.length-1&&cum[j]<d)j++;const f=Math.min(1,Math.max(0,(d-cum[j-1])/((cum[j]-cum[j-1])||1))),a=p[j-1],b=p[j];ys.push(has?a[2]+(b[2]-a[2])*f:MAP.height(a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f))}
      const lo=Math.min(...ys),hi=Math.max(...ys,lo+120);ys.y=v=>37-(v-lo)/(hi-lo)*33;const w='M'+ys.map((v,i)=>`${i*2},${ys.y(v).toFixed(1)}`).join(' L');$('#fl-g').innerHTML=`<path d="${w} L300,40 L0,40Z" fill="#ffffff2b"/><path d="${w}" fill="none" stroke="#ffd23f" stroke-width="2" vector-effect="non-scaling-stroke"/>`}
    const x=t*150,i=Math.min(149,x|0),h=ys[i]+(ys[i+1]-ys[i])*(x-i),d=$('#fl-d');d.style.left=t*100+'%';d.style.top=ys.y(h)/40*100+'%';const r=$('#fl-r');if(document.activeElement!==r||!r.matches(':active'))r.value=t*1000;
    const s=$('#prof');if(s&&s.viewBox.baseVal){let l=$('#prof-now');if(!l){l=document.createElementNS('http://www.w3.org/2000/svg','line');l.id='prof-now';l.setAttribute('y1',18);l.setAttribute('y2',92);l.setAttribute('stroke','#fff');l.setAttribute('stroke-width',2);s.append(l)}const X=t*s.viewBox.baseVal.width;l.setAttribute('x1',X);l.setAttribute('x2',X)}
    const n=performance.now();if(n-shown>120||t===1||t===0){shown=n;$('#fl-t').textContent=`${(t*L).toFixed(1)} of ${L.toFixed(1)} km, ${(Math.round(h/10)*10).toLocaleString('en-NZ')} m`}})}
body.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const a=b.dataset.act;
  if(b.dataset.open)return go(b.dataset.open);
  if(b.dataset.rm){const t=cur(),n=save(t,{todo:t.todo.filter((_,i)=>i!=b.dataset.rm)});return todos(n)}
  if(a==='back'){const i=IDEAS.findIndex(i=>i.shared&&'idea:'+i.id===open);if(i>=0){IDEAS.splice(i,1);tab='trips'}go(null)}else if(a==='ideas'){tab='ideas';go(null)}
  else if(a==='new'){const t=add({});go(t.id,false);$('#f-name').focus()}
  else if(a==='take'){const i=IDEAS.find(i=>'idea:'+i.id===open);if(i.shared){const{id,share,todo,...r}=i.shared,t=add({...r,name:i.n,path:i.shared.path});IDEAS.splice(IDEAS.indexOf(i),1);go(t.id,false);return toast('Added to your trips.')}const t=add({name:i.n,type:i.t,days:i.d,km:i.km??'',region:i.r,notes:i.x+' Best '+i.b+'.',path:pack(i.p),idea:i.id});go(t.id,false);toast('Added. Set a start date when you have one.')}
  else if(a==='del'){const t=cur();flush();open=null;put(t,true);refresh();toast(`Deleted ${t.name||'trip'}.`,'Undo',()=>{put(t);go(t.id)})}
  else if(a==='draw')startDraw();else if(a==='gpx')$('#gpx').click();else if(a==='ele')elevation(open);else if(a==='share')shareRoute(b);else if(a==='copylink')copyLink();else if(a==='sendlink')navigator.share({title:cur().name||'Route',url:$('#shr-u').value}).catch(()=>{});else if(a==='unshare')unshare();else if(a==='settings')go('settings');else if(a==='savemap')saveMap();else if(a==='stopsave'){if(job)job.stop=true}else if(a==='export')give(`tripr-backup-${new Date().toLocaleDateString('en-CA')}.json`,STORE.backup(),'application/json');else if(a==='import')$('#restore').click();else if(a==='signout')STORE.signOut().then(()=>go(null)).catch(e=>toast(e.message));else if(a==='save')saveGpx();else if(a==='fly')flyNow()});
body.addEventListener('input',e=>{const x=e.target,k=x.dataset.k;if(x.id==='q'){query=x.value;$('#list').innerHTML=lists();return paint()}
  if(x.dataset.todo){const t=cur();return save(t,{todo:t.todo.map((d,i)=>i==x.dataset.todo?{...d,ok:x.checked}:d)})}
  if(!k)return;let v=x.value;if(k==='days')v=Math.min(90,Math.max(1,parseInt(v)||1));if(k==='km')v=v===''?'':Math.max(0,+v||0);
  const n=save(cur(),{[k]:v});if(['days','km','type'].includes(k)){const p=parse(n.path);$('#stats').innerHTML=stats(p,n.km,n.days,n.type,n.climb);profile(p)}if(k==='link')link(n)});
body.addEventListener('submit',e=>{e.preventDefault();if(e.target.id==='auth')return signIn(e.target,e.submitter?.value==='up');if(e.target.id==='keyf'){const k=$('#k-linz').value.trim();if(!k)return;MAP.setKey(k);document.activeElement.blur();setStyle('topo');settings();return toast('Key saved.')}const i=$('#f-todo'),v=i.value.trim();if(!v)return;const t=cur(),n=save(t,{todo:[...(t.todo||[]),{t:v,ok:false}]});i.value='';todos(n);i.focus()});
$('#chips').innerHTML=Object.entries(TYPES).map(([k,n])=>`<button id="c-${k}" data-c="${k}" aria-pressed="true" style="--c:var(--${k})">${n}</button>`).join('')+`<hr>${[['trips','My trips'],['ideas','Ideas']].map(([k,n])=>`<button id="l-${k}" data-l="${k}" aria-pressed="${layer[k]}" aria-label="${n} on the map">${n}</button>`).join('')}`;
$('#chips').onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.l)return setLayer(b.dataset.l,!layer[b.dataset.l]);const k=b.dataset.c;show.has(k)?show.delete(k):show.add(k);b.setAttribute('aria-pressed',show.has(k));if($('#list'))$('#list').innerHTML=lists();paint()};
$('#t-trips').onclick=()=>{tab='trips';go(null)};$('#t-ideas').onclick=()=>{tab='ideas';go(null)};
$('#grip').onclick=()=>app.classList.toggle('low');
$('#hill').onclick=e=>{const r=$('#relief');r.hidden=!r.hidden;$('#hill').setAttribute('aria-expanded',!r.hidden)};
let style='',steep=false;try{style=localStorage.getItem(LS+'-style')||'';steep=localStorage.getItem(LS+'-steep')==='1'}catch{}
const styleName=()=>style||(MAP.hasKey()?'topo':'terrain');
const setStyle=(n,k=steep)=>{style=n;steep=k;document.querySelectorAll('#styles button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.s==='steep'?steep:b.dataset.s===styleName()));$('#steep').hidden=!steep;if(mapOk)MAP.setStyle(styleName(),steep);try{localStorage.setItem(LS+'-style',n);localStorage.setItem(LS+'-steep',steep?1:0)}catch{}};
$('#styles').onclick=e=>{const b=e.target.closest('button');if(!b)return;const n=b.dataset.s;if(n==='steep')return setStyle(style,!steep);if(n!=='terrain'&&!MAP.hasKey()){$('#relief').hidden=true;go('settings');return toast('Topo50 and aerial need a free LINZ key. Paste it here.')}setStyle(n)};
$('#stage').addEventListener('pointerdown',e=>{if(!$('#relief').hidden&&!e.target.closest('#relief,#tools')){$('#relief').hidden=true;$('#hill').setAttribute('aria-expanded',false)}});
const ex=$('#ex'),setEx=()=>{$('#exo').textContent=`×${ex.value}`;if(mapOk)MAP.setEx(+ex.value)};ex.oninput=()=>{setEx();try{localStorage.setItem(LS+'-relief',ex.value)}catch{}};
try{ex.value=localStorage.getItem(LS+'-relief')||1.5}catch{}setEx();
const KEYMSG={bad:'LINZ did not accept the map key. Check it in Settings.',busy:'LINZ is busy. The map will fill in shortly.',gps:'Your position is not available right now.','gps-denied':'Location is blocked for this site. Allow it in your browser settings.'};
trips=STORE.live();refresh();STORE.init(pull);
MAP.start().then(()=>{mapOk=true;$('#load').hidden=true;MAP.onPin=k=>{if(!draw)go(k)};MAP.onKey=k=>toast(KEYMSG[k]);MAP.onDrag=(i,q)=>{if(draw&&draw.pts[i]){step(draw.pts.map((p,k)=>k===i?q:p));drawBar()}};
  MAP.onDetail=()=>{if(open&&$('#prof'))profile(open.startsWith('idea:')?IDEAS.find(i=>'idea:'+i.id===open).p:parse(cur().path))};
  $('#zin').onclick=()=>MAP.zoom(1);$('#zout').onclick=()=>MAP.zoom(-1);$('#home').onclick=()=>MAP.home();$('#tilt').onclick=()=>MAP.tilt();{const n=$('#north');let d=null; // the compass: click for north, drag to turn and tilt
    n.onpointerdown=e=>{d={x:e.clientX,y:e.clientY,far:0};n.setPointerCapture(e.pointerId);MAP.halt()};n.onpointermove=e=>{if(!d)return;const x=e.clientX-d.x,y=e.clientY-d.y;d.far+=Math.hypot(x,y);if(d.far<5)return;d.x=e.clientX;d.y=e.clientY;MAP.orbit(x*.6,-y*.4,null)};
    n.onpointerup=n.onpointercancel=()=>{const m=d&&d.far>=5;d=null;n.dataset.moved=m?'1':''};n.onclick=()=>{if(n.dataset.moved){n.dataset.moved='';return}MAP.north()}}$('#me').onclick=()=>MAP.locate();
  const turned=h=>{const flat=MAP.view.p<10,T=$('#tilt'),b=$('#north');if(T.textContent!==(flat?'3D':'2D')){T.textContent=flat?'3D':'2D';T.setAttribute('aria-label',flat?'Switch to tilted 3D view':'Switch to top-down view')}b.hidden=Math.abs(MAP.view.b)<2&&!matchMedia('(pointer:fine)').matches;b.firstChild.style.transform=`rotate(${h}rad)`};MAP.onTurn=turned;turned(0);
  setEx();setStyle(style,steep);refresh();openShared();
  if(!MAP.hasKey()&&!localStorage.getItem(LS+'-hint')){try{localStorage.setItem(LS+'-hint','1')}catch{}toast('Add a free LINZ key to see Topo50 and aerial maps.','Add key',()=>go('settings'))}
}).catch(e=>{console.error(e);$('#load').textContent='The map could not start in this browser. Your trip list still works; try a current version of Safari or Chrome for the map.'});
if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
}
