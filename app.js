(function(){
'use strict';
var $=function(s,el){return (el||document).querySelector(s)};
var esc=function(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};
var pad=function(n){return String(n).padStart(2,'0')};
var dstr=function(d){return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())};
var todayStr=function(){return dstr(new Date())};
var nowTime=function(){var d=new Date();return pad(d.getHours())+':'+pad(d.getMinutes())};
var parseD=function(s){return new Date(s+'T00:00:00')};
var fmtDate=function(s,o){return parseD(s).toLocaleDateString('en-GB',o||{weekday:'short',day:'numeric',month:'short',year:'numeric'})};
var fmtShort=function(s){return fmtDate(s,{day:'numeric',month:'short'})};
var fmtKm=function(n){return n==null?'—':Number(n).toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1})};
var fmt12=function(t){if(!t)return '—';var p=t.split(':').map(Number),h=p[0],m=p[1];return ((h+11)%12+1)+':'+pad(m)+' '+(h>=12?'PM':'AM')};
var round1=function(n){return Math.round(n*10)/10};
var uid=function(){return Date.now().toString(36)+Math.random().toString(36).slice(2,6)};
var monthLabel=function(k){var p=k.split('-');return new Date(+p[0],+p[1]-1,1).toLocaleDateString('en-GB',{month:'long',year:'numeric'})};
var shiftMonth=function(k,n){var p=k.split('-');var d=new Date(+p[0],+p[1]-1+n,1);return d.getFullYear()+'-'+pad(d.getMonth()+1)};
var shiftDay=function(s,n){var d=parseD(s);d.setDate(d.getDate()+n);return dstr(d)};
var byStart=function(a,b){return (a.date+a.sTime)<(b.date+b.sTime)?-1:1};

var S={
  profile:{name:'',phone:'',vehicle:'',plate:'',photo:''},
  pd:null, editing:false,
  months:{}, view:'today', date:todayStr(), mode:null, month:todayStr().slice(0,7),
  draft:{sTime:nowTime(),sKm:'',sArea:'',eTime:nowTime(),eKm:'',eArea:''},
  endId:null, err:{}, confirmDel:null,
  backend:'pending', loaded:false, slow:false, col:null, dl:null, busy:false,
  su:{name:'',email:''}, user:null, authReady:false, authView:'signup', recovery:false, cfgOk:true, cfgMsg:'', offlineUser:false, outbox:[], syncErr:'', syncing:false, synced:false, installEvt:null, diag:null, signedIn:true, lockMode:null, note:'', saving:false
};

/* ---------- Offline-first data: local cache + outbox, synced with Supabase ---------- */
var sb=null;
var BLANK={name:'',phone:'',vehicle:'',plate:'',photo:''};
var LASTUSER='roadlog.lastUser';
function cacheKey(){return 'roadlog.cache.'+(S.user?S.user.id:'none')}
function uuid(){
  if(window.crypto&&crypto.randomUUID)return crypto.randomUUID();
  var b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
  var h=Array.prototype.map.call(b,function(x){return ('0'+x.toString(16)).slice(-2)}).join('');
  return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
}
function fromRow(r){
  var sKm=Number(r.start_km),eKm=r.end_km==null?null:Number(r.end_km);
  return {id:r.id,date:r.trip_date,sTime:String(r.start_time||'').slice(0,5),sKm:sKm,sArea:r.start_area,
    eDate:r.end_date||null,eTime:r.end_time?String(r.end_time).slice(0,5):null,eKm:eKm,eArea:r.end_area||null,
    km:r.km!=null?Number(r.km):(eKm!=null?round1(eKm-sKm):null),ex:!!r.is_example};
}
function toRow(t){
  return {id:t.id,trip_date:t.date,start_time:t.sTime,start_km:t.sKm,start_area:t.sArea,
    end_date:t.eDate||null,end_time:t.eTime||null,end_km:t.eKm,end_area:t.eArea||null,is_example:!!t.ex};
}
function addLocal(t){var k=t.date.slice(0,7);(S.months[k]=S.months[k]||[]).push(t)}
function removeLocal(id){Object.keys(S.months).forEach(function(k){S.months[k]=S.months[k].filter(function(t){return t.id!==id})})}
function fromProfile(p){return {name:p.full_name||'',phone:p.phone||'',vehicle:p.vehicle||'',plate:p.plate||'',photo:p.avatar||''}}

/* cache */
function saveCache(){
  if(!S.user)return;
  try{localStorage.setItem(cacheKey(),JSON.stringify({v:1,trips:allTrips(),profile:S.profile,outbox:S.outbox}))}catch(e){
    if(!saveCache.warned){saveCache.warned=true;toast('This phone is out of storage space. Free some space so RoadLog can keep saving.')}}
}
function loadCache(){
  S.months={};S.profile=Object.assign({},BLANK);S.outbox=[];
  try{
    var c=JSON.parse(localStorage.getItem(cacheKey())||'null');
    if(c){(c.trips||[]).forEach(addLocal);S.profile=Object.assign({},BLANK,c.profile||{});S.outbox=c.outbox||[]}
  }catch(e){}
}
function rememberUser(){
  try{localStorage.setItem(LASTUSER,JSON.stringify({id:S.user.id,email:S.user.email,name:(S.user.user_metadata&&S.user.user_metadata.full_name)||''}))}catch(e){}
}
function readLastUser(){try{return JSON.parse(localStorage.getItem(LASTUSER)||'null')}catch(e){return null}}

