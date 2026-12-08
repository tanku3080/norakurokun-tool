export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function phrases(notes,lyrics,duration){
 // Prefer actual lyric phrases, split long instrumental gaps; never divide song into arbitrary eighths.
 const spans=[];
 for(const n of notes){const last=spans.at(-1);if(last&&n.start-last.end<1.25&&n.end-last.start<=10){last.end=n.end;}else spans.push({start:n.start,end:n.end});}
 return spans;
}
export function viewRange(notes,t,span=8){
 const near=notes.filter(n=>n.end>=t-2&&n.start<=t+span);
 if(!near.length)return [55,72];
 const p=near.map(n=>n.midi).sort((a,b)=>a-b);
 const low=p[Math.floor((p.length-1)*.08)],high=p[Math.ceil((p.length-1)*.92)];
 const mid=(low+high)/2,half=Math.max(5,Math.ceil((high-low)/2)+2);
 return [Math.floor(mid-half),Math.ceil(mid+half)];
}
export function sectionState(notes,t,duration){
 const next=notes.find(n=>n.end>t);
 if(!next)return {label:'後奏',wait:null};
 const prev=notes.findLast(n=>n.end<=t);
 if(next.start-t>1.2)return {label:prev?'間奏':'イントロ',wait:next.start-t};
 return {label:next.start>t?'歌唱準備':'歌唱区間',wait:next.start>t?next.start-t:null};
}
export function alignOctave(pitch,target,enabled=true){
 return enabled&&Number.isFinite(pitch)&&target?pitch+12*Math.round((target.midi-pitch)/12):pitch;
}
export function lyricRows(lines,t){
 const index=lines.findIndex(l=>l.start<=t&&t<l.end);
 const next=lines.findIndex(l=>l.start>t);
 return {active:index>=0?lines[index]:null,upcoming:next>=0?lines[next]:null};
}
export function cleanChartWarning(chart){
 const total=chart.notes.reduce((s,n)=>s+n.end-n.start,0);
 const short=chart.notes.filter(n=>n.end-n.start<.15).length;
 const warnings=[];
 if(chart.notes.length&&short/chart.notes.length>.5)warnings.push('短すぎる音符が多数');
 if(total/chart.duration<.18)warnings.push('音程データが少ない');
 if(chart.lyrics.some(l=>l.end-l.start>15||l.text.length>100))warnings.push('長すぎる歌詞区間');
 if(chart.lyrics.some((l,i)=>i>0&&l.start<chart.lyrics[i-1].end-.05))warnings.push('歌詞区間の重複');
 if(!chart.lyrics.length)warnings.push('歌詞なし');
 if(chart.notes.length&&chart.lyrics[0]?.start<chart.notes[0].start-3)warnings.push('歌詞と音程の開始位置が不一致');
 return warnings;
}
