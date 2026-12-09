import {STEP,fold} from './frames-v6.mjs?v=20261209-61';
import {alignPhrase as alignV8} from './scoring-v8.mjs';
export const alignPhrase=(ref,input,octave=true,band=50)=>alignV8(ref,input,octave,band);
const finite=Number.isFinite;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const median=a=>{const b=a.slice().sort((x,y)=>x-y);return b[Math.floor(b.length/2)];};

// v9 scoring: note-level judgement, five items, nonlinear score conversion.
// The goal is a distribution where ordinary singing lands in the mid-80s and
// only genuinely accurate singing passes 90, instead of a pitch-matching test.
// Original, uncalibrated presets; not commercial scoring algorithms.
// Pitch tolerances are in semitones: full points inside `full`, zero at `zero`,
// linear between. Curve anchors map the weighted raw score (0-100) to points.
export const PRESETS={
 enjoy:{full:.5,zero:1.5,trimHead:.15,trimTail:.1,stabilityFull:15,stabilityZero:60,
  weights:{pitch:40,rhythm:20,stability:15,expression:25},
  curve:[[0,0],[15,40],[30,62],[45,74],[60,82],[75,89],[88,95],[100,100]]},
 precision:{full:.5,zero:1.2,trimHead:.1,trimTail:.05,stabilityFull:12,stabilityZero:45,
  weights:{pitch:50,rhythm:20,stability:15,expression:15},
  curve:[[0,0],[20,38],[40,58],[55,70],[70,80],[85,89],[95,96],[100,100]]}
};
export function partialCurve(error,preset=PRESETS.enjoy){
 const a=Math.abs(error);
 if(a<=preset.full)return 1;
 if(a>=preset.zero)return 0;
 return 1-(a-preset.full)/(preset.zero-preset.full);
}
export function convertScore(raw,preset=PRESETS.enjoy){
 const c=preset.curve;
 if(!(raw>0))return 0;
 for(let i=1;i<c.length;i++){
  if(raw<=c[i][0]){const [x0,y0]=c[i-1],[x1,y1]=c[i];return y0+(y1-y0)*(raw-x0)/(x1-x0);}
 }
 return 100;
}
// Bound each DTW window without splitting a displayed note; very long notes
// use direct comparison rather than dropping any part of the note.
export function scoringRanges(notes){
 const ranges=[];for(const n of notes){const a=Math.round(n.start/STEP),b=Math.round(n.end/STEP),last=ranges.at(-1);
 if(last&&a-last[1]<=50&&b-last[0]<=800)last[1]=b;else ranges.push([a,b]);}
 return ranges;
}
export function sliceNotes(notes,start,end,offset=start,minPartial=1){
 return notes.flatMap(n=>{const a=Math.round(n.start/STEP),b=Math.round(n.end/STEP),x=Math.max(a,start),y=Math.min(b,end);
 if(y<=x||(b>end&&y-x<minPartial))return [];
 return [{start:(x-offset)*STEP,end:(y-offset)*STEP,midi:n.midi,clippedStart:x>a,clippedEnd:y<b}];});
}
export function emptyTotals9(){
 return {pitchSum:0,pitchWeight:0,stabilitySum:0,stabilityWeight:0,onsetSum:0,onsets:0,
  expression:{vibrato:0,shakuri:0,kobushi:0,fall:0,sustained:0,notes:0,scored:0}};
}
export function addTotals9(a,b){
 a.pitchSum+=b.pitchSum;a.pitchWeight+=b.pitchWeight;
 a.stabilitySum+=b.stabilitySum;a.stabilityWeight+=b.stabilityWeight;
 a.onsetSum+=b.onsetSum;a.onsets+=b.onsets;
 for(const k of Object.keys(a.expression))a.expression[k]+=b.expression[k];
 return a;
}
// Median-5 smoothing for technique detection only: frame jitter must not
// read as vibrato or kobushi. Pitch and stability keep the raw frames.
function smoothSeries(values){
 return values.map((v,i)=>{
  if(!finite(v))return null;
  const around=[];
  for(let j=Math.max(0,i-2);j<Math.min(values.length,i+3);j++)if(finite(values[j]))around.push(values[j]);
  return median(around);
 });
}
function detectVibrato(core){
 const med=median(core),sorted=core.slice().sort((x,y)=>x-y);
 const depth=(sorted[Math.floor(sorted.length*.9)]-sorted[Math.floor(sorted.length*.1)])*50;
 let crossings=0,prev=0;
 for(const p of core){const s=Math.sign(p-med);if(s&&prev&&s!==prev)crossings++;if(s)prev=s;}
 const rate=crossings/2/(core.length*STEP);
 return rate>=3.5&&rate<=8&&depth>=15&&depth<=110;
}
function detectShakuri(series,midi){
 const span=Math.min(25,Math.max(5,Math.round(series.length*.3)));
 let first=null,reached=false;
 for(let i=0;i<Math.min(series.length,span);i++){
  const p=series[i];if(!finite(p))continue;
  if(first===null)first=p;
  if(Math.abs(p-midi)<=.5){reached=true;break;}
 }
 return first!==null&&reached&&first<=midi-.8;
}
function detectKobushi(core,med){
 // One brief excursion with stable pitch around it; continuous wobble is not kobushi.
 let excursions=0,run=0,stableBefore=0;
 for(let i=0;i<core.length;i++){
  if(Math.abs(core[i]-med)>=.7){run++;continue;}
  if(run>=3&&run<=15&&stableBefore>=5)excursions++;
  run=0;
  stableBefore=Math.abs(core[i]-med)<=.3?stableBefore+1:0;
 }
 return excursions===1;
}
function detectFall(series,med){
 const span=Math.min(20,Math.max(4,Math.round(series.length*.2)));
 for(let i=series.length-1;i>=Math.max(0,series.length-span);i--){
  if(finite(series[i]))return series[i]<=med-.8;
 }
 return false;
}
// Judge each guide note by the median of its core frames. Head/tail transitions
// (shakuri, fall) are trimmed out of the pitch judgement and counted as
// expression instead, so ornaments are rewarded rather than punished twice.
// notes: [{start,end,midi}] in seconds, relative to the voice slice start.
// voice: 10ms pitch frames (midi float or null). map: DTW index map or null.
export function evaluateNotes(notes,voice,map=null,octave=true,preset=PRESETS.enjoy){
 const totals=emptyTotals9(),noteMarks=[];
 let prevMidi=null,prevEnd=-Infinity;
 for(const n of notes){
  const a=Math.max(0,Math.round(n.start/STEP)),b=Math.min(voice.length,Math.round(n.end/STEP));
  const len=b-a;if(len<=0)continue;
  totals.expression.notes++;
  const at=i=>{const p=voice[map?map[i]:i];return finite(p)?fold(p,n.midi,octave):null;};
  const rawAt=i=>{const p=voice[i];return finite(p)?fold(p,n.midi,octave):null;};
  // Rhythm: when the sung pitch arrives at this note (closer to it than to
  // the previous note), so a consistently sharp singer is not punished twice.
  // Legato repeats of the same pitch count as on time.
  totals.onsets++;
  const arrived=i=>{
   const p=rawAt(i);if(!finite(p))return false;
   const dThis=Math.abs(p-n.midi);
   if(prevMidi===null||a-prevEnd>3)return dThis<=1.5;
   return dThis<=1.5&&dThis<=Math.abs(fold(p,prevMidi,octave)-prevMidi);
  };
  let delay=null;
  if(n.clippedStart||(prevMidi!==null&&a-prevEnd<=3&&Math.abs(fold(n.midi,prevMidi,octave)-prevMidi)<.001&&arrived(a))){delay=0;}else if(arrived(a)){
   let i=a;while(i>Math.max(0,a-30)&&arrived(i-1))i--;
   delay=i-a;
  }else{
   for(let i=a+1;i<Math.min(b,a+51);i++){if(arrived(i)){delay=i-a;break;}}
  }
  totals.onsetSum+=delay===null?0:clamp(delay<=0?1+Math.min(0,delay+5)/60:1-Math.max(0,delay-5)/50,0,1);
  prevMidi=n.midi;prevEnd=b;
  const head=len>=8?Math.min(6,Math.round(len*preset.trimHead)):0;
  const tail=len>=8?Math.min(4,Math.round(len*preset.trimTail)):0;
  const alignedCore=[],rawCore=[];
  for(let i=a+head;i<b-tail;i++){alignedCore.push(at(i));rawCore.push(rawAt(i));}
  const core=alignedCore.filter(finite);
  const weight=Math.max(1,len-head-tail);
  totals.pitchWeight+=weight;totals.stabilityWeight+=weight;
  if(core.length<Math.min(weight,Math.max(2,weight*.25))){noteMarks.push({points:0,error:null,vibrato:false});continue;}
  totals.expression.scored++;
  const med=median(core),error=med-n.midi;
  // Median accuracy plus per-frame accuracy: wild oscillation around the
  // target must not pass as perfect pitch.
  const framePoints=core.reduce((s,p)=>s+partialCurve(p-n.midi,preset),0)/core.length;
  const points=.5*partialCurve(error,preset)+.5*framePoints;
  totals.pitchSum+=points*weight*Math.min(1,core.length/weight+.15);
  // Stability is judged after the pitch arrives, so a shakuri approach
  // is not also punished as wobble.
  // Technique timing is never DTW warped or compressed across unvoiced gaps.
  const rawVoiced=rawCore.filter(finite),runs=[];let run=[];
  for(const p of rawCore){if(finite(p))run.push(p);else if(run.length){runs.push(run);run=[];}}if(run.length)runs.push(run);
  const longest=runs.sort((a,b)=>b.length-a.length)[0]||[];
  const rawMed=rawVoiced.length?median(rawVoiced):n.midi;
  const mean=rawVoiced.length?rawVoiced.reduce((s,x)=>s+x,0)/rawVoiced.length:0;
  const std=rawVoiced.length?Math.sqrt(rawVoiced.reduce((s,x)=>s+(x-mean)**2,0)/rawVoiced.length)*100:Infinity;
  const reliable=rawVoiced.length>=weight*.75&&points>=.6&&Math.abs(rawMed-n.midi)<=preset.zero;
  const vibrato=reliable&&longest.length>=50&&Math.abs(median(longest)-n.midi)<=preset.full&&detectVibrato(smoothSeries(longest));
  if(len>=50)totals.expression.sustained++;
  if(vibrato)totals.expression.vibrato++;
  const stability=(vibrato?1:clamp(1-Math.max(0,std-preset.stabilityFull)/(preset.stabilityZero-preset.stabilityFull),0,1))*Math.min(1,rawVoiced.length/weight+.15);
  totals.stabilitySum+=stability*weight;
  const series=[];for(let i=a;i<b;i++)series.push(rawAt(i));
  const smooth=smoothSeries(series);
  if(reliable&&!n.clippedStart&&detectShakuri(smooth,n.midi))totals.expression.shakuri++;
  if(reliable&&longest.length>=15&&!vibrato&&detectKobushi(smoothSeries(longest),rawMed))totals.expression.kobushi++;
  if(reliable&&!n.clippedEnd&&detectFall(smooth,rawMed))totals.expression.fall++;
  noteMarks.push({points,error,vibrato});
 }
 return {...totals,noteMarks};
}
// s: totals from evaluateNotes plus coverage (voiced target ratio 0-1).
export function summarize9(s,preset=PRESETS.enjoy){
 const pitch=s.pitchWeight?s.pitchSum/s.pitchWeight:0;
 const stability=s.stabilityWeight?s.stabilitySum/s.stabilityWeight:0;
 const rhythm=s.onsets?s.onsetSum/s.onsets:0;
 const e=s.expression;
 // Plain but accurate singing keeps half the expression points; techniques
 // earn the rest. The floor scales with how much was actually sung.
 const techniques=clamp((e.vibrato*2+e.shakuri+e.kobushi+e.fall)/Math.max(1,e.notes*.5),0,1);
 const expression=e.notes?(e.scored/e.notes)*(.5+.5*techniques):0;
 const coverage=finite(s.coverage)?clamp(s.coverage,0,1):0;
 const w=preset.weights;
 let raw=w.pitch*pitch+w.rhythm*rhythm+w.stability*stability+w.expression*expression;
 // Pitch gate: rhythm and stability cannot fully compensate for wrong notes.
 raw*=.55+.45*pitch;
 // Coverage guard: singing only the easy parts must not inflate the score.
 if(coverage<.75)raw*=coverage/.75;
 return {pitch:Math.round(pitch*100),rhythm:Math.round(rhythm*100),
  stability:Math.round(stability*100),expression:Math.round(expression*100),
  coverage:Math.round(coverage*100),overall:coverage===0?0:Math.round(Math.min(convertScore(raw,preset),100*coverage+20,60+40*pitch))};
}
