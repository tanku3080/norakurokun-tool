import { COLORS,midiName,validateChart,timeLabel } from './core.mjs?v=20261208-4';
import {readKaraokeBundle} from './bundle.mjs?v=20261208-4';
import {viewRange,sectionState,lyricRows,cleanChartWarning,clamp} from './presentation.mjs?v=20261208-41';
import {STEP,RATE,getReference,phraseRanges,fold} from './frames-v6.mjs?v=20261209-61';
import {markerFilter,shiftReference} from './guide-v7.mjs';
import {buildPracticeChart,noteResult,noteName} from './pitch-class-v8.mjs';
import {alignPhrase,evaluateNotes,summarize9,PRESETS,emptyTotals9,addTotals9,scoringRanges,sliceNotes} from './scoring-v9.mjs?v=20261209-91';
import {adjustGuide,micStatus} from './guide-timing.mjs';
const $=id=>document.getElementById(id);
const audio=$('audio'), canvas=$('pitch'), ctx=canvas.getContext('2d');
let sourceChart=null,chart=null, objectUrl=null, stream=null, ac=null, analyser=null, samples=null, running=false, starting=false;
let marks=new Map(), lastBin=-1, pitch=null, rms=0, lastSection=-1, lastLyric='', range=[48,72];
let matched=0, judged=0, session=0, loadId=0;
let trail=[],rangeSection=-2,mode='easy',sections=[],ref=null,ranges=[],voice=[],finished=0,totals=emptyTotals9(),timing={},capture=null,acceptAfter=0,firstBin=-1,clockAnchor=null;
let inputFrames=0,voicedFrames=0;
let key=0,shiftedUrl=null,keyBusy=false,marker=markerFilter(),rangeGoal=null,drawTime=0;
const scoring=()=>$('scoring').checked;
const fresh=()=>({target:0,voiced:0,hit:0,aligned:0,union:0,intersection:0,onsetSum:0,onsets:0});
function displayScore(s){
 const coverage=timing.target?timing.voiced/timing.target:0;
 const v=summarize9({...s,coverage},PRESETS.enjoy);
 const show=scoring()&&timing.target&&inputFrames>0;
 for(const [id,key] of [['pitchScore','pitch'],['rhythmScore','rhythm'],['stabilityScore','stability'],['expressionScore','expression'],['coverageScore','coverage']])$(id).textContent=show?v[key]+'%':'--%';
 $('score').textContent=show?v.overall+'点':'--点';
}
// Guide notes fully inside [start,end) frames, rebased to the slice offset.
// With truncateAt, the note in progress there is included provisionally
// (ended at truncateAt) once it has at least 200ms of singing.
function finalize(until,partial=false){
 if(!scoring()||!ref||firstBin<0)return;
 while(finished<ranges.length){const [a,z]=ranges[finished];if(a>until||(!partial&&z>until))break;
  const start=Math.max(a,firstBin),end=Math.min(z,until);
  if(end>start){
   // Extend the slice into the preceding rest so early onsets are measurable.
   const ext=Math.max(firstBin,start-30);
   const r=ref.cents.slice(ext,end),v=Array.from({length:r.length},(_,i)=>voice[ext+i]??null);
   const map=r.length<=850?alignPhrase(r,v,$('octave').checked,50):null;
   addTotals9(totals,evaluateNotes(sliceNotes(chart.notes,start,end,ext),v,map,$('octave').checked,PRESETS.enjoy));
   /* DTW affects score only, never the live guide or its marks. */
  }
  if(z>until)break;finished++;
 }
 displayScore(totals);
}
function liveScore(bin){if(!scoring())return;
 finalize(bin+1);const range=ranges[finished];if(!range||bin<range[0]||firstBin<0){displayScore(totals);return;}
 const end=Math.min(bin+1,range[1]),ext=Math.max(firstBin,range[0]-30);if(end<=ext)return;
 const notes=sliceNotes(chart.notes,Math.max(firstBin,range[0]),end,ext,20);if(!notes.length){displayScore(totals);return;}
 const v=Array.from({length:end-ext},(_,i)=>voice[ext+i]??null);
 displayScore(addTotals9({...totals,expression:{...totals.expression}},evaluateNotes(notes,v,null,$('octave').checked,PRESETS.enjoy)));
}
function resetKey(){if(shiftedUrl)URL.revokeObjectURL(shiftedUrl);shiftedUrl=null;key=0;$('key').value='0';$('keyStatus').textContent='原曲キー';}
$('scoring').addEventListener('change',()=>{resetScore();$('scorePanel').hidden=!scoring();$('scoreStats').hidden=!scoring();draw();});
$('applyKey').addEventListener('click',async()=>{
 if(running||starting||keyBusy||!objectUrl||!chart)return;
 const wanted=Number($('key').value);if(!Number.isInteger(wanted)||Math.abs(wanted)>6)return;
 if(wanted===key)return;
 audio.pause();const time=audio.currentTime;keyBusy=true;updateButtons();$('keyStatus').textContent='伴奏を移調中…';let worker;
 try{
  let next=null;
  if(wanted!==0){
   const ctx=new OfflineAudioContext(2,1,44100),buf=await ctx.decodeAudioData(await (await fetch(objectUrl)).arrayBuffer());
   if(buf.duration>600.1)throw Error('10分以内の音源を指定してください');
   const left=new Float32Array(buf.getChannelData(0)),right=new Float32Array(buf.getChannelData(Math.min(1,buf.numberOfChannels-1)));
   worker=new Worker('./key-worker-v7.mjs',{type:'module'});
   const blob=await new Promise((resolve,reject)=>{worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.blob);worker.onerror=()=>reject(Error('移調処理に失敗'));worker.postMessage({left,right,key:wanted},[left.buffer,right.buffer]);});
   next=URL.createObjectURL(blob);
  }
  if(shiftedUrl)URL.revokeObjectURL(shiftedUrl);shiftedUrl=next;key=wanted;
  audio.src=shiftedUrl||objectUrl;audio.addEventListener('loadedmetadata',()=>{audio.currentTime=Math.min(time,audio.duration);},{once:true});
  applyDifficulty();$('keyStatus').textContent='適用キー '+(key>0?'+':'')+key;
 }catch(e){$('key').value=String(key);$('keyStatus').textContent='キー変更失敗: '+e.message;}
 finally{worker?.terminate();keyBusy=false;updateButtons();}
});