/* outbox: changes waiting to be sent to Supabase */
function enqueue(op){
  var o=S.outbox;
  if(op.t==='trip')o=o.filter(function(x){return !(x.t==='trip'&&x.row.id===op.row.id)});
  else if(op.t==='del')o=o.filter(function(x){return !((x.t==='trip'&&x.row.id===op.id)||(x.t==='del'&&x.id===op.id))});
  else if(op.t==='profile')o=o.filter(function(x){return x.t!=='profile'});
  o.push(op);S.outbox=o;saveCache();updateBanner();renderChrome();flush();
}
function applyOutbox(){
  S.outbox.forEach(function(op){
    if(op.t==='trip'){removeLocal(op.row.id);addLocal(fromRow(op.row))}
    else if(op.t==='del')removeLocal(op.id);
    else if(op.t==='profile')S.profile=fromProfile(op.row);
  });
}
function isNet(e){
  var m=String((e&&e.message)||'');
  return !navigator.onLine||/failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout/i.test(m);
}
function explain(e){
  var m=String((e&&e.message)||'Unknown error');
  if(/relation .* does not exist|schema cache|could not find the table/i.test(m))return m+' The database tables are missing. Run schema.sql in the Supabase SQL Editor.';
  if(/permission denied for (table|schema)/i.test(m))return m+'. Supabase has not given the app permission to use this table. Run the GRANT lines at the bottom of schema.sql in the Supabase SQL Editor.';
  if(/row-level security|violates row/i.test(m))return m+' The security rules are missing or wrong. Run schema.sql again.';
  if(/jwt|expired|not authenticated|invalid token/i.test(m))return m+' Log out and log in again.';
  if(/invalid api key|apikey/i.test(m))return m+' Check the anon key in config.js.';
  return m;
}
var flushing=false;
async function flush(){
  if(flushing||!sb||!S.user||S.offlineUser||!navigator.onLine||!S.outbox.length)return;
  flushing=true;S.syncing=true;updateBanner();renderChrome();
  try{
    while(S.outbox.length){
      var op=S.outbox[0],r;
      if(op.t==='trip')r=await sb.from('trips').upsert(Object.assign({user_id:S.user.id},op.row),{onConflict:'id'});
      else if(op.t==='del')r=await sb.from('trips').delete().eq('id',op.id);
      else r=await sb.from('profiles').upsert(op.row);
      if(r.error){S.syncErr=isNet(r.error)?'':explain(r.error);break}
      S.outbox.shift();S.syncErr='';saveCache();
    }
  }catch(e){S.syncErr=isNet(e)?'':explain(e)}
  flushing=false;S.syncing=false;saveCache();updateBanner();renderChrome();
}
var lastDown=0;
async function syncDown(force){
  if(!sb||!S.user||S.offlineUser||!navigator.onLine)return;
  if(!force&&Date.now()-lastDown<15000)return;
  lastDown=Date.now();
  await flush();
  try{
    var rows=[],from=0,step=1000;
    for(;;){
      var r=await sb.from('trips').select('*').order('trip_date').order('start_time').range(from,from+step-1);
      if(r.error)throw r.error;
      rows=rows.concat(r.data);if(r.data.length<step)break;from+=step;
    }
    var p=await sb.from('profiles').select('*').eq('id',S.user.id).maybeSingle();
    if(p.error)throw p.error;
    S.months={};rows.forEach(function(x){addLocal(fromRow(x))});
    var meta=S.user.user_metadata||{};
    S.profile=p.data?fromProfile(p.data):Object.assign({},BLANK,{name:meta.full_name||''});
    applyOutbox();saveCache();
    if(!S.outbox.length)S.syncErr='';
  }catch(e){if(!isNet(e))S.syncErr=explain(e)}
  render();
}
function updateBanner(){
  var el=$('#syncBanner');if(!el)return;
  var n=S.outbox.length,h='',plural=n===1?'change is':'changes are';
  if(!S.user||!S.cfgOk){el.innerHTML='';return}
  if(S.syncErr)h='<div class="banner warn"><span><b>Could not sync.</b> '+esc(S.syncErr)+(n?' Your '+n+' '+plural+' safe on this phone.':'')+'</span><button class="btn sm ghost" data-sync="retry">Try again</button></div>';
  else if(!navigator.onLine)h='<div class="banner"><span><b>You are offline.</b> Keep adding journeys. '+(n?n+' '+plural+' saved on this phone and will sync automatically.':'They sync automatically when you are back online.')+'</span></div>';
  else if(n)h='<div class="banner"><span><b>Syncing…</b> '+n+' '+plural+' on the way to your account.</span></div>';
  el.innerHTML=h;
}
async function onSession(session){
  if(!session){
    if(S.offlineUser&&!navigator.onLine)return;
    var was=!!S.user;
    S.user=null;S.offlineUser=false;S.months={};S.profile=Object.assign({},BLANK);S.outbox=[];S.loaded=false;S.saving=false;S.recovery=false;S.synced=false;
    S.view='today';S.editing=false;S.lockMode=null;S.mode=null;S.err={};if(was)S.authView='login';S.backend='pending';S.syncErr='';
    S.draft={sTime:nowTime(),sKm:'',sArea:'',eTime:nowTime(),eKm:'',eArea:''};
    updateBanner();render();return;
  }
  var same=!!S.user&&S.user.id===session.user.id;
  S.user=session.user;S.offlineUser=false;S.backend='db';rememberUser();
  if(same&&S.synced){if(S.recovery)render();return}
  if(!same){S.err={};loadCache();S.loaded=true;S.saving=false;S.view='today';render();updateBanner()}
  S.synced=true;
  await syncDown(true);S.saving=false;render();
}
function init(){
  try{S.authView=localStorage.getItem('roadlog.seen')?'login':'signup'}catch(e){S.authView='signup'}
  var cfg=window.ROADLOG_CONFIG||{};
  if(!window.supabase){S.cfgOk=false;S.cfgMsg='files';S.authReady=true;render();return}
  if(!cfg.SUPABASE_URL||!cfg.SUPABASE_ANON_KEY||/YOUR/.test(cfg.SUPABASE_URL+cfg.SUPABASE_ANON_KEY)){S.cfgOk=false;S.authReady=true;render();return}
  sb=window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY);
  /* open instantly from this phone's saved copy, even with no internet */
  var lu=readLastUser();
  if(lu&&lu.id){
    S.user={id:lu.id,email:lu.email,user_metadata:{full_name:lu.name}};S.offlineUser=true;S.backend='db';
    loadCache();S.loaded=true;S.authReady=true;
  }
  sb.auth.onAuthStateChange(function(ev,session){
    if(ev==='PASSWORD_RECOVERY')S.recovery=true;
    setTimeout(function(){S.authReady=true;onSession(session)},0);
  });
  window.addEventListener('online',function(){updateBanner();renderChrome();flush().then(function(){syncDown(true)})});
  window.addEventListener('offline',function(){updateBanner();renderChrome()});
  document.addEventListener('visibilitychange',function(){if(document.visibilityState==='visible'){flush().then(function(){syncDown(false)})}});
  setInterval(function(){if(S.outbox.length)flush()},30000);
}

/* ---------- data helpers ---------- */
function allTrips(){var a=[];Object.keys(S.months).forEach(function(k){a=a.concat(S.months[k]||[])});return a}
function openTrips(){return allTrips().filter(function(t){return t.eKm==null}).sort(byStart)}
function tripsOn(d){return (S.months[d.slice(0,7)]||[]).filter(function(t){return t.date===d}).sort(byStart)}
function lastReading(){var a=allTrips().sort(byStart);if(!a.length)return null;var t=a[a.length-1];return t.eKm!=null?t.eKm:t.sKm}
function areas(){var s={};allTrips().forEach(function(t){if(t.sArea)s[t.sArea]=1;if(t.eArea)s[t.eArea]=1});return Object.keys(s).sort()}
function curMode(){return S.mode||(openTrips().length?'end':'start')}
function curEnd(){var o=openTrips();return o.find(function(t){return t.id===S.endId})||o[o.length-1]||null}
function toast(m){var t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(function(){t.classList.remove('on')},3200)}

/* ---------- components ---------- */
function odo(v,size,unit){
  var ok=v!=null&&isFinite(v);
  var s=ok?Math.abs(v).toFixed(1):'0.0';var p=s.split('.');
  var ip=p[0];while(ip.length<5)ip='0'+ip;
  var lit=false,h='';
  for(var i=0;i<ip.length;i++){
    if(ip[i]!=='0'||i===ip.length-1)lit=true;
    h+='<i class="'+((lit&&ok)?'':'dim')+'">'+ip[i]+'</i>';
  }
  h+='<s></s><i class="'+(ok?'tenth':'dim')+'">'+p[1]+'</i>';
  if(unit!==false)h+='<u>KM</u>';
  return '<span class="odo '+(size||'')+'" role="img" aria-label="'+(ok?fmtKm(v)+' kilometers':'no distance yet')+'">'+h+'</span>';
}
function initials(n){var p=String(n||'').trim().split(/\s+/).filter(Boolean);if(!p.length)return 'RL';return ((p[0][0]||'')+(p.length>1?p[p.length-1][0]:'')).toUpperCase()}
function avatar(p,lg){
  if(p.photo)return '<img class="avatar'+(lg?' lg':'')+'" src="'+esc(p.photo)+'" alt="Profile photo">';
  return '<span class="avatar'+(lg?' lg':'')+'" aria-hidden="true">'+esc(initials(p.name))+'</span>';
}
var ICON={
  today:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17h14M6 17l1.6-6.2A2 2 0 0 1 9.5 9.3h5a2 2 0 0 1 1.9 1.5L18 17M8 17v2M16 17v2"/><circle cx="8.5" cy="14" r=".6"/><circle cx="15.5" cy="14" r=".6"/></svg>',
  report:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/></svg>',
  profile:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>'
};

