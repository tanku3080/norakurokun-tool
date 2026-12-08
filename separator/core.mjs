export const SAMPLE_RATE=44100, MAX_SECONDS=600, MAX_BYTES=80*1024*1024;
export function sumAccompaniment(result){
  const keys=['drums','bass','other'];
  const length=result.vocals.left.length;
  const left=new Float32Array(length),right=new Float32Array(length);
  for(const key of keys){
    const part=result[key];
    if(part.left.length!==length||part.right.length!==length)throw Error('分離結果の長さが不正です');
    for(let i=0;i<length;i++){left[i]+=part.left[i];right[i]+=part.right[i];}
  }
  return {left,right};
}
export function encodeMp3(stem,Encoder){
  const {left,right}=stem;
  if(!left.length||left.length!==right.length)throw Error('音源データが不正です');
  let peak=0;
  for(let i=0;i<left.length;i++)peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));
  if(!Number.isFinite(peak))throw Error('音源に不正な値があります');
  const gain=peak>1?1/peak:1,encoder=new Encoder(2,SAMPLE_RATE,128),chunks=[];
  for(let i=0;i<left.length;i+=1152){
    const n=Math.min(1152,left.length-i),a=new Int16Array(n),b=new Int16Array(n);
    for(let j=0;j<n;j++){a[j]=Math.round(Math.max(-1,Math.min(1,left[i+j]*gain))*32767);b[j]=Math.round(Math.max(-1,Math.min(1,right[i+j]*gain))*32767);}
    const chunk=encoder.encodeBuffer(a,b);if(chunk.length)chunks.push(new Uint8Array(chunk));
  }
  const last=encoder.flush();if(last.length)chunks.push(new Uint8Array(last));
  return new Blob(chunks,{type:'audio/mpeg'});
}
