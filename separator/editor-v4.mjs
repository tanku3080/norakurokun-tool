import {metadataFiles} from './metadata.mjs?v=20261208-4';
export function parseLrc(text,duration){
 const rows=[];const offset=Number(text.match(/^\[offset:([+-]?\d+)\]/mi)?.[1]||0)/1000;
 for(const line of text.split(/\r?\n/)){const times=[...line.matchAll(/\[(\d+):(\d{2})(?:\.(\d{1,3}))?\]/g)];const label=line.replace(/\[[^\]]*\]/g,'').trim();if(!label)continue;
 for(const t of times){const start=Number(t[1])*60+Number(t[2])+Number('0.'+(t[3]||'0'))-offset;if(start>=0&&start<duration)rows.push({start,text:label});}}
 rows.sort((a,b)=>a.start-b.start);return rows.filter((x,i)=>!i||x.start>rows[i-1].start).map((x,i,a)=>({...x,end:Math.min(duration,a[i+1]?.start??x.start+5,x.start+8),words:[],review:true}));
}
export function readRows(root,duration){
 const lyrics=[...root.querySelectorAll('.edit-lyric')].map(row=>{
  const [a,b,t]=row.querySelectorAll('input,textarea');const start=Number(a.value),end=Number(b.value),text=t.value.trim();
  if(!a.value||!b.value||!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>duration+.001||!text||text.length>120)throw Error('歌詞・開始・終了時刻を確認してください');
  const original=row.original;
  const same=original&&Math.abs(start-original.start)<.001&&Math.abs(end-original.end)<.001&&text===original.text;
  return {start,end,text,words:same?original.words:[]};
 }).sort((a,b)=>a.start-b.start);
 for(let i=1;i<lyrics.length;i++)if(lyrics[i].start<lyrics[i-1].end-.001)throw Error('歌詞の表示時間が重なっています');
 return lyrics;
}
export function bindEditor({duration,notes,language,lyrics,output,clearMetadata}){
 const root=document.getElementById('lyricsPreview'),state=document.getElementById('lyricsState'),panel=document.getElementById('editorControls');
 panel.hidden=false;
 function add(line={start:0,end:1,text:'',words:[]}){
  const row=document.createElement('div');row.className='edit-lyric';row.original=line;
  const input=(value,label)=>{const x=document.createElement('input');x.type='number';x.step='.01';x.min='0';x.max=String(duration);x.value=Number(value).toFixed(2);x.setAttribute('aria-label',label);return x;};
  const a=input(line.start,'開始秒'),b=input(line.end,'終了秒'),text=document.createElement('textarea');text.rows=2;text.value=line.text;text.setAttribute('aria-label','歌詞');
  const play=document.createElement('button');play.textContent='試聴';play.onclick=()=>{const audio=document.querySelector('#outputs audio');if(audio){audio.currentTime=Math.max(0,Number(a.value)-.7);audio.play().catch(()=>{});}};
  const del=document.createElement('button');del.textContent='削除';del.onclick=()=>row.remove();row.append(a,b,text,play,del);root.append(row);
 }
 root.replaceChildren();lyrics.forEach(add);
 state.textContent=lyrics.length?lyrics.length+'フレーズ（AI推定・要確認）':'歌詞未検出。歌詞を手動追加するかLRCを読み込んでください。';
 document.getElementById('addLyric').onclick=()=>add({start:0,end:Math.min(2,duration),text:'',words:[]});
 document.getElementById('importLrc').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>1024*1024)throw Error('LRCが大きすぎます');const rows=parseLrc(await file.text(),duration);if(!rows.length)throw Error('有効なタイムタグがありません');root.replaceChildren();rows.forEach(add);state.textContent='LRCを読み込みました。終了時刻は要確認。';}catch(e){state.textContent=e.message;}};
 document.getElementById('saveEdits').onclick=()=>{try{
  const corrected=readRows(root,duration);
  const meta=metadataFiles(duration,notes,corrected,language);
  clearMetadata();output('歌詞・表示タイミング','lyrics.json',meta.lyrics);output('歌唱メロディー','melody.mid',meta.midi);output('カラオケ画面用データ','chart.json',meta.chart);state.textContent='修正を反映したファイルを生成しました。';
 }catch(e){state.textContent=e.message;}};
}