/* ---------- views ---------- */
function viewToday(){
  var mode=curMode(),open=openTrips(),day=tripsOn(S.date),dayKm=0;
  day.forEach(function(t){if(t.km!=null)dayKm+=t.km});
  var old=open.filter(function(t){return t.date!==S.date});
  var h='<div class="dateRow"><div class="field"><label class="eyebrow" for="dateIn">Date of information</label>'+
    '<input class="inp" type="date" id="dateIn" value="'+S.date+'"></div>'+
    '<div class="shift"><button class="btn ghost" data-act="day" data-n="-1" aria-label="Previous day">‹</button>'+
    '<button class="btn ghost" data-act="day" data-n="0">Today</button>'+
    '<button class="btn ghost" data-act="day" data-n="1" aria-label="Next day">›</button></div></div>';
  if(!S.profile.name&&S.loaded)h+='<div class="banner"><span><b>Welcome to RoadLog.</b> Add your name and vehicle so your report is ready to share.</span><button class="btn sm ghost" data-act="tab" data-v="profile">Set up profile</button></div>';
  if(S.loaded&&!S.signedIn)h+='<div class="banner"><span><b>Not signed in.</b> Journeys are saved in this browser only. Open RoadLog from claude.ai while signed in to get your own private account.</span></div>';
  h+='<div class="cols"><div>';
  h+='<div class="seg" role="tablist" aria-label="Journey step">'+
    '<button class="s" role="tab" data-act="mode" data-m="start" aria-selected="'+(mode==='start')+'"><b>Car start</b><small>Journey begins</small></button>'+
    '<button class="e" role="tab" data-act="mode" data-m="end" aria-selected="'+(mode==='end')+'"><b>Car end</b><small>'+(open.length?open.length+' running':'Journey ends')+'</small></button></div>';
  h+=mode==='start'?formStart():formEnd();
  h+='</div><div>';
  h+='<div class="listHead"><h3>Journeys on '+esc(fmtShort(S.date))+'</h3><span class="muted">'+(day.length?fmtKm(round1(dayKm))+' km':'')+'</span></div>';
  if(old.length&&mode!=='end')h+='<div class="banner"><span><b>'+old.length+' journey'+(old.length>1?'s':'')+' still running</b> from an earlier day.</span><button class="btn sm ghost" data-act="mode" data-m="end">End it</button></div>';
  if(!S.loaded)h+='<div class="empty">Loading your journeys…</div>';
  else if(!day.length){
    h+='<div class="empty"><span>No journeys recorded for this date.</span>'+(allTrips().length?'':'<button class="link" data-act="examples">Try it with example journeys</button>')+'</div>';
  }else{
    h+='<ul class="trips">'+day.map(tripCard).join('')+'</ul>';
  }
  if(allTrips().some(function(t){return t.ex}))h+='<p class="note"><button class="link danger" data-act="rmex">Remove example journeys</button></p>';
  h+='</div></div>';
  return h;
}
function tripCard(t){
  var run=t.eKm==null;
  var confirm=S.confirmDel===t.id;
  return '<li class="trip"><div class="r1"><div><div class="route">'+esc(t.sArea||'—')+' → '+esc(run?'…':(t.eArea||'—'))+'</div>'+
    '<div class="times">'+fmt12(t.sTime)+' – '+(run?'running':fmt12(t.eTime)+(t.eDate&&t.eDate!==t.date?' ('+esc(fmtShort(t.eDate))+')':''))+'</div></div>'+
    '<div class="kmv">'+(run?'—':fmtKm(t.km))+'<small>km</small></div></div>'+
    '<div class="read">'+fmtKm(t.sKm)+' → '+(run?'…':fmtKm(t.eKm))+'</div>'+
    '<div class="foot"><span class="chip'+(run?' run':'')+'">'+(run?'Running':'Completed')+(t.ex?' · example':'')+'</span>'+
    '<button class="link'+(confirm?' danger':'')+'" data-act="del" data-id="'+t.id+'">'+(confirm?'Tap again to delete':'Delete')+'</button></div></li>';
}
function datalist(){return '<datalist id="areaList">'+areas().map(function(a){return '<option value="'+esc(a)+'">'}).join('')+'</datalist>'}
function formStart(){
  var d=S.draft,last=lastReading();
  return '<form class="card form" id="startForm" novalidate>'+
    '<div class="field"><label for="sTime">Journey start time</label><div class="timeRow"><input class="inp" type="time" id="sTime" data-draft="sTime" value="'+esc(d.sTime)+'" required><button type="button" class="btn ghost sm" data-act="now" data-f="sTime">Now</button></div></div>'+
    '<div class="field"><label for="sKm">Start time meter reading</label><div class="with"><input class="inp" type="number" id="sKm" data-draft="sKm" inputmode="decimal" step="0.1" min="0" placeholder="e.g. 18420.0" value="'+esc(d.sKm)+'" required><em>km</em></div>'+
    (last!=null?'<div class="hint">Last recorded reading: '+fmtKm(last)+' km <button type="button" class="link" data-act="uselast">Use it</button></div>':'')+'</div>'+
    '<div class="field"><label for="sArea">Start area</label><input class="inp" type="text" id="sArea" data-draft="sArea" list="areaList" autocomplete="off" placeholder="e.g. Mirpur" value="'+esc(d.sArea)+'" required></div>'+datalist()+
    '<p class="err" id="err" role="alert">'+esc(S.err.start||'')+'</p>'+
    '<button class="btn" type="submit">Save journey start</button></form>';
}
function formEnd(){
  var open=openTrips(),t=curEnd(),d=S.draft;
  if(!t)return '<div class="card form"><h3>No journey is running</h3><p class="muted" style="margin:0">Record a car start first. The end form unlocks once a journey has begun.</p><div><button class="btn" data-act="mode" data-m="start">Go to Car start</button></div></div>';
  var sel=open.length>1?'<div class="field"><label for="endSel">Journey to end</label><select class="inp" id="endSel">'+open.map(function(o){return '<option value="'+o.id+'"'+(o.id===t.id?' selected':'')+'>'+esc(fmtShort(o.date)+' · '+fmt12(o.sTime)+' · '+(o.sArea||'—'))+'</option>'}).join('')+'</select></div>':'';
  var km=parseFloat(d.eKm),val=isFinite(km)&&km>=t.sKm?round1(km-t.sKm):null;
  return '<form class="card form" id="endForm" novalidate>'+sel+
    '<div class="ctx"><span><b>Started</b> '+esc(fmtDate(t.date))+', '+fmt12(t.sTime)+'</span><span><b>From</b> '+esc(t.sArea||'—')+' at '+fmtKm(t.sKm)+' km</span></div>'+
    '<div class="field"><label for="eTime">Journey end time</label><div class="timeRow"><input class="inp" type="time" id="eTime" data-draft="eTime" value="'+esc(d.eTime)+'" required><button type="button" class="btn ghost sm" data-act="now" data-f="eTime">Now</button></div></div>'+
    '<div class="field"><label for="eKm">End time meter reading</label><div class="with"><input class="inp" type="number" id="eKm" data-draft="eKm" inputmode="decimal" step="0.1" min="0" placeholder="Above '+fmtKm(t.sKm)+'" value="'+esc(d.eKm)+'" required><em>km</em></div></div>'+
    '<div class="field"><label for="eArea">End area</label><input class="inp" type="text" id="eArea" data-draft="eArea" list="areaList" autocomplete="off" placeholder="e.g. Motijheel" value="'+esc(d.eArea)+'" required></div>'+datalist()+
    '<div class="kmBox"><div class="lab"><span>Total kilometers of journey</span><span class="muted" id="kmNote">'+kmNote(t,km)+'</span></div><div id="kmOut">'+odo(val,'lg')+'</div></div>'+
    '<p class="err" id="err" role="alert">'+esc(S.err.end||'')+'</p>'+
    '<button class="btn end" type="submit">Save journey end</button></form>';
}
function kmNote(t,km){if(!isFinite(km))return 'End reading − start reading';if(km<t.sKm)return 'End reading is lower than '+fmtKm(t.sKm);return fmtKm(km)+' − '+fmtKm(t.sKm)}
function updateKm(){
  var t=curEnd();if(!t)return;var km=parseFloat(S.draft.eKm);
  var val=isFinite(km)&&km>=t.sKm?round1(km-t.sKm):null;
  var o=$('#kmOut'),n=$('#kmNote');if(o)o.innerHTML=odo(val,'lg');if(n)n.textContent=kmNote(t,km);
}

