// Vocal-only analysis. All coordinates remain on the original audio timeline.
const round=x=>Math.round(x*1000)/1000;
const med=a=>{const b=a.slice().sort((x,y)=>x-y);return b[Math.floor(b.length/2)]};
export function estimateMelody(mono,rate=16000,onProgress=()=>{}){
 const hop=Math.round(rate*.02),win=Math.round(rate*.064),n=Math.ceil(mono.length/hop),duration=mono.length/rate;
 const frames=[],energies=[];
 for(let i=0;i<n;i++){let sum=0;const a=i*hop,b=Math.min(mono.length,a+hop);for(let j=a;j<b;j++)sum+=mono[j]*mono[j];energies.push(Math.sqrt(sum/Math.max(1,b-a)));}
 const sorted=energies.slice().sort((a,b)=>a-b),peak=sorted[Math.floor((n-1)*.9)]||0;
 const gate=Math.max(.0008,peak*.045);
 let previous=null;
 // YIN normalized difference, retain plausible local minima, penalize octave jumps.
 const dec=2,sr=rate/dec,sz=Math.floor(win/dec),max=Math.min(Math.floor(sr/65),Math.floor(sz/2)-2),min=Math.floor(sr/1000);
 const a=new Float32Array(sz),d=new Float32Array(max+2);
 for(let i=0;i<n;i++){
   let midi=null,confidence=0;
   if(energies[i]>=gate){
     const center=i*hop+Math.floor(hop/2),offset=center-Math.floor(win/2);
     let mean=0;for(let j=0;j<sz;j++){const k=offset+j*dec;a[j]=((mono[k]||0)+(mono[k+1]||0))*.5;mean+=a[j];}mean/=sz;
     for(let j=0;j<sz;j++)a[j]-=mean;
     let cum=0;d[0]=1;
     for(let lag=1;lag<=max+1;lag++){let s=0;for(let j=0;j<sz-max-1;j++){const v=a[j]-a[j+lag];s+=v*v;}cum+=s;d[lag]=cum?s*lag/cum:1;}
     const candidates=[];
     for(let lag=min;lag<=max;lag++)if(d[lag]<.35&&d[lag]<=d[lag-1]&&d[lag]<=d[lag+1]){
       const den=2*(2*d[lag]-d[lag-1]-d[lag+1]),delta=den?Math.max(-.5,Math.min(.5,(d[lag+1]-d[lag-1])/den)):0;
       const m=69+12*Math.log2(sr/(lag+delta)/440);
       if(m>=36&&m<=84)candidates.push({m,quality:d[lag],lag});
     }
     if(candidates.length){
       const best=Math.min(...candidates.map(c=>c.quality));
       const plausible=candidates.filter(c=>c.quality<=best+.13);
       // Prefer the first credible period absent continuity, otherwise favor nearby melodic motion.
       plausible.sort((x,y)=>(x.quality+(previous===null?x.lag*.001:Math.min(24,Math.abs(x.m-previous))*.018))-(y.quality+(previous===null?y.lag*.001:Math.min(24,Math.abs(y.m-previous))*.018)));
       midi=plausible[0].m;confidence=1-plausible[0].quality;previous=midi;
     }
   }else previous=null;
   frames.push({midi,confidence,energy:energies[i]});
   if(i%300===0)onProgress(i/n);
 }
 const notes=stabilizeFrames(frames,.02,duration,gate);
 const windows=vocalWindows(frames,.02,duration,gate);
 return {notes,windows,gate,coverage:notes.reduce((s,n)=>s+n.end-n.start,0)/duration};
}
export function stabilizeFrames(frames,step,duration,gate){
 // Median over 100 ms; only bridge short gaps when both ends have the same pitch and energy remains.
 const raw=frames.map(f=>f.midi);
 const pitch=raw.map((v,i)=>{if(v===null)return null;const around=raw.slice(Math.max(0,i-2),i+3).filter(x=>x!==null&&Math.abs(x-v)<5);return Math.round(around.length?med(around):v);});
 for(let i=1;i<pitch.length-1;i++){
   if(pitch[i]===null)continue;
   const near=pitch.slice(Math.max(0,i-5),i).concat(pitch.slice(i+1,i+6)).filter(v=>v!==null);
   if(near.length>=6){const m=med(near);if(Math.abs(pitch[i]-m)>=11&&Math.abs(pitch[i]-m-12*Math.round((pitch[i]-m)/12))<=1)pitch[i]-=12*Math.round((pitch[i]-m)/12);}
 }
 for(let i=0;i<pitch.length;){if(pitch[i]!==null){i++;continue;}let j=i;while(j<pitch.length&&pitch[j]===null)j++;
   if(i>0&&j<pitch.length&&j-i<=6&&pitch[i-1]===pitch[j]&&frames.slice(i,j).some(f=>f.energy>=gate*.65))pitch.fill(pitch[i-1],i,j);i=j;
 }
 // Absorb tiny pitch fluctuations only if bounded by the same sustained note.
 for(let i=1;i<pitch.length-1;){let j=i+1;while(j<pitch.length&&pitch[j]===pitch[i])j++;
   if(pitch[i]!==null&&j-i<=4&&pitch[i-1]!==null&&pitch[i-1]===pitch[j]&&Math.abs(pitch[i]-pitch[i-1])<=2)pitch.fill(pitch[i-1],i,j);i=j;
 }
 const notes=[];for(let i=0;i<pitch.length;){let j=i+1;while(j<pitch.length&&pitch[j]===pitch[i])j++;
   if(pitch[i]!==null&&(j-i)*step>=.099)notes.push({start:round(i*step),end:round(Math.min(duration,j*step)),midi:pitch[i]});i=j;
 }return notes.filter(n=>n.end>n.start);
}
export function vocalWindows(frames,step,duration,gate){
 // Use voiced evidence to distinguish singing/speech from intro and instrumental breaks.
 const runs=[];for(let i=0;i<frames.length;i++){
  if(frames[i].midi===null||frames[i].confidence<.68||frames[i].energy<gate)continue;
  const a=i*step,b=Math.min(duration,(i+1)*step),last=runs.at(-1);
  if(last&&a-last.end<.65){last.end=b;last.voiced+=step;}else runs.push({start:a,end:b,voiced:step});
 }
 const windows=[];for(const run of runs){if(run.voiced<.18)continue;
  const start=Math.max(0,run.start-.18),end=Math.min(duration,run.end+.22);
  for(let a=start;a<end-.05;a+=14){const b=Math.min(end,a+14);windows.push({start:round(a),end:round(b),voiceStart:round(Math.max(a,run.start)),voiceEnd:round(Math.min(b,run.end))});}
 }return windows;
}
export function wordsToLyrics(chunks,window,duration){
 const words=[];let previousEnd=window.voiceStart;
 const cleaned=(chunks||[]).filter(x=>typeof x.text==='string'&&Number.isFinite(x.timestamp?.[0])&&Number.isFinite(x.timestamp?.[1]));
 for(const x of cleaned){
  const text=x.text.replace(/\((?:音楽|拍手|music|applause)\)|\[(?:音楽|music|applause)\]|♪+/gi,'').trimEnd();
  if(!text.trim()||text.length>70||/(.{2,12})\1{3,}/u.test(text))continue;
  const start=round(Math.max(previousEnd,window.voiceStart,window.start+x.timestamp[0]));
  const end=round(Math.min(duration,window.voiceEnd+.12,window.start+x.timestamp[1]));
  if(end-start<.025)continue;
  const prior=words.at(-1);
  if(prior&&prior.text.trim()===text.trim()&&start-prior.end<.12)continue;
  words.push({start,end,text});previousEnd=end;
 }
 const lyrics=[];let group=[];
 const flush=()=>{if(!group.length)return;lyrics.push({start:group[0].start,end:group.at(-1).end,text:group.map(w=>w.text).join('').trim(),words:group});group=[];};
 for(const word of words){const last=group.at(-1);if(last&&(word.start-last.end>.55||word.end-group[0].start>5.5||group.map(w=>w.text).join('').length+word.text.length>32))flush();group.push(word);if(/[。！？!?]$/.test(word.text.trim()))flush();}flush();return lyrics;
}
export function tidyLyrics(lines){
 const out=[];let repeats=0,lastText='';
 for(const l of lines.sort((a,b)=>a.start-b.start)){if(!l.text.trim()||l.start<0||l.end<=l.start)continue;
   const text=l.text.trim();repeats=text===lastText?repeats+1:0;lastText=text;
   // Do not silently invent replacement lyrics; repeated suspect lines are flagged for review.
   const prev=out.at(-1);if(prev&&l.start<prev.end-.01)continue;
   out.push({...l,...(repeats>=2?{review:true}:{})});
 }return out;
}
