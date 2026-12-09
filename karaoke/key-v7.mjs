// Offline key shift; keeps sample count fixed. No audio is uploaded.
export const SOUND_TOUCH_URL='https://cdn.jsdelivr.net/npm/soundtouchjs@0.2.1/dist/soundtouch.js';
export async function transposeStereo(left,right,key,load=()=>import(SOUND_TOUCH_URL)){
 if(left.length!==right.length||!left.length||!Number.isInteger(key)||Math.abs(key)>6)throw Error('キー変更の入力が不正です');
 if(key===0)return {left,right};
 const {SoundTouch,SimpleFilter}=await load(),pipe=new SoundTouch();pipe.pitchSemitones=key;pipe.tempo=1;pipe.rate=1;
 const length=left.length,padded=length+44100*2;
 const source={extract(out,count,pos){const n=Math.max(0,Math.min(count,padded-pos));for(let i=0;i<n;i++){out[2*i]=left[pos+i]||0;out[2*i+1]=right[pos+i]||0;}return n;}};
 const filter=new SimpleFilter(source,pipe),block=new Float32Array(8192),a=new Float32Array(length),b=new Float32Array(length);
 let pos=0;while(pos<length){const n=filter.extract(block,Math.min(4096,length-pos));if(!n)throw Error('キー変更処理が途中で終了しました');for(let i=0;i<n;i++){a[pos+i]=block[i*2];b[pos+i]=block[i*2+1];}pos+=n;}return {left:a,right:b};
}
export function waveBlob(left,right){const n=left.length,buffer=new ArrayBuffer(44+4*n),v=new DataView(buffer);const tag=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i));};tag(0,'RIFF');v.setUint32(4,36+n*4,true);tag(8,'WAVE');tag(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,44100,true);v.setUint32(28,176400,true);v.setUint16(32,4,true);v.setUint16(34,16,true);tag(36,'data');v.setUint32(40,n*4,true);for(let i=0;i<n;i++){v.setInt16(44+i*4,Math.round(Math.max(-1,Math.min(1,left[i]))*32767),true);v.setInt16(46+i*4,Math.round(Math.max(-1,Math.min(1,right[i]))*32767),true);}return new Blob([buffer],{type:'audio/wav'});}