function viewReport(){
  var trips=(S.months[S.month]||[]).slice().sort(byStart);
  var done=trips.filter(function(t){return t.km!=null});
  var total=round1(done.reduce(function(a,t){return a+t.km},0));
  var days={};trips.forEach(function(t){days[t.date]=1});var nd=Object.keys(days).length;
  var h='<div class="repHead"><div class="monthNav"><button class="btn ghost sm" data-act="month" data-n="-1" aria-label="Previous month">‹</button><h2>'+esc(monthLabel(S.month))+'</h2><button class="btn ghost sm" data-act="month" data-n="1" aria-label="Next month">›</button></div>'+
    '<button class="btn" data-act="pdf"'+(trips.length&&!S.busy?'':' disabled')+'>'+(S.busy?'Preparing PDF…':'Download PDF report')+'</button></div>';
  h+='<div class="stats"><div class="card"><div class="eyebrow" style="margin-bottom:10px">Total distance this month</div>'+odo(total,'lg')+'</div>'+
    '<div class="statGrid"><div class="stat"><span class="eyebrow">Journeys</span><b>'+trips.length+'</b></div>'+
    '<div class="stat"><span class="eyebrow">Days driven</span><b>'+nd+'</b></div>'+
    '<div class="stat"><span class="eyebrow">Avg km / day</span><b>'+(nd?fmtKm(round1(total/nd)):'—')+'</b></div></div></div>';
  if(!trips.length){
    h+='<div class="empty"><span>No journeys recorded in '+esc(monthLabel(S.month))+'.</span>'+(allTrips().length?'':'<button class="link" data-act="examples">Try it with example journeys</button>')+'</div>';
  }else{
    h+='<div class="tableWrap"><table><thead><tr><th>Date</th><th>Start</th><th class="n">Start reading</th><th>Start area</th><th>End</th><th class="n">End reading</th><th>End area</th><th class="n">Km</th></tr></thead><tbody>'+
    trips.map(function(t){var run=t.eKm==null;
      return '<tr><td>'+esc(fmtDate(t.date,{weekday:'short',day:'numeric',month:'short'}))+'</td><td>'+fmt12(t.sTime)+'</td><td class="n">'+fmtKm(t.sKm)+'</td><td>'+esc(t.sArea||'—')+'</td>'+
      '<td>'+(run?'<span class="chip run">Running</span>':fmt12(t.eTime))+'</td><td class="n">'+(run?'—':fmtKm(t.eKm))+'</td><td>'+esc(run?'—':(t.eArea||'—'))+'</td><td class="n">'+(run?'—':fmtKm(t.km))+'</td></tr>'}).join('')+
    '</tbody><tfoot><tr><td colspan="7">Total distance</td><td class="n">'+fmtKm(total)+'</td></tr></tfoot></table></div>';
    if(trips.length>done.length)h+='<p class="note">Journeys that are still running are not counted in the total.</p>';
  }
  return h;
}

function viewProfile(){
  var p=S.profile;
  if(!S.editing){
    return '<div class="profile"><div class="card"><div class="pHead">'+avatar(p,true)+'<div><div class="eyebrow">Driver</div><h2>'+esc(p.name||'Add your name')+'</h2></div></div>'+
      '<dl class="dl"><div><dt>Email</dt><dd>'+esc((S.user&&S.user.email)||'Not added')+'</dd></div><div><dt>Phone</dt><dd>'+esc(p.phone||'Not added')+'</dd></div><div><dt>Vehicle</dt><dd>'+esc(p.vehicle||'Not added')+'</dd></div><div><dt>Registration number</dt><dd>'+esc(p.plate||'Not added')+'</dd></div></dl>'+
      '<div class="actions" style="margin-top:20px"><button class="btn" data-act="editp">Edit profile</button></div></div>'+
      accountCards()+'</div>';
  }
  var d=S.pd;
  return '<div class="profile"><form class="card form" id="profForm" novalidate>'+
    '<div class="photoRow">'+avatar(d,true)+'<div class="acts"><label class="btn ghost sm" for="photoIn" tabindex="0" role="button">Upload photo</label><input class="visually" type="file" id="photoIn" accept="image/*">'+(d.photo?'<button type="button" class="btn ghost sm" data-act="rmphoto">Remove</button>':'')+'</div></div>'+
    '<div class="field"><label for="pName">Full name</label><input class="inp" id="pName" data-pd="name" autocomplete="name" value="'+esc(d.name)+'"></div>'+
    '<div class="field"><label for="pPhone">Phone</label><input class="inp" id="pPhone" data-pd="phone" type="tel" autocomplete="tel" value="'+esc(d.phone)+'"></div>'+
    '<div class="row2"><div class="field"><label for="pVeh">Vehicle</label><input class="inp" id="pVeh" data-pd="vehicle" placeholder="e.g. Toyota Axio" value="'+esc(d.vehicle)+'"></div>'+
    '<div class="field"><label for="pPlate">Registration number</label><input class="inp" id="pPlate" data-pd="plate" value="'+esc(d.plate)+'"></div></div>'+
    '<p class="err" id="err" role="alert">'+esc(S.err.profile||'')+'</p>'+
    '<div class="actions"><button class="btn" type="submit">Save profile</button><button class="btn ghost" type="button" data-act="cancelp">Cancel</button></div></form></div>';
}

