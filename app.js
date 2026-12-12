import { supabase } from "./src/supabaseClient.js";

const CFG={MODEL_URL:"",TRANSLATE_URL:"",DATA:["data/test.jsonl","data/train.jsonl"],MAX_CHATS:20};
const $=id=>document.getElementById(id);
/* The server (server.py) tells the app which services are connected. */
function chip(t,cls){const e=$("status");e.className="chip "+(cls||"");e.innerHTML='<i class="dot"></i><span></span>';e.lastChild.textContent=t}
fetch("/api/config").then(r=>r.json()).then(c=>{
  if(c.model)CFG.MODEL_URL="/api/ask";if(c.translate)CFG.TRANSLATE_URL="/api/translate";
  if(c.stt){CFG.STT=true;$("auto").classList.remove("hide")}
  if(c.model&&c.kb)chip("AI connected · "+c.kb+" facts","ok");
  else if(c.model)chip("AI connected · no dataset in data/","warn");
  else chip("Demo mode · set GROQ_API_KEY for AI","warn")
}).catch(()=>chip("Static demo (no server)",""));
const L={hi:"हिन्दी",ta:"தமிழ்",en:"English"};
const SP={hi:"hi-IN",ta:"ta-IN",en:"en-IN"};
const HELLO={hi:"नमस्ते! आप क्या जानना चाहते हैं?",ta:"வணக்கம்! என்ன தெரிந்துகொள்ள விரும்புகிறீர்கள்?",en:"Hi! What would you like to know?"};
const TPL={hi:s=>`${s} योजना के क्या लाभ हैं?`,ta:s=>`${s} திட்டத்தின் நன்மைகள் என்ன?`,en:s=>`What are the benefits of ${s}?`};
const CARDS=[["🌾","PM-KISAN"],["🏥","Ayushman Bharat"],["🔥","Ujjwala Yojana"],["👧","Sukanya Samriddhi"]];
const SUB={hi:"अपनी भाषा में सरकारी योजनाओं की जानकारी",ta:"உங்கள் மொழியில் அரசுத் திட்டத் தகவல்",en:"Government scheme answers in your language"};
let S=JSON.parse(localStorage.getItem("sh")||'{"user":null,"chats":[],"cur":null,"lang":"en"}');
const save=()=>localStorage.setItem("sh",JSON.stringify(S));
const cur=()=>S.chats.find(c=>c.id===S.cur);

/* ---- setup ---- */
for(const id of ["lang","from","to"]) $(id).innerHTML=Object.entries(L).map(([k,v])=>`<option value="${k}">${v}</option>`).join("");
if(!L[S.lang])S.lang="en";
$("lang").value=S.lang;
function seg(){$("seg").innerHTML=Object.entries(L).map(([k,v])=>`<button class="${k===$("lang").value?"on":""}" data-l="${k}">${v}</button>`).join("");
  $("seg").querySelectorAll("button").forEach(b=>b.onclick=()=>{$("lang").value=b.dataset.l;$("lang").onchange()})}
$("from").value="hi";$("to").value="en";

/* ---- login ---- */
let authMode="in";
function setAuthMode(m){authMode=m;$("tabIn").classList.toggle("on",m==="in");$("tabUp").classList.toggle("on",m==="up");
  $("go").textContent=m==="in"?"Sign In":"Sign Up";$("password").autocomplete=m==="in"?"current-password":"new-password";$("loginErr").classList.add("hide")}
$("tabIn").onclick=()=>setAuthMode("in");
$("tabUp").onclick=()=>setAuthMode("up");
function enter(name,email){S.user=name||"Guest";if(email)S.email=email;save();$("login").classList.add("hide");$("app").classList.remove("hide");$("who").textContent="Hi, "+S.user;render()}
async function loginSubmit(){
  const name=$("name").value.trim(),email=$("email").value.trim(),pw=$("password").value,err=$("loginErr");
  if(!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){err.textContent="Please enter a valid email address.";err.classList.remove("hide");$("email").focus();return}
  if(!pw){err.textContent="Please enter your password.";err.classList.remove("hide");$("password").focus();return}
  err.classList.add("hide");$("go").disabled=true;
  try{
    const {data,error}=authMode==="up"
      ?await supabase.auth.signUp({email,password:pw})
      :await supabase.auth.signInWithPassword({email,password:pw});
    if(error){err.textContent=error.message;err.classList.remove("hide");return}
    const userName=name||(data?.user?.email||email).split("@")[0];
    enter(userName,data?.user?.email||email);
    if(window.location.pathname!=="/")window.location.href="/";
  }catch(e){err.textContent=e.message||"Authentication failed.";err.classList.remove("hide")}
  finally{$("go").disabled=false}}
