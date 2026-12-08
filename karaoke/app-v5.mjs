import { STEP,COLORS,hzToMidi,midiName,validateChart,targetAt,detectPitch,timeLabel } from './core.mjs?v=20261208-4';
import {readKaraokeBundle} from './bundle.mjs?v=20261208-4';
import {viewRange,sectionState,alignOctave,lyricRows,cleanChartWarning,phrases,clamp} from './presentation.mjs?v=20261208-41';
import {MODES,simplifyNotes,createPitchFilter,judgePitch} from './assist-v5.mjs';
const $=id=>document.getElementById(id);
const audio=$('audio'), canvas=$('pitch'), ctx=canvas.getContext('2d');
let sourceChart=null,chart=null, objectUrl=null, stream=null, ac=null, analyser=null, samples=null, running=false, starting=false;
let marks=new Map(), lastBin=-1, pitch=null, rms=0, lastSection=-1, lastLyric='', range=[48,72];
let matched=0, judged=0, session=0, loadId=0;
let trail=[],rangeSection=-2,mode='easy',pitchFilter=createPitchFilter(mode),sections=[];
const status=text=>$('status').textContent=text;
function updateButtons(){
  $('start').disabled=starting||running||!chart||!objectUrl||!Number.isFinite(audio.duration)||
    Math.abs(audio.duration-chart.duration)>1.5||!chart.notes.length;
  $('stop').disabled=!running&&!starting;$('difficulty').disabled=running||starting;$('octave').disabled=running||starting;
}
function resetScore(){marks.clear();trail=[];pitchFilter.reset();rangeSection=-2;matched=0;judged=0;lastBin=-1;pitch=null;rms=0;$('score').textContent='--%';$('note').textContent='--';$('targetNote').textContent='--';$('pitchHint').textContent='歌唱待ち';$('level').value=0;}
function applyDifficulty(){
  mode=$('difficulty').value;pitchFilter=createPitchFilter(mode);resetScore();
  chart=sourceChart?{...sourceChart,notes:simplifyNotes(sourceChart.notes,mode)}:null;
  sections=chart?phrases(sourceChart.notes,sourceChart.lyrics,sourceChart.duration):[];
  $('assistInfo').textContent=chart?sourceChart.notes.length+'本 → '+chart.notes.length+'本 / 判定 ±'+Math.round(MODES[mode].tolerance*100)+'セント'+(!chart.notes.length?'（原音程に切り替えてください）':''):'判定 ±'+Math.round(MODES[mode].tolerance*100)+'セント';
  lastSection=-1;lastLyric='';refreshRange();checkFiles();
}
$('difficulty').addEventListener('change',()=>{if(!running&&!starting)applyDifficulty();});
function refreshRange(){
  rangeSection=-2;
  if(!chart?.notes.length){range=[48,72];return;}
  const values=chart.notes.map(n=>n.midi);const low=Math.min(...values),high=Math.max(...values);
  const mid=(low+high)/2, half=Math.max(7,(high-low)/2+2);
  range=[Math.floor(mid-half),Math.ceil(mid+half)];
}
function checkFiles(){
  if(chart&&objectUrl&&Number.isFinite(audio.duration)){
    if(!chart.notes.length)status('音程が検出されていません');
    else if(Math.abs(audio.duration-chart.duration)>1.5)status('音源と音程データの長さが一致しません');
    else {const warnings=cleanChartWarning(chart);$('quality').textContent=warnings.length?'素材の再生成を推奨：'+warnings.join('・'):'';status('準備完了');}
  }
  updateButtons();draw();
}
async function stop(){
  session++;
  running=false;starting=false;audio.pause();
  stream?.getTracks().forEach(t=>t.stop());stream=null;analyser=null;samples=null;
  if(ac){const old=ac;ac=null;await old.close().catch(()=>{});}
  pitch=null;rms=0;$('note').textContent='--';$('level').value=0;
  status('停止中');updateButtons();draw();
}
$('media').addEventListener('change',async e=>{
  const id=++loadId;await stop();if(id!==loadId)return;
  $('bundle').value='';$('songTitle').textContent='手動読み込み';resetScore();if(objectUrl)URL.revokeObjectURL(objectUrl);
  objectUrl=null;audio.removeAttribute('src');audio.load();
  const file=e.target.files[0];if(file){objectUrl=URL.createObjectURL(file);audio.src=objectUrl;}
  status('音源読み込み中');updateButtons();
});
audio.addEventListener('loadedmetadata',checkFiles);
audio.addEventListener('error',()=>{status('音源を再生できません。対応形式に変換してください。');updateButtons();});
$('chart').addEventListener('change',async e=>{
  const id=++loadId;await stop();if(id!==loadId)return;
  $('bundle').value='';$('songTitle').textContent='手動読み込み';resetScore();sourceChart=null;chart=null;sections=[];
  try{const file=e.target.files[0];if(!file)throw Error('音程データ未選択');if(file.size>5*1024*1024)throw Error('音程データが大きすぎます');
    const parsed=validateChart(JSON.parse(await file.text()));if(id!==loadId)return;sourceChart=parsed;applyDifficulty();
  }catch(e){if(id===loadId){status(e.message);updateButtons();draw();}}
});
$('bundle').addEventListener('change',async e=>{
  const id=++loadId;await stop();if(id!==loadId)return;resetScore();
  sourceChart=null;chart=null;sections=[];if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=null;
  audio.removeAttribute('src');audio.load();$('media').value='';$('chart').value='';
  updateButtons();status('カラオケパック読み込み中');
  try{const pack=await readKaraokeBundle(e.target.files[0]);if(id!==loadId)return;
    sourceChart=pack.chart;applyDifficulty();$('songTitle').textContent=pack.title;
    objectUrl=URL.createObjectURL(pack.audio);audio.src=objectUrl;checkFiles();
  }catch(e){if(id===loadId){status(e.message);updateButtons();draw();}}
});
$('start').addEventListener('click',async()=>{
  if(starting||running||$('start').disabled)return;
  starting=true;updateButtons();const id=++session;
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error('HTTPSまたはlocalhostが必要です');
    const incoming=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    if(id!==session){incoming.getTracks().forEach(t=>t.stop());return;}
    stream=incoming;ac=new AudioContext();await ac.resume();
    if(id!==session)return;
    analyser=ac.createAnalyser();analyser.fftSize=4096;samples=new Float32Array(analyser.fftSize);
    ac.createMediaStreamSource(stream).connect(analyser);
    if(audio.ended)audio.currentTime=0;
    resetScore();running=true;starting=false;await audio.play();if(id!==session)return;
    status('歌唱中');updateButtons();
  }catch(e){if(id===session){await stop();status('開始失敗: '+e.message);}}
});
$('stop').addEventListener('click',()=>{void stop();});
audio.addEventListener('ended',()=>{session++;void stop();});
audio.addEventListener('seeking',()=>{resetScore();});
audio.addEventListener('pause',()=>{if(running)status('一時停止');});
audio.addEventListener('play',()=>{if(running)status('歌唱中');else status('音源試聴中（採点なし）');});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&running)audio.pause();});
window.addEventListener('pagehide',()=>{session++;stream?.getTracks().forEach(t=>t.stop());if(objectUrl)URL.revokeObjectURL(objectUrl);});
function sample(){
  if(!running||audio.paused||audio.seeking||!analyser||!ac||!chart)return;
  const offset=Math.max(-500,Math.min(1000,Number($('delay').value)||0))/1000;
  const time=audio.currentTime-offset;
  if(time<0||time>=chart.duration)return;
  const bin=Math.floor(time/STEP);if(bin===lastBin)return;
  analyser.getFloatTimeDomainData(samples);
  const found=detectPitch(samples,ac.sampleRate);rms=found.rms;const raw=found.hz?hzToMidi(found.hz):null;
  const filtered=pitchFilter.push(raw);pitch=filtered.pitch;
  const center=(bin+.5)*STEP,target=targetAt(chart.notes,center);
  const judgedPitch=alignOctave(pitch,target,$('octave').checked);
  const result=judgePitch(target,pitch,mode,$('octave').checked,filtered.omit);
  const displayPitch=judgedPitch;
  trail.push({time,pitch:displayPitch,raw:raw,result});while(trail.length&&trail[0].time<time-10)trail.shift();
  $('targetNote').textContent=target?midiName(target.midi):'--';
  $('pitchHint').textContent=!target?'歌唱待ち':filtered.omit?'一時的な入力の揺れを除外':pitch===null?'マイク入力なし':result==='match'?'音程一致':judgedPitch>target.midi?'少し低く ↓':'少し高く ↑';
  if(result&&!marks.has(bin)){marks.set(bin,result);judged++;if(result==='match')matched++;}
  lastBin=bin;
  $('score').textContent=judged?Math.round(100*matched/judged)+'%':'--%';
  $('note').textContent=midiName(pitch);$('level').value=Math.min(1,rms*4);
}
function lyricsAt(t){
  const lines=chart?.lyrics||[],{active,upcoming}=lyricRows(lines,t);
  const el=$('currentLyric'),next=$('nextLyric'),phase=sectionState(sourceChart?.notes||[],t,chart?.duration||0);
  const current=active;
  const wordProgress=current?.words?.length?current.words.map(w=>Math.round(clamp((t-w.start)/(w.end-w.start),0,1)*20)):null;
  const key=JSON.stringify([current?.start,upcoming?.start,wordProgress,Math.ceil(phase.wait||0),phase.label]);
  if(key===lastLyric)return;lastLyric=key;el.replaceChildren();
  if(current){
   if(current.words.length&&current.words.map(w=>w.text).join('').trim()===current.text.trim()){
    current.words.forEach((w,i)=>{const span=document.createElement('span');span.textContent=w.text;span.className='lyric-word';span.style.setProperty('--fill',(wordProgress[i]*5)+'%');el.append(span);});
   }else el.textContent=current.text;
  }else el.textContent=phase.wait!==null&&phase.wait>1.2?phase.label+'　歌い出しまで '+Math.ceil(phase.wait)+' 秒':phase.label==='後奏'?'後奏':'♪';
  next.textContent=upcoming?upcoming.text:'';
  $('phase').textContent=phase.label;
}
function draw(){
  const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1);
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#233a50';ctx.fillRect(0,0,w,h);
  const t=audio.currentTime||0,duration=chart?.duration||0;
  const left=42, right=w-12, top=18,bottom=h-18, span=8,head=left+(right-left)*.26;
  if(chart){const section=sections.findIndex(s=>s.end>t);if(section!==rangeSection){range=viewRange(chart.notes,section>=0?sections[section].start:t,span);rangeSection=section;}}
  const scale=(right-left)/span;
  const x=s=>head+(s-t)*scale;
  const y=n=>bottom-(n-range[0])/(range[1]-range[0])*(bottom-top);
  const row=(bottom-top)/(range[1]-range[0]),barH=Math.max(9,Math.min(mode==='easy'?25:17,row*(mode==='easy'?1.3:.76)));
  ctx.font='10px system-ui';ctx.textBaseline='middle';
  for(let n=range[0];n<=range[1];n++){ctx.strokeStyle=n%12===0?'#8294a5':'#40566b';ctx.beginPath();ctx.moveTo(left,y(n));ctx.lineTo(right,y(n));ctx.stroke();if(n%3===0){ctx.fillStyle='#c9d5e3';ctx.fillText(midiName(n),3,y(n));}}
  ctx.save();ctx.beginPath();ctx.rect(left,0,right-left,h);ctx.clip();
  if(chart){const start=t-(head-left)/scale,end=t+(right-head)/scale;
    for(const n of chart.notes){if(n.end<start)continue;if(n.start>end)break;
      const x1=x(n.start),x2=x(n.end),yy=y(n.midi)-barH/2;
      ctx.fillStyle=COLORS.future;ctx.beginPath();ctx.roundRect(x1,yy,Math.max(1,x2-x1),barH,Math.min(4,(x2-x1)/2));ctx.fill();
      const first=Math.floor(n.start/STEP),last=Math.ceil(n.end/STEP);
      for(let b=first;b<last;b++){const color=marks.get(b);if(!color||targetAt(chart.notes,(b+.5)*STEP)!==n)continue;
        const a=Math.max(n.start,b*STEP),z=Math.min(n.end,(b+1)*STEP);
        if(z>a){ctx.fillStyle=COLORS[color];ctx.fillRect(x(a),yy,Math.max(1,x(z)-x(a)),barH);}
      }
      ctx.strokeStyle='#b1c0cd';ctx.lineWidth=.7;ctx.strokeRect(x1,yy,Math.max(1,x2-x1),barH);ctx.lineWidth=1;
    }
    if(running){ctx.strokeStyle='#62e4f1';ctx.lineWidth=3;ctx.beginPath();let previous=null;for(const point of trail){if(point.pitch===null){previous=null;continue;}const xx=x(point.time),yy=y(clamp(point.pitch,range[0],range[1]));if(previous&&point.time-previous.time<.14)ctx.lineTo(xx,yy);else ctx.moveTo(xx,yy);previous=point;}ctx.stroke();const point=trail.at(-1);if(point&&point.pitch!==null){const yy=y(clamp(point.pitch,range[0],range[1]));ctx.fillStyle='#62e4f1';ctx.beginPath();ctx.arc(x(point.time),yy,5,0,Math.PI*2);ctx.fill();}}
  }
  ctx.strokeStyle='#f6d94e';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(head,0);ctx.lineTo(head,h);ctx.stroke();ctx.restore();
  $('clock').textContent=timeLabel(t)+' / '+timeLabel(duration);
  if(chart){const index=sections.findIndex(s=>s.end>t);if(index!==lastSection){lastSection=index;$('sections').textContent=index>=0?'歌唱区間 '+(index+1)+' / '+sections.length:'演奏終了';}lyricsAt(t);}
  else{$('sections').replaceChildren();$('currentLyric').textContent='歌詞';$('nextLyric').textContent='';}
}
let lastDraw=0;
function loop(now){if(now-lastDraw>=33){sample();draw();lastDraw=now;}requestAnimationFrame(loop);}
requestAnimationFrame(loop);