function pwField(id,label,hint,ac){return '<div class="field"><label for="'+id+'">'+label+'</label><input class="inp" type="password" id="'+id+'" autocomplete="'+ac+'">'+(hint?'<div class="hint">'+hint+'</div>':'')+'</div>'}
function txtField(id,label,type,ac,key,ph){return '<div class="field"><label for="'+id+'">'+label+'</label><input class="inp" type="'+type+'" id="'+id+'" autocomplete="'+ac+'" data-su="'+key+'" value="'+esc(S.su[key]||'')+'"'+(ph?' placeholder="'+ph+'"':'')+'></div>'}
async function installCheck(){
  var out=[],add=function(l,g,d){out.push({l:l,g:g,d:d||''})},ua=navigator.userAgent;
  add('Page is secure (https)',location.protocol==='https:'||location.hostname==='localhost','The address must start with https://');
  var inapp=/FBAN|FBAV|Instagram|WhatsApp|Line\/|Messenger|Snapchat|TikTok|; wv\)/i.test(ua);
  add('Opened in a normal browser',!inapp,'This looks like an app browser (for example opened from WhatsApp or Facebook). Open the link in Chrome on Android or Safari on iPhone.');
  try{
    var ml=document.querySelector('link[rel=manifest]'),mr=await fetch(ml.href,{cache:'no-store'}),mj=await mr.json();
    add('manifest.json loads',!!(mr.ok&&mj&&mj.name),'');
  }catch(e){add('manifest.json loads',false,'Open your-site/manifest.json in the browser. It must show text starting with {, not the app. Upload manifest.json again.')}
  var icons=['icon-192.png','icon-512.png'];
  for(var i=0;i<icons.length;i++){
    try{var r=await fetch(icons[i],{cache:'no-store'});add(icons[i]+' loads',r.ok&&/image\/png/.test(r.headers.get('content-type')||''),'Open your-site/'+icons[i]+' in the browser. It must show the icon. Upload that icon file again (it sits next to index.html).')}
    catch(e){add(icons[i]+' loads',false,'Upload that icon file again (it sits next to index.html).')}
  }
  var reg=null;try{reg=navigator.serviceWorker&&await navigator.serviceWorker.getRegistration()}catch(e){}
  add('Offline file (sw.js) is active',!!(reg&&reg.active),'Reload the page once with internet. If it stays red, open your-site/sw.js: it must show JavaScript, not the app.');
  var ios=/iphone|ipad|ipod/i.test(ua);
  add(ios?'iPhone: use Safari, Share, Add to Home Screen':'Browser offers the install prompt',ios?true:!!S.installEvt,ios?'':'Chrome shows the prompt only after the checks above pass. Wait a few seconds, reload, or use the browser menu: Install app.');
  S.diag=out;render();
}
function installCard(){
  var standalone=(window.matchMedia&&matchMedia('(display-mode: standalone)').matches)||navigator.standalone;
  if(standalone)return '';
  var ios=/iphone|ipad|ipod/i.test(navigator.userAgent);
  var body=S.installEvt?'<button class="btn" data-act="install">Install RoadLog</button>':
    ios?'<p class="muted" style="margin:0">In Safari, tap the Share button, then <b>Add to Home Screen</b>.</p>':
    '<p class="muted" style="margin:0">Open your browser menu and choose <b>Install app</b> or <b>Add to Home screen</b>.</p>';
  var dg='';
  if(S.diag)dg='<ul class="trips">'+S.diag.map(function(x){return '<li class="trip"><div class="r1"><span class="route">'+esc(x.l)+'</span><span class="chip'+(x.g?'':' run')+'">'+(x.g?'OK':'Fix')+'</span></div>'+(x.g||!x.d?'':'<div class="times">'+esc(x.d)+'</div>')+'</li>'}).join('')+'</ul>';
  return '<div class="card form"><div><div class="eyebrow">Phone app</div><h3 style="margin:8px 0 6px">Install RoadLog</h3><p class="muted" style="margin:0">Add RoadLog to your home screen. It opens like an app and works without internet.</p></div>'+body+
    '<div><button class="link" data-act="diag">Check why install is not available</button></div>'+dg+'</div>';
}
function accountCards(){
  var h='<div class="card"><div class="eyebrow">Your RoadLog account</div><h3 style="margin:8px 0 6px;overflow-wrap:anywhere">'+esc((S.user&&S.user.email)||'')+'</h3><p class="muted" style="margin:0">Your journeys and profile are stored securely and only you can see them.</p></div>';
  h+='<div class="card form"><div><div class="eyebrow">Password</div><h3 style="margin:8px 0 6px">Keep your account secure</h3><p class="muted" style="margin:0">You log in with your email and this password.</p></div>';
  if(S.lockMode==='change'){
    h+='<form class="form" id="pwForm" novalidate>'+pwField('pwA','Current password','','current-password')+pwField('pwB','New password','At least 8 characters','new-password')+pwField('pwC','Confirm new password','','new-password')+
      '<p class="err" role="alert">'+esc(S.err.lock||'')+'</p><div class="actions"><button class="btn" type="submit"'+(S.saving?' disabled':'')+'>Save password</button><button class="btn ghost" type="button" data-act="lockmode" data-m="">Cancel</button></div></form>';
  }else{
    h+='<div class="actions"><button class="btn ghost" data-act="lockmode" data-m="change">Change password</button><button class="btn" data-act="locknow">Log out</button></div>';
  }
  return h+'</div>'+installCard();
}
function viewConfig(){if(S.cfgMsg==='files')return '<div class="lock"><div class="card form"><h2>Needs internet once</h2><p class="muted" style="margin:0">RoadLog could not load its required files. Connect to the internet, then reload the page.</p></div></div>';return '<div class="lock"><div class="card form"><h2>Connect Supabase</h2><p class="muted" style="margin:0">Open <b>config.js</b>, paste your Supabase project URL and anon key, then reload this page. The README lists every setup step.</p></div></div>'}
function viewAuth(kind){
  var btn=function(t){return '<button class="btn" type="submit"'+(S.saving?' disabled':'')+'>'+(S.saving?'Please wait…':t)+'</button>'};
  var err='<p class="err" role="alert">'+esc(S.err.gate||'')+'</p>';
  var link=function(t,v){return '<button type="button" class="link" data-act="auth" data-v="'+v+'" style="justify-self:center">'+t+'</button>'};
  if(kind==='signup')return '<div class="lock"><form class="card form" id="signupForm" novalidate><div class="center"><h2>Create your account</h2><p class="muted" style="margin:0">Keep your daily car journeys in one private logbook.</p></div>'+
    txtField('suName','Full name','text','name','name')+txtField('suEmail','Gmail address','email','email','email','you@gmail.com')+
    pwField('suPw','Password','At least 8 characters','new-password')+pwField('suPw2','Confirm password','','new-password')+err+btn('Create account')+link('Already have an account? Log in','login')+'</form></div>';
  if(kind==='confirm')return '<div class="lock"><div class="card form"><div class="center"><h2>Check your email</h2><p class="muted" style="margin:0">We sent a confirmation link to <b>'+esc(S.su.email)+'</b>. Open it to finish creating your account, then log in.</p></div>'+link('Back to log in','login')+'</div></div>';
  if(kind==='forgot')return '<div class="lock"><form class="card form" id="forgotForm" novalidate><div class="center"><h2>Reset your password</h2><p class="muted" style="margin:0">Enter your email and we will send you a link to choose a new password.</p></div>'+
    txtField('fgEmail','Email','email','email','email')+(S.note?'<p class="hint" role="status">'+esc(S.note)+'</p>':'')+err+btn('Send reset link')+link('Back to log in','login')+'</form></div>';
  if(kind==='recovery')return '<div class="lock"><form class="card form" id="recoveryForm" novalidate><div class="center"><h2>Choose a new password</h2></div>'+
    pwField('rcPw','New password','At least 8 characters','new-password')+pwField('rcPw2','Confirm new password','','new-password')+err+btn('Save new password')+'</form></div>';
  return '<div class="lock"><form class="card form" id="loginForm" novalidate><div class="center"><h2>Log in to RoadLog</h2></div>'+
    txtField('lgEmail','Email','email','email','email')+pwField('lgPw','Password','','current-password')+err+btn('Log in')+link('Forgot password?','forgot')+link('New here? Create an account','signup')+'</form></div>';
}
var EMAILRE=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function gv(i){var e=$('#'+i);return e?e.value:''}
function authMsg(e){
  var m=String((e&&e.message)||'');
  if(/invalid login/i.test(m))return 'The email or password is not correct.';
  if(/not confirmed/i.test(m))return 'Confirm your email first. Open the link we sent to your inbox.';
  if(/already registered|already been registered/i.test(m))return 'An account with this email already exists. Log in instead.';
  if(/rate limit|too many/i.test(m)||(e&&e.status===429))return 'Too many attempts. Wait a minute and try again.';
  if(/password/i.test(m))return m;
  return 'Something went wrong. Check your connection and try again.';
}
function home(){return location.origin+location.pathname}
async function submitSignup(){
  var name=(S.su.name||'').trim(),email=(S.su.email||'').trim().toLowerCase(),a=gv('suPw'),b=gv('suPw2');S.err.gate='';
  if(!name)S.err.gate='Enter your full name.';
  else if(!EMAILRE.test(email))S.err.gate='Enter a valid email address, for example name@gmail.com.';
  else if(a.length<8)S.err.gate='Use a password with at least 8 characters.';
  else if(a!==b)S.err.gate='The two passwords do not match.';
  if(S.err.gate)return render();
  S.saving=true;render();
  var r=await sb.auth.signUp({email:email,password:a,options:{data:{full_name:name},emailRedirectTo:home()}});
  if(r.error){S.saving=false;S.err.gate=authMsg(r.error);return render()}
  try{localStorage.setItem('roadlog.seen','1')}catch(e){}
  S.su.email=email;
  if(!r.data.session){S.saving=false;S.authView='confirm';render()}
  /* with email confirmation off, onAuthStateChange signs the user in */
}
async function submitLogin(){
  var email=(S.su.email||'').trim().toLowerCase(),pw=gv('lgPw');S.err.gate='';
  if(!EMAILRE.test(email)||!pw){S.err.gate='Enter your email and password.';return render()}
  S.saving=true;render();
  var r=await sb.auth.signInWithPassword({email:email,password:pw});
  if(r.error){S.saving=false;S.err.gate=authMsg(r.error);return render()}
  try{localStorage.setItem('roadlog.seen','1')}catch(e){}
}
async function submitForgot(){
  var email=(S.su.email||'').trim().toLowerCase();S.err.gate='';S.note='';
  if(!EMAILRE.test(email)){S.err.gate='Enter a valid email address.';return render()}
  S.saving=true;render();
  var r=await sb.auth.resetPasswordForEmail(email,{redirectTo:home()});
  S.saving=false;
  if(r.error)S.err.gate=authMsg(r.error);else S.note='If an account exists for '+email+', a reset link is on its way.';
  render();
}
async function submitRecovery(){
  var a=gv('rcPw'),b=gv('rcPw2');S.err.gate='';
  if(a.length<8)S.err.gate='Use a password with at least 8 characters.';
  else if(a!==b)S.err.gate='The two passwords do not match.';
  if(S.err.gate)return render();
  S.saving=true;render();
  var r=await sb.auth.updateUser({password:a});
  S.saving=false;
  if(r.error){S.err.gate=authMsg(r.error);return render()}
  S.recovery=false;S.view='today';toast('Password updated.');render();
}
async function submitPw(){
  var a=gv('pwA'),b=gv('pwB'),c=gv('pwC');S.err.lock='';
  if(!a)S.err.lock='Enter your current password.';
  else if(b.length<8)S.err.lock='Use at least 8 characters.';
  else if(b!==c)S.err.lock='The two passwords do not match.';
  if(S.err.lock)return render();
  S.saving=true;
  var v=await sb.auth.signInWithPassword({email:S.user.email,password:a});
  if(v.error){S.saving=false;S.err.lock='The current password is not correct.';return render()}
  var r=await sb.auth.updateUser({password:b});
  S.saving=false;
  if(r.error){S.err.lock=authMsg(r.error);return render()}
  S.lockMode=null;toast('Password changed.');render();
}
async function logout(){
  if(S.outbox.length){
    await flush();
    if(S.outbox.length){toast('Some changes have not synced yet. Connect to the internet and wait for them to sync, then log out.');return}
  }
  try{localStorage.removeItem(LASTUSER);localStorage.removeItem(cacheKey())}catch(e){}
  S.offlineUser=false;
  var r=null;try{r=await sb.auth.signOut()}catch(e){r={error:e}}
  if(r&&r.error){
    try{Object.keys(localStorage).forEach(function(k){if(/^sb-.*-auth-token/.test(k))localStorage.removeItem(k)})}catch(e){}
    onSession(null);
  }
}