$("go").onclick=loginSubmit;
for(const id of ["name","email","password"])$(id).onkeydown=e=>{if(e.key==="Enter")loginSubmit()};
$("guest").onclick=()=>{S.email=null;enter("Guest")};
$("logout").onclick=async()=>{try{await supabase.auth.signOut()}catch(e){}S.user=null;S.email=null;save();location.reload()};
if(S.user)enter(S.user,S.email);
else supabase.auth.getSession().then(({data})=>{const u=data?.session?.user;if(u)enter((u.email||"User").split("@")[0],u.email)}).catch(()=>{});

/* ---- chats ---- */
function newChat(){const c={id:Date.now(),title:"New chat",msgs:[],saved:false};S.chats.unshift(c);S.cur=c.id;
  const un=S.chats.filter(x=>!x.saved);while(un.length>CFG.MAX_CHATS){const d=un.pop();S.chats=S.chats.filter(x=>x!==d)}
  save();render()}
$("newChat").onclick=()=>{newChat();$("side").classList.remove("open")};
const TRASH='<svg viewBox="0 0 24 24" width="15" height="15"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/></svg>';
function item(c){const d=document.createElement("div");d.className="item"+(c.id===S.cur?" cur":"");
  d.innerHTML=`<button class="t"></button><button class="s${c.saved?" on":""}" aria-label="Save chat">★</button><button class="d" title="Delete chat" aria-label="Delete chat">${TRASH}</button>`;
  d.querySelector(".t").textContent=c.title;
  d.querySelector(".t").onclick=()=>{S.cur=c.id;save();render();$("side").classList.remove("open")};
  d.querySelector(".s").onclick=()=>{c.saved=!c.saved;save();render()};
  d.querySelector(".d").onclick=()=>{S.chats=S.chats.filter(x=>x!==c);if(S.cur===c.id)S.cur=S.chats[0]?.id||null;save();render()};return d}
$("clearHist").onclick=()=>{if(!S.chats.some(c=>!c.saved))return;S.chats=S.chats.filter(c=>c.saved);if(S.cur&&!cur())S.cur=S.chats[0]?.id||null;save();render()};
function render(){
  $("clearHist").disabled=!S.chats.some(c=>!c.saved);
  for(const [id,f] of [["savedList",c=>c.saved],["histList",c=>!c.saved]]){
    const el=$(id);el.innerHTML="";const cs=S.chats.filter(f);
    if(!cs.length)el.innerHTML='<div class="empty">'+(id==="savedList"?"Tap ★ to keep a chat":"Nothing yet")+"</div>";
    cs.forEach(c=>el.appendChild(item(c)))}
  seg();const m=$("msgs");m.innerHTML="";const c=cur();
  if(!c||!c.msgs.length){const l=$("lang").value;
    m.innerHTML=`<div class="hello"><div class="orb"></div><h1>${HELLO[l]}</h1><p>${SUB[l]}</p><div class="cards">${CARDS.map(([i,s])=>`<button data-q="${TPL[l](s)}"><span class="ic">${i}</span><span>${TPL[l](s)}</span></button>`).join("")}</div></div>`;
    m.querySelectorAll("[data-q]").forEach(b=>b.onclick=()=>ask(b.dataset.q))}
  else c.msgs.forEach(x=>{const w=document.createElement("div");w.className="row-m "+x.r;
    const d=document.createElement("div");d.className="m "+x.r+(x.err?" err":"");d.textContent=x.t;
    if(x.src){const s2=document.createElement("small");s2.textContent=x.src;d.appendChild(s2)}
    if(x.r==="a"&&!x.err){const a=document.createElement("div");a.className="acts";
      a.innerHTML='<button data-a="l">🔊 Listen</button><button data-a="c">📋 Copy</button>';
      a.querySelector('[data-a="l"]').onclick=()=>{if(synth)synth.cancel();const was=S.sound;S.sound=true;speak(x.t,x.l||$("lang").value).then(()=>{S.sound=was})};
      a.querySelector('[data-a="c"]').onclick=e=>{navigator.clipboard&&navigator.clipboard.writeText(x.t);e.target.textContent="✓ Copied"};
      d.appendChild(a)}
    w.innerHTML='<div class="av">'+(x.r==="u"?"You".slice(0,1):"✦")+"</div>";w.appendChild(d);m.appendChild(w)});
  m.scrollTop=m.scrollHeight}

