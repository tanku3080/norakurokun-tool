import {STEP} from './frames-v6.mjs?v=20261209-61';
// Optional local playback correction. Never changes the original chart or lyrics.
export function adjustGuide(practice,duration,offsetMs=0,endSec=null){
 const delta=Math.round(Math.max(-1000,Math.min(1000,Number(offsetMs)||0))/10);
 const size=practice.reference.cents.length,limit=Math.max(0,Math.min(size,Math.round((Number.isFinite(endSec)?Math.min(duration,endSec):duration)/STEP)));
 const notes=[],cents=Array(size).fill(null);
 for(const n of practice.notes){const a=Math.max(0,Math.round(n.start/STEP)+delta),b=Math.min(limit,Math.round(n.end/STEP)+delta);if(b<=a)continue;
  notes.push({start:a*STEP,end:Math.min(duration,b*STEP),midi:n.midi});cents.fill(n.midi*100,a,b);}
 return {notes,reference:{...practice.reference,cents}};
}
export function micStatus(frames,voiced,level){if(!frames)return 'マイク解析データ未受信';if(voiced)return 'マイク音程検出中';return level>=.002?'音声入力あり・音程未検出':'マイク入力が小さい／無音';}