/* ---------- render ---------- */
var app=$('#app');
function renderChrome(){
  var tabs=[['today','Today'],['report','Report'],['profile','Profile']];
  $('#tabs').innerHTML=tabs.map(function(t){return '<button role="tab" data-v="'+t[0]+'" aria-selected="'+(S.view===t[0])+'">'+ICON[t[0]]+'<span>'+t[1]+'</span></button>'}).join('');
  $('#avatarBtn').innerHTML=avatar(S.profile,false);
  var s=$('#sync'),tx=$('#syncTxt');s.hidden=!S.user;
  var pend=S.outbox.length,off=!navigator.onLine;
  s.className='sync '+(off||S.syncErr?'warn':(!pend&&!S.syncing&&S.loaded?'ok':''));
  tx.textContent=off?(pend?'Offline · '+pend+' to sync':'Offline'):S.syncErr?'Sync problem':S.syncing?'Syncing…':pend?pend+' to sync':S.loaded?'Saved':'Connecting';
}
function render(){
  var ae=document.activeElement,id=ae&&ae.id,ss=null;
  try{ss=ae&&ae.selectionStart}catch(e){}
  var gate=!S.cfgOk?'config':!S.authReady?'loading':(S.recovery&&S.user)?'recovery':!S.user?S.authView:'';
  $('#tabs').hidden=!!gate;$('#avatarBtn').hidden=!!gate;
  app.innerHTML=gate==='config'?viewConfig():gate==='loading'?'<div class="lock"><div class="empty">Loading…</div></div>':gate?viewAuth(gate):S.view==='today'?viewToday():S.view==='report'?viewReport():viewProfile();
  renderChrome();updateBanner();
  if(id&&id!=='photoIn'){var el=document.getElementById(id);if(el&&app.contains(el)){el.focus({preventScroll:true});try{if(ss!=null)el.setSelectionRange(ss,ss)}catch(e){}}}
}