/* ---- answers ---- */
let ROWS=null;
const grams=t=>{t=t.toLowerCase().replace(/\s+/g," ").trim();const g=new Set();for(let i=0;i<t.length-2;i++)g.add(t.slice(i,i+3));return g};
async function rows(){if(ROWS)return ROWS;ROWS=[];
  for(const f of CFG.DATA){try{const r=await fetch(f);if(!r.ok)continue;
    (await r.text()).split("\n").forEach(l=>{if(l.trim()){try{const o=JSON.parse(l);if(o.question&&o.answer){o.lang=o.lang||"en";o.g=grams(o.question);ROWS.push(o)}}catch(e){}}})}catch(e){}}
  return ROWS}
async function answer(q,lang){
  if(CFG.MODEL_URL){
    try{const r=await fetch(CFG.MODEL_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question:q,lang})});
      const j=await r.json();if(j.answer)return{t:j.answer,src:j.src||"AI model"};
      return{t:"⚠️ The AI service returned an error:\n"+(j.error||"no answer"),src:"",err:true}}
    catch(e){return{t:"⚠️ Could not reach the server. Is server.py still running?",src:"",err:true}}}
  const all=await rows();
  if(!all.length)return{t:"No dataset found. Put train.jsonl / test.jsonl in the data/ folder and restart. For AI answers, run server.py with GROQ_API_KEY set.",src:"",err:true};
  const R=all.filter(r=>r.lang===lang),pool=R.length?R:all,g=grams(q);let best=null,bs=0;
  for(const r of pool){let n=0;g.forEach(x=>{if(r.g.has(x))n++});const s=n/(g.size||1);if(s>bs){bs=s;best=r}}
  if(!best||bs<.12)return{t:"No close match found. Try naming the scheme, for example PM-KISAN.",src:""};
  return{t:best.answer,src:"Demo mode: closest answer from the sample dataset ("+(best.scheme||"scheme")+")"}}
let busy=false;
async function ask(q){q=(q||"").trim();if(!q||busy)return;if(!cur())newChat();const c=cur();busy=true;$("send").disabled=true;
  c.msgs.push({r:"u",t:q});if(c.title==="New chat")c.title=q.slice(0,40);save();render();$("q").value="";$("q").style.height="auto";
  const l=$("lang").value;
  const w=document.createElement("div");w.className="row-m a";w.innerHTML='<div class="av">✦</div><div class="m a"><span class="dots"><span></span><span></span><span></span></span></div>';
  $("msgs").appendChild(w);$("msgs").scrollTop=1e9;
  let a;try{a=await answer(q,l)}catch(e){a={t:"⚠️ "+e.message,src:"",err:true}}
  c.msgs.push({r:"a",t:a.t,src:a.src,err:a.err,l});save();render();busy=false;$("send").disabled=false;
  if(!a.err)await speak(a.t,l)}
$("q").oninput=()=>{const e=$("q");e.style.height="auto";e.style.height=Math.min(e.scrollHeight,140)+"px"};
$("send").onclick=()=>ask($("q").value);
$("q").onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();ask($("q").value)}};
$("lang").onchange=()=>{S.lang=$("lang").value;save();render()};
seg();

/* ---- voice (browser speech recognition; swap in Whisper later) ---- */
let rec=null;
function listen(btn,lang,out,done){
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  if(!SR){alert("Voice input needs Chrome or Edge. You can type instead.");return}
  if(rec){rec.stop();return}
  rec=new SR();rec.lang=SP[lang];rec.interimResults=true;btn.classList.add("rec");
  rec.onresult=e=>{out.value=[...e.results].map(r=>r[0].transcript).join(" ")};
  rec.onend=()=>{rec=null;btn.classList.remove("rec");if(done)done()};
  rec.onerror=()=>{};rec.start()}
