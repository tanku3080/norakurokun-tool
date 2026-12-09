import {STEP,fold} from './frames-v6.mjs?v=20261209-61';
const finite=Number.isFinite,median=a=>a.slice().sort((x,y)=>x-y)[Math.floor(a.length/2)];
export function guideNotes(reference,duration,mode='easy'){
 const raw=reference.cents.map(x=>finite(x)?x/100:null);
 if(mode==='original')return runs(raw.map(x=>x===null?null:Math.round(x)),duration);
 const p=raw.slice(),gap=mode==='easy'?16:8,min=mode==='easy'?18:10,near=mode==='easy'?2:1;
 // Repair octave/subharmonic islands only when stable surrounding evidence supports it.
 for(let i=0;i<p.length;i++){if(p[i]===null)continue;const a=raw.slice(Math.max(0,i-20),i).filter(finite),b=raw.slice(i+1,i+21).filter(finite);if(a.length>=5&&b.length>=5){const x=median(a),y=median(b);if(Math.abs(x-y)<=2&&Math.abs(p[i]-(x+y)/2)>=9){const q=fold(p[i],(x+y)/2);if(Math.abs(q-(x+y)/2)<=2)p[i]=q;}}}
 // Join short detector dropouts bounded by neighboring pitches; long breaks stay empty.
 for(let i=0;i<p.length;){if(p[i]!==null){i++;continue;}let j=i;while(j<p.length&&p[j]===null)j++;if(i>0&&j<p.length&&j-i<=gap){const a=median(p.slice(Math.max(0,i-10),i).filter(finite)),b=median(p.slice(j,j+10).filter(finite));if(finite(a)&&finite(b)&&Math.abs(a-b)<=near)p.fill(Math.round((a+b)/2),i,j);}i=j;}
 const q=p.map((x,i)=>{if(x===null)return null;const a=[x];for(const d of [-1,1])for(let j=1;j<=Math.floor(min/2);j++){const v=p[i+d*j];if(!finite(v))break;a.push(v);}return Math.round(median(a));});
 // Short ornaments merge into the nearest sustained neighbor. Do not extend through rests.
 for(let pass=0;pass<2;pass++){const seg=runs(q,duration);for(let i=0;i<seg.length;i++){const n=seg[i];const a=seg[i-1],b=seg[i+1];if(a&&b&&a.midi===b.midi&&Math.abs(a.midi-n.midi)<=near&&n.end-n.start<=(min+4)*STEP+1e-6&&Math.abs(a.end-n.start)<.001&&Math.abs(b.start-n.end)<.001){q.fill(a.midi,Math.round(n.start/STEP),Math.round(n.end/STEP));continue;}if(n.end-n.start>=min*STEP-1e-6)continue;const cand=[a,b].filter(v=>v&&v.end-v.start>=min*STEP-1e-6&&Math.abs(v.midi-n.midi)<=near&&(Math.abs(v.end-n.start)<.001||Math.abs(v.start-n.end)<.001));cand.sort((x,y)=>Math.abs(x.midi-n.midi)-Math.abs(y.midi-n.midi)||(y.end-y.start)-(x.end-x.start));if(cand.length)q.fill(cand[0].midi,Math.round(n.start/STEP),Math.round(n.end/STEP));}}
 return runs(q,duration).filter(n=>n.end-n.start>=min*STEP-1e-6);
}
function runs(q,duration){const out=[];for(let i=0;i<q.length;){let j=i+1;while(j<q.length&&q[j]===q[i])j++;if(q[i]!==null&&i*STEP<duration)out.push({start:i*STEP,end:Math.min(duration,j*STEP),midi:q[i]});i=j;}return out;}
export function markerFilter(){let h=[],ema=null;return {reset(){h=[];ema=null;},push(p){if(!finite(p)){h=[];ema=null;return null;}h.push(p);if(h.length>5)h.shift();const m=median(h);ema=ema===null?m:ema+.2*(m-ema);return ema;}};}
export function shiftReference(ref,key){if(!Number.isInteger(key)||Math.abs(key)>6)throw Error('キー範囲');return {...ref,cents:ref.cents.map(x=>finite(x)?x+key*100:null)};}
export function partialPoint(delta){const a=Math.abs(delta);return a<=.5?1:a>=1?0:2*(1-a);}