/* ---------- actions ---------- */
function num(v){var n=parseFloat(v);return isFinite(n)?n:null}
function savedMsg(base){return navigator.onLine?base:base+' Saved on this phone. It will sync when you are online.'}
function submitStart(){
  var d=S.draft,km=num(d.sKm);S.err.start='';
  if(!d.sTime)S.err.start='Enter the journey start time.';
  else if(km==null||km<0)S.err.start='Enter the start time meter reading.';
  else if(!d.sArea.trim())S.err.start='Enter the start area.';
  if(S.err.start){render();return}
  var t={id:uuid(),date:S.date,sTime:d.sTime,sKm:round1(km),sArea:d.sArea.trim(),eDate:null,eTime:null,eKm:null,eArea:null,km:null,ex:false};
  addLocal(t);enqueue({t:'trip',row:toRow(t)});
  d.sKm='';d.sArea='';d.sTime=nowTime();S.mode=null;
  toast(savedMsg('Journey started.'));render();
}
function submitEnd(){
  var t=curEnd(),d=S.draft,km=num(d.eKm);S.err.end='';if(!t)return;
  if(!d.eTime)S.err.end='Enter the journey end time.';
  else if(km==null)S.err.end='Enter the end time meter reading.';
  else if(km<t.sKm)S.err.end='The end reading cannot be lower than the start reading ('+fmtKm(t.sKm)+' km).';
  else if(S.date<t.date)S.err.end='The end date is before the journey started. Change the date above.';
  else if(S.date===t.date&&d.eTime<t.sTime)S.err.end='The end time is before the start time ('+fmt12(t.sTime)+').';
  else if(!d.eArea.trim())S.err.end='Enter the end area.';
  if(S.err.end){render();return}
  t.eDate=S.date;t.eTime=d.eTime;t.eKm=round1(km);t.eArea=d.eArea.trim();t.km=round1(km-t.sKm);
  enqueue({t:'trip',row:toRow(t)});
  d.eKm='';d.eArea='';d.eTime=nowTime();S.endId=null;S.mode=null;
  toast(savedMsg('Journey saved: '+fmtKm(t.km)+' km.'));render();
}
function deleteTrip(id){
  S.confirmDel=null;removeLocal(id);enqueue({t:'del',id:id});S.mode=null;render();
}
function addExamples(){
  var spots=[['Mirpur','Motijheel'],['Motijheel','Mirpur'],['Mirpur','Gulshan'],['Gulshan','Mirpur'],['Dhanmondi','Banani'],['Banani','Dhanmondi']];
  var deltas=[12.6,13.2,11.8,12.9,14.1,13.0],times=[['08:10','09:05'],['18:00','19:10']],r0=18420;
  for(var i=0;i<6;i++){
    var day=shiftDay(todayStr(),-2+Math.floor(i/2)),tt=times[i%2],e=round1(r0+deltas[i]);
    var t={id:uuid(),date:day,sTime:tt[0],sKm:r0,sArea:spots[i][0],eDate:day,eTime:tt[1],eKm:e,eArea:spots[i][1],km:round1(deltas[i]),ex:true};
    addLocal(t);enqueue({t:'trip',row:toRow(t)});r0=e;
  }
  S.mode=null;render();toast('Added 6 example journeys.');
}
function removeExamples(){
  allTrips().filter(function(t){return t.ex}).forEach(function(t){removeLocal(t.id);enqueue({t:'del',id:t.id})});
  S.mode=null;render();toast('Example journeys removed.');
}
function saveProfile(){
  var d=S.pd,p={name:d.name.trim(),phone:d.phone.trim(),vehicle:d.vehicle.trim(),plate:d.plate.trim(),photo:d.photo||''};
  S.profile=p;S.editing=false;S.err.profile='';
  enqueue({t:'profile',row:{id:S.user.id,full_name:p.name,phone:p.phone,vehicle:p.vehicle,plate:p.plate,avatar:p.photo||null,updated_at:new Date().toISOString()}});
  toast(savedMsg('Profile saved.'));render();
}
function photoFromFile(file){
  if(!file)return;
  var fr=new FileReader();
  fr.onload=function(){var img=new Image();
    img.onload=function(){
      var c=document.createElement('canvas'),n=320;c.width=c.height=n;
      var s=Math.min(img.width,img.height),sx=(img.width-s)/2,sy=(img.height-s)/2;
      var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,n,n);x.drawImage(img,sx,sy,s,s,0,0,n,n);
      S.pd.photo=c.toDataURL('image/jpeg',.85);render();
    };
    img.onerror=function(){S.err.profile='That file could not be read as an image. Try a JPG or PNG.';render()};
    img.src=fr.result};
  fr.readAsDataURL(file);
}