/* Whisper via the server (Groq): record, stop on silence, transcribe, optionally detect the language */
const NAMES={hindi:"hi",tamil:"ta",english:"en"};
let recStop=null;
if(S.autoV!==2){S.auto=false;S.autoV=2;save()}  /* auto-detect is off by default: picking the language is more reliable */
function setAuto(){$("auto").classList.toggle("on",S.auto);$("auto").setAttribute("aria-pressed",S.auto)}
setAuto();$("auto").onclick=()=>{S.auto=!S.auto;save();setAuto()};
async function recordOnce(){
  const st=await navigator.mediaDevices.getUserMedia({audio:true});
  const mr=new MediaRecorder(st),ch=[],ac=new AudioContext(),an=ac.createAnalyser();an.fftSize=1024;
  ac.createMediaStreamSource(st).connect(an);
  const buf=new Uint8Array(an.fftSize),fl=[];let heard=false,thr=8,last=Date.now();const t0=last;
  return new Promise(res=>{
    const stop=keep=>{if(keep===true)heard=true;else if(keep===false)heard=false;clearInterval(iv);if(mr.state!=="inactive")mr.stop()};
    recStop=stop;
    mr.ondataavailable=e=>ch.push(e.data);
    mr.onstop=()=>{st.getTracks().forEach(t=>t.stop());ac.close();recStop=null;res(heard&&ch.length?new Blob(ch,{type:mr.mimeType}):null)};
    const iv=setInterval(()=>{an.getByteTimeDomainData(buf);let sq=0;for(const v of buf)sq+=(v-128)*(v-128);const rms=Math.sqrt(sq/buf.length);
      /* learn the room's background noise from the first half second, so a noisy mic still stops */
      if(fl.length<5){fl.push(rms);if(fl.length===5)thr=[...fl].sort((a,b)=>a-b)[1]*2+3;return}
      if(rms>thr){heard=true;last=Date.now()}
      if((heard&&Date.now()-last>1100)||Date.now()-t0>12000)stop()},100);
    mr.start()})}
async function voiceToText(selId){
  const b=await recordOnce();if(!b)return "";
  const lang=S.auto?"":$(selId).value;
  $("vnote").textContent="Transcribing...";$("vnote").classList.remove("hide");
  const r=await fetch("/api/transcribe"+(lang?"?lang="+lang:"?hint="+$(selId).value),{method:"POST",headers:{"Content-Type":b.type},body:b});
  const j=await r.json();if(j.error)throw new Error(j.error);
  const n=$("vnote");n.textContent="Heard: "+(j.language||"unknown")+(j.secs!==undefined?" in "+j.secs+"s":"")+(j.note?" ("+j.note+")":"");n.classList.remove("hide");
  const code=NAMES[j.language];
  if(S.auto&&code&&[...$(selId).options].some(o=>o.value===code)){$(selId).value=code;if(selId==="lang"){S.lang=code;save();render()}}
  return j.text}
async function micClick(btn,selId,out){
  if(!CFG.STT)return listen(btn,$(selId).value,out);
  if(recStop){recStop(true);return}
  btn.classList.add("rec");$("vnote").textContent="Listening... speak now, tap the mic to stop";$("vnote").classList.remove("hide");
  try{out.value=await voiceToText(selId)}
  catch(e){const n=$("vnote");n.textContent="Voice failed: "+e.message;n.classList.remove("hide")}
  btn.classList.remove("rec")}
$("mic").onclick=()=>micClick($("mic"),"lang",$("q"));
$("trMic").onclick=()=>micClick($("trMic"),"from",$("trIn"));

