export const MODES={original:{min:0,gap:0,near:0,tolerance:.5},normal:{min:.18,gap:.10,near:1,tolerance:.75},easy:{min:.25,gap:.16,near:2,tolerance:1}};
const dur=n=>n.end-n.start;
const round=x=>Math.round(x*1000)/1000;
const gap=(a,b)=>b.start-a.end;
export function simplifyNotes(notes,mode='easy'){
 const p=MODES[mode]||MODES.easy;
 if(!p.min)return notes.map(n=>({...n}));
 const rows=notes.map(n=>({...n}));
 // Only repair isolated short octave/subharmonic spikes when surrounding anchors agree.
 for(let i=1;i<rows.length-1;i++){
  const a=rows[i-1],b=rows[i],c=rows[i+1];
  if(dur(b)>=p.min||gap(a,b)>p.gap||gap(b,c)>p.gap||Math.abs(a.midi-c.midi)>p.near)continue;
  const ref=dur(a)>=dur(c)?a:c;
  if(dur(ref)>=p.min&&Math.abs(b.midi-ref.midi)>=10)b.midi=ref.midi;
 }
 function joinSame(list){const out=[];for(const n of list){const a=out.at(-1);if(a&&a.midi===n.midi&&gap(a,n)<=p.gap+1e-6)a.end=n.end;else out.push({...n});}return out;}
 let list=joinSame(rows);
 // A-B-A: omit short neighboring excursions, preserving sustained distinct notes.
 for(let i=1;i<list.length-1;i++){
  const a=list[i-1],b=list[i],c=list[i+1];
  if(a.midi===c.midi&&dur(b)<p.min&&Math.abs(a.midi-b.midi)<=p.near&&gap(a,b)<=p.gap+1e-6&&gap(b,c)<=p.gap+1e-6&&(dur(a)>=p.min||dur(c)>=p.min))b.midi=a.midi;
 }
 list=joinSame(list);
 // Absorb a short nearby note into a longer anchor; never average across a true pitch change.
 for(let i=0;i<list.length;i++){
  const n=list[i];if(dur(n)>=p.min-1e-6)continue;
  const a=list[i-1],b=list[i+1];
  const candidates=[a&&gap(a,n)<=p.gap+1e-6?a:null,b&&gap(n,b)<=p.gap+1e-6?b:null].filter(x=>x&&dur(x)>=p.min-1e-6&&Math.abs(x.midi-n.midi)<=p.near);
  candidates.sort((x,y)=>Math.abs(x.midi-n.midi)-Math.abs(y.midi-n.midi)||dur(y)-dur(x));
  if(candidates.length)n.midi=candidates[0].midi;
 }
 list=joinSame(list);
 // Combine two nearby short fragments only when their combined voiced time is sufficient.
 const paired=[];for(let i=0;i<list.length;i++){const a=list[i],b=list[i+1];if(b&&dur(a)<p.min&&dur(b)<p.min&&dur(a)+dur(b)>=p.min-1e-6&&gap(a,b)<=p.gap+1e-6&&Math.abs(a.midi-b.midi)<=p.near){paired.push({start:a.start,end:b.end,midi:dur(a)>=dur(b)?a.midi:b.midi});i++;}else paired.push(a);}
 list=joinSame(paired);
 // Drop isolated fragments, rather than inventing a target in a rest. Retain all sustained notes.
 return list.filter(n=>dur(n)>=p.min-1e-6).map(n=>({...n,start:round(n.start),end:round(n.end)}));
}
export function createPitchFilter(mode='easy'){
 let history=[],last=null,pending=null,invalid=0;
 function unavailable(){invalid++;if(invalid>=3){last=null;pending=null;history=[];}return {pitch:null,omit:mode!=='original'&&invalid<3};}
 return {reset(){history=[];last=null;pending=null;invalid=0;},push(raw){
  if(!Number.isFinite(raw)){history=[];pending=null;return unavailable();}
  if(mode==='original')return {pitch:raw,omit:false};
  if(last!==null&&Math.abs(raw-last)>4){
   if(pending===null||Math.abs(raw-pending)>1.5){pending=raw;return unavailable();}
   history=[];last=null;
  }
  invalid=0;pending=null;history.push(raw);if(history.length>3)history.shift();
  const near=history.filter(x=>Math.abs(x-raw)<=2);const sorted=near.slice().sort((a,b)=>a-b);
  last=sorted.length===2?(sorted[0]+sorted[1])/2:sorted[Math.floor(sorted.length/2)];
  return {pitch:last,omit:false};
 }};
}
export function judgePitch(target,pitch,mode='easy',octave=true,omit=false){
 if(!target||omit)return null;
 if(!Number.isFinite(pitch))return 'miss';
 const adjusted=octave?pitch+12*Math.round((target.midi-pitch)/12):pitch;
 return Math.abs(adjusted-target.midi)<=(MODES[mode]||MODES.easy).tolerance?'match':'miss';
}