const status=text=>$('status').textContent=text;
function updateButtons(){
  $('start').disabled=keyBusy||starting||running||!chart||!objectUrl||!Number.isFinite(audio.duration)||
    Math.abs(audio.duration-chart.duration)>1.5||!ref?.cents.some(Number.isFinite)||!chart.notes.length;
  $('stop').disabled=!running&&!starting;$('difficulty').disabled=running||starting;$('guideOffset').disabled=running||starting;$('guideEnd').disabled=running||starting;$('octave').disabled=running||starting;$('delay').disabled=running||starting;$('scoring').disabled=running||starting;$('key').disabled=running||starting||keyBusy;$('applyKey').disabled=running||starting||keyBusy||!objectUrl||!chart;$('media').disabled=keyBusy;$('chart').disabled=keyBusy;$('bundle').disabled=keyBusy;
}
function resetScore(){inputFrames=0;voicedFrames=0;$('micStatus').textContent='マイク待機中';$('scoreLabel').textContent='総合（暫定）';marks.clear();trail=[];marker.reset();voice=[];finished=0;totals=emptyTotals9();timing=fresh();clockAnchor=null;firstBin=-1;acceptAfter=ac?.currentTime||0;displayScore(totals);rangeSection=-2;matched=0;judged=0;lastBin=-1;pitch=null;rms=0;$('score').textContent='--点';$('note').textContent='--';$('actualNote').textContent='';$('targetNote').textContent='--';$('pitchHint').textContent='歌唱待ち';$('level').value=0;}
function applyDifficulty(){
  mode=$('difficulty').value;resetScore();
  const original=sourceChart?buildPracticeChart(shiftReference(getReference(sourceChart),key),sourceChart.duration,mode,$('octave').checked):null;
  const end=$('guideEnd').value===''?null:Number($('guideEnd').value);
  const practice=original?adjustGuide(original,sourceChart.duration,Number($('guideOffset').value),end):null;
  ref=practice?.reference??null;
  chart=sourceChart?{...sourceChart,notes:practice.notes}:null;ranges=chart?scoringRanges(chart.notes):[];
  sections=chart?chart.notes.map(n=>({start:n.start,end:n.end})).reduce((a,n)=>{const p=a.at(-1);if(p&&n.start-p.end<=.5&&n.end-p.start<=8)p.end=n.end;else a.push({...n});return a;},[]):[];
  $('assistInfo').textContent=chart?(ref.origin==='vocal-frames'?'ノート単位採点 v9':'旧素材・音符由来の暫定採点')+' / 表示 '+chart.notes.length+'本 / 音名基準・表示バーのノート単位採点'+(!chart.notes.length?'（原音程に切り替えてください）':''):'練習モードで確認';
  lastSection=-1;lastLyric='';refreshRange();checkFiles();
}
$('difficulty').addEventListener('change',()=>{if(!running&&!starting)applyDifficulty();});
for(const id of ['guideOffset','guideEnd'])$(id).addEventListener('change',()=>{if(!running&&!starting)applyDifficulty();});
$('octave').addEventListener('change',()=>{if(!running&&!starting)applyDifficulty();});
function refreshRange(){
  rangeSection=-2;rangeGoal=null;
  if(!chart?.notes.length){range=[48,72];return;}
  const values=chart.notes.map(n=>n.midi);const low=Math.min(...values),high=Math.max(...values);
  const mid=(low+high)/2, half=Math.max(7,(high-low)/2+2);
  range=[Math.floor(mid-half),Math.ceil(mid+half)];
}
function checkFiles(){
  if(chart&&objectUrl&&Number.isFinite(audio.duration)){
    if(!chart.notes.length)status('ガイド音程が少なすぎます。原音程を選択してください');
    else if(!ref?.cents.some(Number.isFinite))status('音程が検出されていません');
    else if(Math.abs(audio.duration-chart.duration)>1.5)status('音源と音程データの長さが一致しません');
    else {const warnings=cleanChartWarning(chart);$('quality').textContent=warnings.length?'素材の再生成を推奨：'+warnings.join('・'):'';status('準備完了');}
  }
  updateButtons();draw();
}
async function stop(){
  if(running){finalize(Math.max(0,lastBin+1),true);if(!inputFrames)$('micStatus').textContent='マイク解析データ未受信。入力デバイスを確認してください。';$('scoreLabel').textContent=audio.ended&&firstBin<=1?'総合（完奏）':'総合（途中・区間）';}
  session++;
  capture?.disconnect();capture=null;
  running=false;starting=false;audio.pause();
  stream?.getTracks().forEach(t=>t.stop());stream=null;analyser=null;samples=null;
  if(ac){const old=ac;ac=null;await old.close().catch(()=>{});}
  pitch=null;rms=0;$('note').textContent='--';$('level').value=0;
  status('停止中');updateButtons();draw();
}
$('media').addEventListener('change',async e=>{
  const id=++loadId;await stop();if(id!==loadId)return;
  $('bundle').value='';$('songTitle').textContent='手動読み込み';resetScore();if(objectUrl)URL.revokeObjectURL(objectUrl);resetKey();
  objectUrl=null;audio.removeAttribute('src');audio.load();
  const file=e.target.files[0];if(file){objectUrl=URL.createObjectURL(file);audio.src=objectUrl;applyDifficulty();}
  status('音源読み込み中');updateButtons();
});
audio.addEventListener('loadedmetadata',checkFiles);
audio.addEventListener('error',()=>{status('音源を再生できません。対応形式に変換してください。');updateButtons();});
$('chart').addEventListener('change',async e=>{
  const id=++loadId;await stop();if(id!==loadId)return;
  $('bundle').value='';$('songTitle').textContent='手動読み込み';resetScore();sourceChart=null;chart=null;ref=null;ranges=[];sections=[];$('guideOffset').value='0';$('guideEnd').value='';
  try{const file=e.target.files[0];if(!file)throw Error('音程データ未選択');if(file.size>5*1024*1024)throw Error('音程データが大きすぎます');
    const parsed=validateChart(JSON.parse(await file.text()));if(id!==loadId)return;getReference(parsed);sourceChart=parsed;applyDifficulty();
  }catch(e){if(id===loadId){status(e.message);updateButtons();draw();}}
});
$('bundle').addEventListener('change',async e=>{
  const id=++loadId;await stop();if(id!==loadId)return;resetScore();
  sourceChart=null;chart=null;ref=null;ranges=[];sections=[];$('guideOffset').value='0';$('guideEnd').value='';if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=null;resetKey();
  audio.removeAttribute('src');audio.load();$('media').value='';$('chart').value='';
  updateButtons();status('カラオケパック読み込み中');
  try{const pack=await readKaraokeBundle(e.target.files[0]);if(id!==loadId)return;
    getReference(pack.chart);sourceChart=pack.chart;applyDifficulty();$('songTitle').textContent=pack.title;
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
    stream=incoming;ac=new AudioContext({sampleRate:RATE});await ac.resume();
    if(ac.sampleRate!==RATE)throw Error('16kHz音声処理に非対応です');
    await ac.audioWorklet.addModule('./mic-v6.mjs?v=20261209-61');
    if(id!==session)return;
    capture=new AudioWorkletNode(ac,'norakuro-pitch-v6');
    const mute=ac.createGain();mute.gain.value=0;ac.createMediaStreamSource(stream).connect(capture).connect(mute).connect(ac.destination);
    capture.port.onmessage=({data})=>{if(id===session)sample(data);};
    capture.onprocessorerror=()=>{if(id===session){void stop().then(()=>status('マイク解析エラー'));}};
    if(audio.ended)audio.currentTime=0;
    resetScore();running=true;starting=false;await audio.play();if(id!==session)return;
    status(scoring()?'採点中':'練習中（採点なし）');if(!inputFrames)$('micStatus').textContent='マイク解析データ待機中';updateButtons();
  }catch(e){if(id===session){await stop();status('開始失敗: '+e.message);}}
});
$('stop').addEventListener('click',()=>{void stop();});
audio.addEventListener('ended',()=>{void stop();});
audio.addEventListener('seeking',()=>{resetScore();});
audio.addEventListener('pause',()=>{clockAnchor=null;if(running)status('一時停止');});
audio.addEventListener('play',()=>{if(running)status(scoring()?'採点中':'練習中（採点なし）');else status('音源試聴中（採点なし）');});
audio.addEventListener('playing',()=>{if(running&&ac){clockAnchor={audio:audio.currentTime,context:ac.currentTime};acceptAfter=ac.currentTime;if(firstBin<0){firstBin=Math.floor(audio.currentTime/STEP);lastBin=firstBin-1;while(finished<ranges.length&&ranges[finished][1]<=firstBin)finished++;}}});
audio.addEventListener('ratechange',()=>{clockAnchor=null;});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&running)audio.pause();});
window.addEventListener('pagehide',()=>{session++;stream?.getTracks().forEach(t=>t.stop());if(objectUrl)URL.revokeObjectURL(objectUrl);if(shiftedUrl)URL.revokeObjectURL(shiftedUrl);});
function sample(data){
 if(!running||audio.paused||audio.seeking||!ac||!ref||data.time<acceptAfter)return;
 const offset=Math.max(-500,Math.min(1000,Number($('delay').value)||0))/1000;
 if(!clockAnchor)clockAnchor={audio:audio.currentTime,context:ac.currentTime};
 const predicted=clockAnchor.audio+(ac.currentTime-clockAnchor.context)*audio.playbackRate;
 if(Math.abs(predicted-audio.currentTime)>.09)clockAnchor={audio:audio.currentTime,context:ac.currentTime};
 const time=clockAnchor.audio+(data.time-clockAnchor.context)*audio.playbackRate-offset;
 const bin=Math.floor(time/STEP);if(bin<0||bin>=ref.cents.length||bin<=lastBin)return;
 if(firstBin<0){firstBin=bin;lastBin=bin-1;while(finished<ranges.length&&ranges[finished][1]<=bin)finished++;}
 const raw=data.confidence>=.78&&data.rms>=.002&&Number.isFinite(data.pitch)?data.pitch:null;
 inputFrames++;if(Number.isFinite(raw))voicedFrames++;
 $('micStatus').textContent=micStatus(inputFrames,voicedFrames,data.rms)+'（有声 '+voicedFrames+' / '+inputFrames+'）';
 pitch=raw;rms=data.rms;voice[bin]=raw;
 for(let i=Math.max(firstBin,lastBin+1);i<=bin;i++){const a=Number.isFinite(ref.cents[i]),b=i===bin&&Number.isFinite(raw);if(a)timing.target++;if(a&&b){timing.voiced++;timing.intersection++;}if(a)timing.union++;if(a&&i!==bin)marks.set(i,'miss');}
 lastBin=bin;
 const target=ref.cents[bin],adjusted=fold(raw,Number.isFinite(target)?target/100:null,$('octave').checked);
 const judged=Number.isFinite(target)?noteResult(raw,target/100,$('octave').checked):null;
 const result=judged?(judged.match?'match':'miss'):null;
 if(result)marks.set(bin,result);
 const guide=chart.notes.find(n=>n.start<=time&&time<n.end);const visual=fold(raw,guide?.midi??(Number.isFinite(target)?target/100:null),$('octave').checked);
 trail.push({time,pitch:marker.push(guide?visual:null),raw,result});while(trail.length&&trail[0].time<time-10)trail.shift();
 $('targetNote').textContent=guide?($('octave').checked?noteName(guide.midi):midiName(guide.midi)):'--';
 $('pitchHint').textContent=!guide?'歌唱待ち':raw===null?'有声音未検出':noteResult(raw,guide.midi,$('octave').checked).match?'音名一致':visual>guide.midi?'少し低く ↓':'少し高く ↑';
 $('note').textContent=$('octave').checked?noteName(raw):midiName(raw);$('actualNote').textContent=Number.isFinite(raw)?'実際の高さ：'+midiName(raw):'';$('level').value=Math.min(1,rms*4);
 if(bin%10===0||bin+1>=ranges[finished]?.[1])liveScore(bin);
}
function lyricsAt(t){
  const lines=chart?.lyrics||[],{active,upcoming}=lyricRows(lines,t);
  const el=$('currentLyric'),next=$('nextLyric'),phase=sectionState(sections,t,chart?.duration||0);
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
  const left=42, right=w-12, top=18,bottom=h-18, span=5.5,head=left+(right-left)*.25;
  if(chart){const section=sections.findIndex(s=>s.end>t);if(section!==rangeSection){rangeGoal=viewRange(chart.notes,section>=0?sections[section].start:t,span);rangeSection=section;}}
  const now=performance.now(),alpha=drawTime?1-Math.exp(-Math.min(100,now-drawTime)/180):1;drawTime=now;
  if(rangeGoal)range=range.map((v,i)=>v+(rangeGoal[i]-v)*alpha);
  const scale=(right-left)/span;
  const x=s=>head+(s-t)*scale;
  const y=n=>bottom-(n-range[0])/(range[1]-range[0])*(bottom-top);
  const row=(bottom-top)/(range[1]-range[0]),barH=Math.max(10,Math.min(30,row*1.7));
  ctx.font='10px system-ui';ctx.textBaseline='middle';
  for(let n=Math.ceil(range[0]);n<=range[1];n++){ctx.strokeStyle=n%12===0?'#8294a5':'#40566b';ctx.beginPath();ctx.moveTo(left,y(n));ctx.lineTo(right,y(n));ctx.stroke();if(n%3===0){ctx.fillStyle='#c9d5e3';ctx.fillText(midiName(n),3,y(n));}}
  ctx.save();ctx.beginPath();ctx.rect(left,0,right-left,h);ctx.clip();
  if(chart){const start=t-(head-left)/scale,end=t+(right-head)/scale;
    for(const n of chart.notes){if(n.end<start)continue;if(n.start>end)break;
      const x1=x(n.start),x2=x(n.end),yy=y(n.midi)-barH/2;
      ctx.fillStyle=COLORS.future;ctx.beginPath();ctx.roundRect(x1,yy,Math.max(1,x2-x1),barH,Math.min(4,(x2-x1)/2));ctx.fill();
      const first=Math.floor(n.start/STEP),last=Math.ceil(n.end/STEP);
      for(let b=first;b<last;b++){const color=marks.get(b);if(!color)continue;
        const a=Math.max(n.start,b*STEP),z=Math.min(n.end,(b+1)*STEP);
        if(z>a){ctx.fillStyle=COLORS[color];ctx.fillRect(x(a),yy,Math.max(1,x(z)-x(a)),barH);}
      }
      ctx.strokeStyle='#b1c0cd';ctx.lineWidth=.7;ctx.strokeRect(x1,yy,Math.max(1,x2-x1),barH);ctx.lineWidth=1;
    }
    if(running){ctx.strokeStyle='#62e4f1';ctx.lineWidth=3;ctx.beginPath();let previous=null;for(const point of trail){if(point.pitch===null){previous=null;continue;}const xx=x(point.time),yy=y(clamp(point.pitch,range[0],range[1]));if(previous&&point.time-previous.time<.14)ctx.lineTo(xx,yy);else ctx.moveTo(xx,yy);previous=point;}ctx.stroke();const point=trail.at(-1);if(point&&point.pitch!==null&&t-point.time<.3){const yy=y(clamp(point.pitch,range[0],range[1]));ctx.fillStyle='#62e4f1';ctx.beginPath();ctx.arc(x(point.time),yy,6,0,Math.PI*2);ctx.fill();}}
  }
  ctx.strokeStyle='#f6d94e';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(head,0);ctx.lineTo(head,h);ctx.stroke();ctx.restore();
  $('clock').textContent=timeLabel(t)+' / '+timeLabel(duration);
  if(chart){const index=sections.findIndex(s=>s.end>t);if(index!==lastSection){lastSection=index;$('sections').textContent=index>=0?'歌唱区間 '+(index+1)+' / '+sections.length:'演奏終了';}lyricsAt(t);}
  else{$('sections').replaceChildren();$('currentLyric').textContent='歌詞';$('nextLyric').textContent='';}
}
let lastDraw=0;
function loop(now){if(now-lastDraw>=33){draw();lastDraw=now;}requestAnimationFrame(loop);}
requestAnimationFrame(loop);
