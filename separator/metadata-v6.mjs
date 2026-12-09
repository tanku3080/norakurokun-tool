import {detectPitch,hzToMidi} from '../karaoke/core.mjs?v=20261208-4';

const round=x=>Math.round(x*1000)/1000;
export function monoResample(stem,rate=16000) {
  const {left,right}=stem;
  if(!left.length||left.length!==right.length)throw Error('Invalid vocal data');
  const out=new Float32Array(Math.floor(left.length*rate/44100));
  for(let i=0;i<out.length;i++){
    const a=Math.floor(i*44100/rate),b=Math.min(left.length,Math.max(a+1,Math.floor((i+1)*44100/rate)));
    let sum=0;for(let j=a;j<b;j++)sum+=(left[j]+right[j])*.5;
    out[i]=sum/(b-a);
  }
  return out;
}
export function makeLyrics(chunks,duration){
  const result=[];
  const source=Array.isArray(chunks)?chunks:[];
  for(let i=0;i<source.length;i++){
    const chunk=source[i];
    const [a,b]=chunk.timestamp||[];
    if(!Number.isFinite(a)||typeof chunk.text!=='string')continue;
    // Whisper may leave the final end time open. Bound it by the next known start or the audio end.
    const next=source.slice(i+1).find(c=>Number.isFinite(c.timestamp?.[0])&&c.timestamp[0]>a);
    const endEstimate=!Number.isFinite(b);
    const boundedEnd=endEstimate?(next?.timestamp[0]??duration):b;
    const start=round(Math.max(0,Math.min(duration,a))),end=round(Math.max(0,Math.min(duration,boundedEnd)));
    const text=chunk.text.trim();
    if(text&&end>start)result.push({start,end,text,words:[],...(endEstimate?{endEstimated:true}:{})});
  }
  return result.sort((a,b)=>a.start-b.start);
}
export function estimateNotes(mono,rate=16000,onProgress=()=>{}){
  // Use 8 kHz for low-cost monophonic analysis, with 64 ms windows every 40 ms.
  const down=new Float32Array(Math.floor(mono.length/2));
  for(let i=0;i<down.length;i++)down[i]=(mono[i*2]+mono[i*2+1])*.5;
  const sr=rate/2,hop=Math.round(sr*.04),duration=mono.length/rate;
  const frame=new Float32Array(512),notes=[];
  let current=null,start=0;
  for(let i=0;i<=Math.ceil(down.length/hop);i++){
    const t=Math.min(duration,i*hop/sr);let note=null;
    if(i*hop<down.length){
      frame.fill(0);
      const center=i*hop+Math.floor(hop/2),offset=center-Math.floor(frame.length/2);
      const from=Math.max(0,offset),to=Math.min(down.length,offset+frame.length);
      if(to>from)frame.set(down.subarray(from,to),from-offset);
      const found=detectPitch(frame,sr);
      if(found.hz){const n=Math.round(hzToMidi(found.hz));if(n>=0&&n<=127)note=n;}
    }
    if(note!==current){if(current!==null&&t-start>=.079)notes.push({start:round(start),end:round(t),midi:current});current=note;start=t;}
    if(i%250===0)onProgress(Math.min(1,i*hop/down.length));
  }
  return notes;
}
function vlq(value){const bytes=[value&127];while((value>>=7)>0)bytes.unshift((value&127)|128);return bytes;}
export function makeMidi(notes){
  const events=[];
  for(const n of notes){const start=Math.round(n.start*960),end=Math.max(start+1,Math.round(n.end*960));
    events.push([start,1,0x90,n.midi,80],[end,0,0x80,n.midi,0]);}
  events.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  const track=[0,255,81,3,7,161,32];let last=0;
  for(const [time,_,status,n,v] of events){track.push(...vlq(time-last),status,n,v);last=time;}
  track.push(0,255,47,0);
  const result=new Uint8Array(22+track.length);
  result.set([77,84,104,100,0,0,0,6,0,0,0,1,1,224,77,84,114,107]);
  new DataView(result.buffer).setUint32(18,track.length);result.set(track,22);return result;
}
export function metadataFiles(duration,notes,lyrics,language,reference){
  const json=x=>new Blob([JSON.stringify(x,null,2)],{type:'application/json'});
  return {
    lyrics:json({version:1,timeUnit:'seconds',language,lyrics}),
    chart:json({version:1,timeUnit:'seconds',duration:round(duration),language,notes,lyrics,analysisVersion:6,...(reference?{reference}:{})}),
    midi:new Blob([makeMidi(notes)],{type:'audio/midi'})
  };
}
