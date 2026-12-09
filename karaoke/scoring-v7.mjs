import {fold} from './frames-v6.mjs?v=20261209-61';
import {partialPoint} from './guide-v7.mjs';
const finite=Number.isFinite;
function cost(a,b,octave){if(a===null&&b===null)return 0;if(!finite(a)||!finite(b))return 2;return Math.min(4,Math.abs(fold(b,a/100,octave)-a/100));}
// Banded DTW: fixed endpoints, monotone (1,1),(1,2),(2,1), no cross-phrase matching.
// Returns one input index per reference frame; missing observations remain missing.
export function alignPhrase(ref,input,octave=true,band=50){
 const n=ref.length,m=input.length;if(!n||n!==m||n>850)throw Error('DTW range');
 const width=2*band+1,dp=new Float64Array((n+1)*width).fill(Infinity),prev=new Uint8Array(dp.length);
 const idx=(i,j)=>i*width+j-i+band;
 const get=(i,j)=>i<0||j<0||i>n||j>m||Math.abs(i-j)>band?Infinity:dp[idx(i,j)];
 dp[idx(0,0)]=0;
 for(let i=1;i<=n;i++)for(let j=Math.max(1,i-band);j<=Math.min(m,i+band);j++){
  const c=cost(ref[i-1],input[j-1],octave)+.004*Math.abs(i-j);
  let best=get(i-1,j-1)+c,step=1;
  if(j>=2){const v=get(i-1,j-2)+c+cost(ref[i-1],input[j-2],octave)+ .12;if(v<best){best=v;step=2;}}
  if(i>=2){const v=get(i-2,j-1)+c+cost(ref[i-2],input[j-1],octave)+ .12;if(v<best){best=v;step=3;}}
  dp[idx(i,j)]=best;prev[idx(i,j)]=step;
 }
 const map=Array.from({length:n},(_,i)=>i);let i=n,j=m;
 while(i>0&&j>0){const step=prev[idx(i,j)];map[i-1]=j-1;if(step===3){map[i-2]=j-1;i-=2;j--;}else if(step===2){i--;j-=2;}else{i--;j--;}}
 return map;
}
export function evaluateFrames(ref,input,map=null,octave=true,tolerance=.75){
 let target=0,voiced=0,hit=0,aligned=0,union=0,intersection=0,onsetSum=0,onsets=0;
 const marks=[];
 for(let i=0;i<ref.length;i++){
  const a=ref[i],b=input[i],p=input[map?map[i]:i];
  if(finite(a))union++;if(finite(a)&&finite(b))intersection++;
  if(!finite(a)){marks.push(null);continue;}target++;
  if(finite(b))voiced++;
  if(i===0||!finite(ref[i-1])){onsets++;let j=i;while(j<Math.min(i+50,ref.length)&&finite(ref[j])&&!finite(input[j]))j++;if(j<ref.length&&finite(ref[j])&&finite(input[j]))onsetSum+=Math.max(0,1-(j-i)/50);}
  if(finite(p)){aligned++;const points=partialPoint(fold(p,a/100,octave)-a/100);hit+=points;marks.push(points>=.5?'match':'miss');}else marks.push('miss');
 }
 return {target,voiced,hit,aligned,union,intersection,onsetSum,onsets,marks};
}
export function summarize(s){
 const pitch=s.aligned?s.hit/s.aligned:0, rhythm=s.onsets?s.onsetSum/s.onsets:0,coverage=s.target?s.voiced/s.target:0;
 return {pitch:Math.round(pitch*100),rhythm:Math.round(rhythm*100),coverage:Math.round(coverage*100),overall:Math.round(100*(.65*pitch*coverage+.25*rhythm+.10*coverage))};
}
