// Shared 16 kHz / 2048-sample / 10 ms analysis for reference and microphone.
export const RATE=16000,WINDOW=2048,HOP=160,STEP=.01;
const finite=Number.isFinite, clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const median=a=>{const b=a.slice().sort((x,y)=>x-y);return b[Math.floor(b.length/2)];};
export function fold(p,ref,octave=true){return octave&&finite(p)&&finite(ref)?p+12*Math.round((ref-p)/12):p;}
export function createDetector(){
 const a=new Float32Array(WINDOW/2),d=new Float32Array(136);
 return (input,gate=.002)=>{
  let mean=0,power=0;for(let i=0;i<input.length;i++)mean+=input[i];mean/=input.length;
  for(let i=0;i<input.length;i++){const v=input[i]-mean;power+=v*v;}
  const rms=Math.sqrt(power/input.length);if(rms<gate)return {pitch:null,rms,confidence:0};
  for(let i=0;i<a.length;i++)a[i]=(input[2*i]+input[2*i+1])*.5-mean;
  const min=8,max=133,len=a.length-max-1;let total=0;
  for(let lag=1;lag<=max+1;lag++){let sum=0;for(let i=0;i<len;i++){const v=a[i]-a[i+lag];sum+=v*v;}total+=sum;d[lag]=total?sum*lag/total:1;}
  let lag=min;while(lag<=max){if(d[lag]<.22){while(lag<max&&d[lag+1]<d[lag])lag++;break;}lag++;}
  if(lag>max)return {pitch:null,rms,confidence:0};
  const den=2*(2*d[lag]-d[lag-1]-d[lag+1]),delta=den?clamp((d[lag+1]-d[lag-1])/den,-.5,.5):0;
  const pitch=69+12*Math.log2(8000/(lag+delta)/440),confidence=1-d[lag];
  return {pitch:finite(pitch)&&pitch>=35&&pitch<=84?pitch:null,rms,confidence};
 };
}
export function smoothReference(raw){
 // Preserve rests; median only within contiguous voiced neighborhoods. Repair isolated octave errors.
 const fixed=raw.slice();
 for(let i=1;i<raw.length-1;i++){
  if(!finite(raw[i]))continue;
  const before=raw.slice(Math.max(0,i-8),i).filter(finite),after=raw.slice(i+1,i+9).filter(finite);
  if(before.length>=4&&after.length>=4){const a=median(before),b=median(after);if(Math.abs(a-b)<1.5){const m=(a+b)/2,p=fold(raw[i],m);if(Math.abs(raw[i]-m)>10&&Math.abs(p-m)<1)fixed[i]=p;}}
 }
 const out=fixed.map((p,i)=>{
  if(!finite(p))return null;
  const around=[p];for(const dir of [-1,1])for(let j=1;j<=4;j++){const x=fixed[i+j*dir];if(!finite(x))break;around.push(x);}
  return Math.round(median(around)*4)*25; // quarter-semitone resolution, not integer MIDI notes
 });
 // Remove isolated voiced blips (<60 ms); do not fabricate pitch in gaps.
 for(let i=0;i<out.length;){if(out[i]===null){i++;continue;}let j=i+1;while(j<out.length&&out[j]!==null)j++;if(j-i<6)out.fill(null,i,j);i=j;}
 return out;
}
export function extractReference(mono,onProgress=()=>{}){
 const detector=createDetector(),frame=new Float32Array(WINDOW),raw=[],n=Math.ceil(mono.length/HOP);
 // Adaptive gate from 10ms blocks, independent of peak outliers.
 const levels=[];for(let i=0;i<n;i++){let s=0;const end=Math.min(mono.length,(i+1)*HOP);for(let j=i*HOP;j<end;j++)s+=mono[j]*mono[j];levels.push(Math.sqrt(s/Math.max(1,end-i*HOP)));}
 const sorted=levels.slice().sort((a,b)=>a-b),gate=Math.max(.0008,(sorted[Math.floor(.9*(n-1))]||0)*.035);
 for(let i=0;i<n;i++){
  const center=i*HOP+HOP/2,offset=center-WINDOW/2;
  frame.fill(0);const a=Math.max(0,offset),b=Math.min(mono.length,offset+WINDOW);if(b>a)frame.set(mono.subarray(a,b),a-offset);
  const v=levels[i]>=gate?detector(frame,gate):{pitch:null,confidence:0};
  raw.push(v.confidence>=.78?v.pitch:null);if(i%500===0)onProgress(i/n);
 }
 return {hopMs:10,window:WINDOW,sampleRate:RATE,origin:'vocal-frames',cents:smoothReference(raw)};
}
export function notesToReference(notes,duration){
 const cents=Array(Math.ceil(duration/STEP)).fill(null);let k=0;
 for(let i=0;i<cents.length;i++){const t=(i+.5)*STEP;while(k<notes.length&&notes[k].end<=t)k++;if(notes[k]&&notes[k].start<=t)cents[i]=notes[k].midi*100;}
 return {hopMs:10,window:WINDOW,sampleRate:RATE,origin:'legacy-notes',cents};
}
export function getReference(chart){
 if(chart.reference===undefined)return notesToReference(chart.notes,chart.duration);
 const r=chart.reference;
 if(!r||r.hopMs!==10||r.window!==WINDOW||r.sampleRate!==RATE||!['vocal-frames','edited-notes','legacy-notes'].includes(r.origin)||!Array.isArray(r.cents)||Math.abs(r.cents.length-Math.ceil(chart.duration/STEP))>1||r.cents.length>60020||r.cents.some(x=>x!==null&&(!Number.isInteger(x)||x<0||x>12700)))throw Error('フレーム音程データが不正です');
 return r;
}
export function displayNotes(reference,duration,tolerance=.5){
 // Every voiced frame remains represented by a bar. Short ornaments can merge
 // only if every represented frame stays inside the same scoring tolerance.
 const cents=reference.cents,rows=[];
 for(let i=0;i<cents.length;){if(cents[i]===null){i++;continue;}const midi=Math.round(cents[i]/100);let j=i+1,lo=cents[i],hi=cents[i];
  while(j<cents.length&&cents[j]!==null&&Math.round(cents[j]/100)===midi){lo=Math.min(lo,cents[j]);hi=Math.max(hi,cents[j]);j++;}
  rows.push({a:i,b:j,midi,lo,hi});i=j;
 }
 const within=(r,m)=>Math.max(Math.abs(r.lo-m*100),Math.abs(r.hi-m*100))<=tolerance*100+1e-6;
 const joined=[];
 for(const row of rows){
  const last=joined.at(-1);
  if(last&&row.a-last.b<=4){
   // Never flatten two sustained distinct pitches. Long rests are untouched.
   const anchor=last.b-last.a>=row.b-row.a?last.midi:row.midi;
   if((last.midi===row.midi||Math.min(last.b-last.a,row.b-row.a)<18)&&within(last,anchor)&&within(row,anchor)){
    last.b=row.b;last.midi=anchor;last.lo=Math.min(last.lo,row.lo);last.hi=Math.max(last.hi,row.hi);continue;
   }
  }
  joined.push({...row});
 }
 return joined.filter(n=>n.a*STEP<duration).map(n=>({start:n.a*STEP,end:Math.min(duration,n.b*STEP),midi:n.midi}));
}
export function phraseRanges(ref){
 // Split at real rests >= 500 ms, cap each independent alignment at 8 seconds.
 const ranges=[];let start=-1,last=-1;
 for(let i=0;i<ref.length;i++){if(!finite(ref[i]))continue;if(start<0)start=i;else if(i-last>50||i-start>=800){ranges.push([start,last+1]);start=i;}last=i;}
 if(start>=0)ranges.push([start,last+1]);return ranges;
}
function cost(a,b,octave){if(a===null&&b===null)return 0;if(!finite(a)||!finite(b))return 2;return Math.min(4,Math.abs(fold(b,a/100,octave)-a/100));}
// Banded DTW: fixed endpoints, monotone (1,1),(1,2),(2,1), no cross-phrase matching.
// Returns one input index per reference frame; missing observations remain missing.
export function alignPhrase(ref,input,octave=true,band=20){
 const n=ref.length,m=input.length;if(!n||n!==m||n>850)throw Error('DTW range');
 const width=2*band+1,dp=new Float64Array((n+1)*width).fill(Infinity),prev=new Uint8Array(dp.length);
 const idx=(i,j)=>i*width+j-i+band;
 const get=(i,j)=>i<0||j<0||i>n||j>m||Math.abs(i-j)>band?Infinity:dp[idx(i,j)];
 dp[idx(0,0)]=0;
 for(let i=1;i<=n;i++)for(let j=Math.max(1,i-band);j<=Math.min(m,i+band);j++){
  const c=cost(ref[i-1],input[j-1],octave)+.02*Math.abs(i-j);
  let best=get(i-1,j-1)+c,step=1;
  if(j>=2){const v=get(i-1,j-2)+c+cost(ref[i-1],input[j-2],octave)+.35;if(v<best){best=v;step=2;}}
  if(i>=2){const v=get(i-2,j-1)+c+cost(ref[i-2],input[j-1],octave)+.35;if(v<best){best=v;step=3;}}
  dp[idx(i,j)]=best;prev[idx(i,j)]=step;
 }
 const map=Array.from({length:n},(_,i)=>i);let i=n,j=m;
 while(i>0&&j>0){const step=prev[idx(i,j)];map[i-1]=j-1;if(step===3){map[i-2]=j-1;i-=2;j--;}else if(step===2){i--;j-=2;}else{i--;j--;}}
 return map;
}
export function evaluateFrames(ref,input,map=null,octave=true,tolerance=.75){
 let target=0,voiced=0,hit=0,aligned=0,union=0,intersection=0;
 const marks=[];
 for(let i=0;i<ref.length;i++){
  const a=ref[i],b=input[i],p=input[map?map[i]:i];
  if(finite(a)||finite(b))union++;if(finite(a)&&finite(b))intersection++;
  if(!finite(a)){marks.push(null);continue;}target++;
  if(finite(b))voiced++;
  if(finite(p)){aligned++;if(Math.abs(fold(p,a/100,octave)-a/100)<=tolerance){hit++;marks.push('match');}else marks.push('miss');}else marks.push('miss');
 }
 return {target,voiced,hit,aligned,union,intersection,marks};
}
export function summarize(s){
 const pitch=s.aligned?s.hit/s.aligned:0, rhythm=s.union?s.intersection/s.union:0,coverage=s.target?s.voiced/s.target:0;
 return {pitch:Math.round(pitch*100),rhythm:Math.round(rhythm*100),coverage:Math.round(coverage*100),overall:Math.round(100*(.65*pitch*coverage+.25*rhythm+.10*coverage))};
}
