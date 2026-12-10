import {parseInput,alignLyrics} from './lyrics-alignment-l1.mjs';
import {SAMPLE_RATE,MAX_SECONDS,MAX_BYTES} from './core.mjs?v=20261208-4';
import {metadataFiles} from './metadata-v7.mjs';
import {bindEditor} from './editor-v7.mjs';
const $=id=>document.getElementById(id);
let worker=null,busy=false,generation=0,urls=[],sourceUrl=null;
function update(){ $('start').disabled=busy||!$('media').files.length||!$('consent').checked;$('cancel').disabled=!busy;$('media').disabled=busy;$('consent').disabled=busy;$('language').disabled=busy;$('model').disabled=busy;$('knownLyrics').disabled=busy;$('knownReadings').disabled=busy; }
function status(text,progress){$('status').textContent=text;$('progress').value=Number.isFinite(progress)?Math.max(0,Math.min(1,progress)):0;}
function clearOutputs(){urls.forEach(url=>URL.revokeObjectURL(url));urls=[];$('outputs').replaceChildren();}
function stop(text){$('lyricsState').textContent=text;generation++;worker?.terminate();worker=null;busy=false;status(text,0);update();}
function showLyrics(lyrics){
  $('lyricsPreview').replaceChildren();
  $('lyricsState').textContent=lyrics.length?lyrics.length+'フレーズを抽出（AI推定）':'歌詞を認識できませんでした。歌詞の言語と歌声の明瞭さを確認してください。';
  for(const l of lyrics){const row=document.createElement('div');row.className='lyric-row';const t=document.createElement('span');t.className='lyric-time';t.textContent=l.start.toFixed(2)+' – '+l.end.toFixed(2)+' 秒';const text=document.createElement('span');text.className='lyric-text';text.textContent=l.text;row.append(t,text);$('lyricsPreview').append(row);}
}
function output(label,name,blob,preview=false){const url=URL.createObjectURL(blob);urls.push(url);const row=document.createElement('div');row.className='result';row.dataset.name=name;
 const heading=document.createElement('strong');heading.textContent=label+' / '+(blob.size/1024/1024).toFixed(2)+' MiB';
 const audio=document.createElement('audio');if(preview){audio.src=url;audio.controls=true;audio.preload='none';}
 const link=document.createElement('a');link.href=url;link.download=name;link.className='download';link.textContent=name+' を保存';row.append(heading);if(preview)row.append(audio);row.append(link);$('outputs').append(row);}
$('media').onchange=update;$('consent').onchange=update;$('cancel').onclick=()=>stop('中止しました');
$('start').onclick=async()=>{
 if(busy||!$('consent').checked)return;
 const file=$('media').files[0];if(!file||file.size>MAX_BYTES){status('80 MiB以下の音源を指定してください',0);return;}
 let known;try{known=parseInput($('knownLyrics').value,$('knownReadings').value);}catch(e){status('歌詞入力: '+e.message,0);return;}
 $('alignmentPanel').hidden=true;$('alignmentRows').replaceChildren();
 busy=true;const id=++generation;clearOutputs();$('referenceAudio').pause();$('referenceAudio').removeAttribute('src');if(sourceUrl)URL.revokeObjectURL(sourceUrl);sourceUrl=URL.createObjectURL(file);$('editorControls').hidden=true;$('lyricsPreview').replaceChildren();$('lyricsState').textContent='伴奏分離・歌詞抽出を処理中です。';update();status('音源を読み込み中…',0);
 try{
   // OfflineAudioContext decodes and resamples to the model's required 44.1kHz.
   const ctx=new OfflineAudioContext(2,1,SAMPLE_RATE);
   const buffer=await ctx.decodeAudioData(await file.arrayBuffer());
   if(id!==generation)return;
   if(!Number.isFinite(buffer.duration)||buffer.duration<=0||buffer.duration>MAX_SECONDS)throw Error('音源は10分以下にしてください');
   const left=new Float32Array(buffer.getChannelData(0)),right=new Float32Array(buffer.getChannelData(Math.min(1,buffer.numberOfChannels-1)));
   worker=new Worker('./worker-v6.mjs?v=20261209-61',{type:'module'});
   worker.onmessage=({data})=>{if(id!==generation)return;
    if(data.type==='progress')status(data.text,data.progress);
    else if(data.type==='error')stop('分離失敗: '+data.message);
    else if(data.type==='separated'){
      worker.terminate();
      const {mono,notes,windows,reference,accompaniment,duration}=data;
      output('伴奏','accompaniment.mp3',accompaniment,true);
      $('lyricsState').textContent='歌詞認識中です。伴奏は生成済みです。';
      const language=$('language').value;
      worker=new Worker('./transcribe-v4.mjs',{type:'module'});
      worker.onerror=()=>{if(id===generation)stop('歌詞認識の開始に失敗しました。');};
      worker.onmessage=({data:message})=>{
        if(id!==generation)return;
        if(message.type==='progress')status(message.text,message.progress);
        else if(message.type==='error')stop('歌詞抽出失敗: '+message.message);
        else if(message.type==='lyrics'){
          const meta=metadataFiles(duration,notes,message.lyrics,language,reference);
          output('歌詞・表示タイミング','lyrics.json',meta.lyrics);
          output('カラオケ画面用データ','chart.json',meta.chart);
          showLyrics(message.lyrics);
          if(known.length){
            $('alignmentPanel').hidden=false;
            try{
              const report=alignLyrics(known,message.lyrics,notes);
              $('alignmentStatus').textContent='文字一致 '+report.matched+'／未確認 '+report.unconfirmed+'／未対応の認識トークン '+report.extra.length+'。時刻はWhisperの単語区間、音高や役割の正しさは保証しない。読み不明はモーラ数を表示しない。';
              for(const line of report.lines){
                const p=document.createElement('p');
                const time=line.start===null?'時刻未確認':line.start.toFixed(2)+'–'+line.end.toFixed(2)+'秒';
                p.textContent=line.line+'. '+line.display+' ／ '+time+' ／ 一致 '+line.exact+'/'+line.tokenCount+'・近似 '+line.near+'・未確認 '+line.unconfirmed+' ／ モーラ '+(line.moraCount??'不明')+' ／ 音符 '+(line.notes??'不明');
                $('alignmentRows').append(p);
              }
            }catch(e){$('alignmentStatus').textContent='照合診断に失敗（素材生成には影響なし）: '+e.message;}
          }
          bindEditor({duration,notes,language,lyrics:message.lyrics,output,sourceUrl,reference,clearMetadata:()=>{for(const row of $('outputs').querySelectorAll('.result:not([data-name="accompaniment.mp3"])')){URL.revokeObjectURL(row.querySelector('a').href);row.remove();}}});
          worker.terminate();worker=null;busy=false;
          status(message.lyrics.length&&notes.length?'変換完了':'変換完了（歌詞または音程が未検出）',1);update();
        }else stop('歌詞認識の応答形式が不正です。ページを更新してください。');
      };
      worker.postMessage({mono,duration,language,windows,model:$('model').value},[mono.buffer]);
    }else stop('音源分離の応答形式が不正です。ページを更新してください。');
   };
   worker.onerror=()=>{if(id===generation)stop('AI処理を開始できません。ブラウザや通信環境を確認してください。');};
   worker.postMessage({left,right},[left.buffer,right.buffer]);
 }catch(e){if(id===generation)stop('読み込み失敗: '+e.message);}
};
window.addEventListener('pagehide',()=>{worker?.terminate();clearOutputs();if(sourceUrl)URL.revokeObjectURL(sourceUrl);});status('待機中（v7 / L1診断）',0);update();
