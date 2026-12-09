import {STEP,fold} from './frames-v6.mjs?v=20261209-61';
import {guideNotes,partialPoint} from './guide-v7.mjs';
const finite=Number.isFinite;
const names=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
export function pitchClass(midi){return finite(midi)?((Math.round(midi)%12)+12)%12:null;}
export function noteName(midi){const p=pitchClass(midi);return p===null?'--':names[p];}
export function noteResult(pitch,target,octave=true){
 if(!finite(pitch)||!finite(target))return {match:false,points:0,error:null};
 const error=fold(pitch,target,octave)-target;
 const match=octave?pitchClass(pitch)===pitchClass(target):Math.round(pitch)===Math.round(target);
 return {match,points:match?1:partialPoint(error),error};
}
// Normalize the display register without changing note names or timing.
// Short gaps split only at >=500ms. A weighted median register and a
// minimum-cost continuous contour avoid D5-D4-D5 detector octave flips.
export function normalizeRegister(reference){
 const cents=reference.cents,out=cents.slice(),groups=[];let group=[],last=-Infinity;
 for(let i=0;i<cents.length;){if(!finite(cents[i])){i++;continue;}let j=i+1;const midi=Math.round(cents[i]/100);while(j<cents.length&&finite(cents[j])&&Math.round(cents[j]/100)===midi)j++;
  if(i-last>=50&&group.length){groups.push(group);group=[];}
  group.push({a:i,b:j,midi});last=j;i=j;
 }
 if(group.length)groups.push(group);
 for(const rows of groups){
  const sorted=rows.slice().sort((a,b)=>a.midi-b.midi),total=rows.reduce((s,n)=>s+n.b-n.a,0);let sum=0,anchor=sorted[0].midi;
  for(const n of sorted){sum+=n.b-n.a;if(sum>=total/2){anchor=n.midi;break;}}
  const candidates=rows.map(n=>{const m=fold(n.midi,anchor);return [m-12,m,m+12].filter(x=>x>=0&&x<=127);});
  let scores=[],back=[];
  for(let i=0;i<rows.length;i++){const n=rows[i],cs=candidates[i],prev=candidates[i-1],next=[],parents=[];
   for(const x of cs){const emission=(.05*Math.abs(x-anchor)+.008*Math.abs(x-n.midi))*Math.min(20,n.b-n.a);let best=Infinity,at=-1;
    if(!i)best=0;else for(let k=0;k<prev.length;k++){const d=Math.abs(x-prev[k]),v=scores[k]+.24*d+.65*Math.max(0,d-5);if(v<best){best=v;at=k;}}
    next.push(best+emission);parents.push(at);
   }scores=next;back.push(parents);
  }
  let k=scores.indexOf(Math.min(...scores));
  for(let i=rows.length-1;i>=0;i--){const n=rows[i],shift=(candidates[i][k]-n.midi)*100;for(let j=n.a;j<n.b;j++)out[j]=cents[j]+shift;k=back[i][k];}
 }
 return {...reference,cents:out};
}
// Guide and scoring use the same nominal target note, while the captured
// 10ms frames, DTW and original extracted pitch remain independent.
// Only visible target bars are scored; null intervals remain unscored.
export function buildPracticeChart(reference,duration,mode='easy',octave=true){
 const normalized=octave?normalizeRegister(reference):reference;
 const notes=guideNotes(normalized,duration,mode);
 const cents=Array(reference.cents.length).fill(null);
 for(const n of notes){const a=Math.max(0,Math.round(n.start/STEP)),b=Math.min(cents.length,Math.round(n.end/STEP));for(let i=a;i<b;i++)cents[i]=n.midi*100;}
 return {notes,reference:{...reference,cents}};
}