/* ---------- PDF ---------- */
var LATIN=/^[\u0000-ÿ]*$/;
function T(doc,s,x,y,o){
  o=o||{};s=String(s==null?'':s);var size=o.size||9,col=o.color||[17,27,28];
  doc.setFontSize(size);doc.setFont('helvetica',o.bold?'bold':'normal');doc.setTextColor(col[0],col[1],col[2]);
  if(LATIN.test(s)){
    var t=s;
    if(o.w){while(t.length>3&&doc.getTextWidth(t)>o.w)t=t.slice(0,-1);if(t!==s)t=t.slice(0,-2)+'...'}
    doc.text(t,x,y,{align:o.align||'left'});return;
  }
  var SC=12,mm=size*0.3528,px=mm*SC,c=document.createElement('canvas'),g=c.getContext('2d');
  var font=(o.bold?'600 ':'400 ')+px+'px "IBM Plex Sans",system-ui,sans-serif';
  g.font=font;var t2=s;
  if(o.w){while(t2.length>3&&g.measureText(t2).width>o.w*SC)t2=t2.slice(0,-1);if(t2!==s)t2=t2.slice(0,-2)+'...'}
  var w=Math.ceil(g.measureText(t2).width)+2;c.width=w;c.height=Math.ceil(px*1.5);
  g=c.getContext('2d');g.font=font;g.fillStyle='rgb('+col.join(',')+')';g.textBaseline='alphabetic';g.fillText(t2,0,px*1.1);
  var wmm=w/SC,left=o.align==='right'?x-wmm:x;
  doc.addImage(c.toDataURL('image/png'),'PNG',left,y-1.1*mm,wmm,c.height/SC);
}
function buildPdf(){
  var J=window.jspdf.jsPDF,doc=new J({orientation:'landscape',unit:'mm',format:'a4'});
  var W=297,H=210,M=14,p=S.profile;
  var INK=[17,27,28],MUT=[86,101,102],ACC=[11,111,120],LINE=[213,220,220];
  var trips=(S.months[S.month]||[]).slice().sort(byStart);
  var done=trips.filter(function(t){return t.km!=null});
  var total=round1(done.reduce(function(a,t){return a+t.km},0));
  var days={};trips.forEach(function(t){days[t.date]=1});var nd=Object.keys(days).length;
  T(doc,'ROADLOG',M,15,{size:9,bold:true,color:ACC});
  T(doc,'Monthly Journey Report',M,25,{size:20,bold:true});
  T(doc,monthLabel(S.month),M,32,{size:11,color:MUT});
  var rx=W-M;
  if(p.photo){try{doc.addImage(p.photo,'JPEG',W-M-24,10,24,24);doc.setDrawColor(LINE[0],LINE[1],LINE[2]);doc.rect(W-M-24,10,24,24)}catch(e){}rx=W-M-29}
  var ty=16;
  [[p.name||'Driver',true],[p.vehicle,false],[p.plate?'Reg. '+p.plate:'',false],[p.phone,false]].forEach(function(r){
    if(r[0]){T(doc,r[0],rx,ty,{size:r[1]?11:9,bold:r[1],color:r[1]?INK:MUT,align:'right',w:110});ty+=r[1]?6:5}});
  var bw=(W-2*M-21)/4,by=44,stats=[['Journeys',String(trips.length)],['Days driven',String(nd)],['Total distance',fmtKm(total)+' km'],['Average per day',nd?fmtKm(round1(total/nd))+' km':'—']];
  stats.forEach(function(s,i){var x=M+i*(bw+7);doc.setDrawColor(LINE[0],LINE[1],LINE[2]);doc.roundedRect(x,by,bw,18,2,2);
    T(doc,s[0].toUpperCase(),x+4,by+6.5,{size:7.5,bold:true,color:MUT});T(doc,s[1],x+4,by+14,{size:13,bold:true})});
  var cols=[['Date',28,'l'],['Start',22,'l'],['Start reading',28,'r'],['Start area',52,'l'],['End',22,'l'],['End reading',28,'r'],['End area',52,'l'],['Km',37,'r']];
  var y=72,RH=8;
  function head(){doc.setFillColor(238,242,242);doc.rect(M,y-5.6,W-2*M,RH,'F');var x=M;
    cols.forEach(function(c){T(doc,c[0].toUpperCase(),c[2]==='r'?x+c[1]-2:x+2,y,{size:7.5,bold:true,color:MUT,align:c[2]==='r'?'right':'left'});x+=c[1]});y+=RH}
  head();
  function row(v,bold){
    if(y+RH>H-18){doc.addPage();y=18;head()}
    var x=M;cols.forEach(function(c,i){T(doc,v[i],c[2]==='r'?x+c[1]-2:x+2,y,{size:9,bold:bold,align:c[2]==='r'?'right':'left',w:c[1]-4});x+=c[1]});
    doc.setDrawColor(LINE[0],LINE[1],LINE[2]);doc.line(M,y+2.4,W-M,y+2.4);y+=RH;
  }
  trips.forEach(function(t){var run=t.eKm==null;
    row([fmtDate(t.date,{weekday:'short',day:'numeric',month:'short'}),fmt12(t.sTime),fmtKm(t.sKm),t.sArea||'—',run?'Running':fmt12(t.eTime),run?'—':fmtKm(t.eKm),run?'—':(t.eArea||'—'),run?'—':fmtKm(t.km)])});
  row(['Total','','','','','','',fmtKm(total)],true);
  var n=doc.getNumberOfPages(),gen=new Date().toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'});
  for(var i=1;i<=n;i++){doc.setPage(i);T(doc,'Generated '+gen+' with RoadLog',M,H-8,{size:8,color:MUT});T(doc,'Page '+i+' of '+n,W-M,H-8,{size:8,color:MUT,align:'right'})}
  return doc.output('arraybuffer');
}
function downloadPdf(){
  if(!window.jspdf){toast('The PDF tool did not load. Check your connection and reload.');return}
  try{
    var url=URL.createObjectURL(new Blob([buildPdf()],{type:'application/pdf'}));
    var a=document.createElement('a');a.href=url;a.download='RoadLog-'+S.month+'.pdf';document.body.appendChild(a);a.click();a.remove();
    setTimeout(function(){URL.revokeObjectURL(url)},5000);toast('Report downloaded: RoadLog-'+S.month+'.pdf');
  }catch(e){toast('The PDF could not be created. Try again.')}
}

/* ---------- events ---------- */
$('#tabs').addEventListener('click',function(e){var b=e.target.closest('[data-v]');if(b){S.view=b.dataset.v;S.editing=false;render();window.scrollTo(0,0)}});
$('#avatarBtn').addEventListener('click',function(){S.view='profile';render();window.scrollTo(0,0)});
app.addEventListener('click',function(e){
  var b=e.target.closest('[data-act]');if(!b)return;var a=b.dataset.act;
  if(a!=='del'&&S.confirmDel){S.confirmDel=null}
  if(a==='mode'){S.mode=b.dataset.m;S.err={};render()}
  else if(a==='tab'){S.view=b.dataset.v;if(b.dataset.v==='profile'){S.pd=Object.assign({},S.profile);S.editing=true}render()}
  else if(a==='day'){var n=+b.dataset.n;S.date=n===0?todayStr():shiftDay(S.date,n);render()}
  else if(a==='now'){S.draft[b.dataset.f]=nowTime();render()}
  else if(a==='uselast'){var l=lastReading();if(l!=null){S.draft.sKm=String(l);render()}}
  else if(a==='del'){if(S.confirmDel===b.dataset.id)deleteTrip(b.dataset.id);else{S.confirmDel=b.dataset.id;render();clearTimeout(deleteTrip.t);deleteTrip.t=setTimeout(function(){S.confirmDel=null;render()},4000)}}
  else if(a==='examples')addExamples();
  else if(a==='rmex')removeExamples();
  else if(a==='month'){S.month=shiftMonth(S.month,+b.dataset.n);render()}
  else if(a==='pdf')downloadPdf();
  else if(a==='editp'){S.pd=Object.assign({},S.profile);S.editing=true;S.err={};render()}
  else if(a==='cancelp'){S.editing=false;S.err={};render()}
  else if(a==='rmphoto'){S.pd.photo='';render()}
  else if(a==='lockmode'){S.lockMode=b.dataset.m||null;S.err={};render()}
  else if(a==='locknow')logout();
  else if(a==='diag')installCheck();
  else if(a==='install'&&S.installEvt){S.installEvt.prompt();S.installEvt=null}
  else if(a==='auth'){S.authView=b.dataset.v;S.err={};S.note='';render()}
});
app.addEventListener('input',function(e){
  var t=e.target;
  if(t.dataset.draft){S.draft[t.dataset.draft]=t.value;if(t.dataset.draft==='eKm')updateKm()}
  else if(t.dataset.pd){S.pd[t.dataset.pd]=t.value}
  else if(t.dataset.su){S.su[t.dataset.su]=t.value}
});
app.addEventListener('change',function(e){
  var t=e.target;
  if(t.id==='dateIn'&&t.value){S.date=t.value;S.month=S.date.slice(0,7)===S.month?S.month:S.month;render()}
  else if(t.id==='endSel'){S.endId=t.value;render()}
  else if(t.id==='photoIn'){photoFromFile(t.files&&t.files[0])}
});
app.addEventListener('keydown',function(e){if(e.key==='Enter'&&e.target.getAttribute('for')==='photoIn'){$('#photoIn').click()}});
app.addEventListener('submit',function(e){
  e.preventDefault();var id=e.target.id;
  if(id==='signupForm')submitSignup();
  else if(id==='loginForm')submitLogin();
  else if(id==='forgotForm')submitForgot();
  else if(id==='recoveryForm')submitRecovery();
  else if(id==='pwForm')submitPw();
  else if(id==='startForm')submitStart();
  else if(id==='endForm')submitEnd();
  else if(id==='profForm'){
    saveProfile();
  }
});

window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();S.installEvt=e;if(S.view==='profile'&&!S.editing)render()});
window.addEventListener('appinstalled',function(){S.installEvt=null;toast('RoadLog is installed.');render()});
document.addEventListener('click',function(e){
  var b=e.target.closest('[data-sync]');if(!b)return;
  S.syncErr='';updateBanner();flush().then(function(){syncDown(true)});
});
if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('sw.js').catch(function(){})})}
render();init();
})();