/* ---- speech out + host mode ---- */
const synth=window.speechSynthesis;
if(S.sound===undefined)S.sound=true;
function setSnd(){$("snd").textContent=S.sound?"🔊 Sound on":"🔇 Sound off";$("snd").setAttribute("aria-pressed",S.sound);$("snd").classList.toggle("on",S.sound)}
setSnd();
$("snd").onclick=()=>{S.sound=!S.sound;save();setSnd();if(!S.sound&&synth)synth.cancel()};
function speak(t,lang){return new Promise(res=>{
  if(!S.sound||!synth||!t){res();return}
  const vs=synth.getVoices(),v=vs.find(x=>x.lang.replace("_","-").toLowerCase().startsWith(lang));
  const n=$("vnote");
  if(vs.length&&!v){n.textContent="No "+L[lang]+" voice on this device, so answers stay text-only.";n.classList.remove("hide");res();return}
  n.classList.add("hide");synth.cancel();
  const u=new SpeechSynthesisUtterance(t);u.lang=SP[lang];if(v)u.voice=v;u.onend=u.onerror=()=>res();synth.speak(u)})}
function listenOnce(lang){if(CFG.STT)return voiceToText("lang").catch(()=>"");return new Promise(res=>{
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;if(!SR){res("");return}
  let tx="";rec=new SR();rec.lang=SP[lang];
  rec.onresult=e=>{tx=[...e.results].map(r=>r[0].transcript).join(" ")};
  rec.onend=()=>{rec=null;res(tx.trim())};rec.onerror=()=>{};rec.start()})}
let hosting=false;
function hostUI(){$("host").textContent=hosting?"⏹ Stop host":"🎙 Host mode";$("host").classList.toggle("on",hosting)}
async function hostLoop(){
  const lang=()=>$("lang").value;let quiet=0;
  await speak(HELLO[lang()],lang());
  while(hosting){
    const q=await listenOnce(lang());
    if(!hosting)break;
    if(!q){if(++quiet>=3){$("vnote").textContent="Host mode stopped: no speech heard.";$("vnote").classList.remove("hide");break}continue}
    quiet=0;await ask(q)}
  hosting=false;hostUI()}
$("host").onclick=()=>{
  if(hosting){hosting=false;if(recStop)recStop(false);if(rec)rec.stop();if(synth)synth.cancel();hostUI();return}
  if(!CFG.STT&&!(window.SpeechRecognition||window.webkitSpeechRecognition)){alert("Host mode needs Chrome or Edge.");return}
  if(!S.sound){S.sound=true;save();setSnd()}
  hosting=true;hostUI();hostLoop()};

/* ---- translate ---- */
$("swap").onclick=()=>{const f=$("from").value;$("from").value=$("to").value;$("to").value=f;$("trIn").value=$("trOut").textContent;$("trOut").textContent=""};
$("trGo").onclick=async()=>{const t=$("trIn").value.trim();if(!t)return;
  if(!CFG.TRANSLATE_URL){$("trOut").textContent="";$("trNote").textContent="Translation needs the server running with GROQ_API_KEY set.";return}
  $("trNote").textContent="Translating...";$("trGo").disabled=true;
  try{const r=await fetch(CFG.TRANSLATE_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:t,from:$("from").value,to:$("to").value})});
    const j=await r.json();if(!j.translation)throw new Error(j.error||"no result");$("trOut").textContent=j.translation;$("trNote").textContent=""}
  catch(e){$("trNote").textContent="Translation failed: "+e.message}
  $("trGo").disabled=false};
$("trCopy").onclick=e=>{navigator.clipboard&&navigator.clipboard.writeText($("trOut").textContent);e.target.textContent="✓ Copied";setTimeout(()=>e.target.textContent="📋 Copy",1500)};
$("trSpeak").onclick=()=>{const was=S.sound;S.sound=true;speak($("trOut").textContent,$("to").value).then(()=>{S.sound=was})};

/* ---- tabs and drawer ---- */
document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{
  document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("on",x===b));
  $("chatView").classList.toggle("hide",b.dataset.tab!=="chat");$("trView").classList.toggle("hide",b.dataset.tab!=="tr")});
$("book").onclick=$("railHist").onclick=()=>$("side").classList.toggle("open");

/* ---- ripple on every button click ---- */
document.addEventListener("pointerdown",e=>{const b=e.target.closest("button");if(!b||b.disabled)return;
  const r=b.getBoundingClientRect(),d=Math.max(r.width,r.height)*2,s=document.createElement("span");
  s.className="rip";s.style.cssText=`width:${d}px;height:${d}px;left:${e.clientX-r.left-d/2}px;top:${e.clientY-r.top-d/2}px`;
  b.appendChild(s);setTimeout(()=>s.remove(),700)});
