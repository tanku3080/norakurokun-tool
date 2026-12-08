import {SAMPLE_RATE,MAX_SECONDS,MAX_BYTES} from './core.mjs';
import {metadataFiles} from './metadata.mjs';
const $=id=>document.getElementById(id);
let worker=null,busy=false,generation=0,urls=[];
function update(){ $('start').disabled=busy||!$('media').files.length||!$('consent').checked;$('cancel').disabled=!busy;$('media').disabled=busy;$('consent').disabled=busy;$('language').disabled=busy; }
function status(text,progress){$('status').textContent=text;$('progress').value=Number.isFinite(progress)?Math.max(0,Math.min(1,progress)):0;}
function clearOutputs(){urls.forEach(url=>URL.revokeObjectURL(url));urls=[];$('outputs').replaceChildren();}
function stop(text){generation++;worker?.terminate();worker=null;busy=false;status(text,0);update();}
function output(label,name,blob,preview=false){const url=URL.createObjectURL(blob);urls.push(url);const row=document.createElement('div');row.className='result';
 const heading=document.createElement('strong');heading.textContent=label+' / '+(blob.size/1024/1024).toFixed(2)+' MiB';
 const audio=document.createElement('audio');if(preview){audio.src=url;audio.controls=true;audio.preload='none';}
 const link=document.createElement('a');link.href=url;link.download=name;link.className='download';link.textContent=name+' を保存';row.append(heading);if(preview)row.append(audio);row.append(link);$('outputs').append(row);}
$('media').onchange=update;$('consent').onchange=update;$('cancel').onclick=()=>stop('中止しました');
$('start').onclick=async()=>{
 if(busy||!$('consent').checked)return;
 const file=$('media').files[0];if(!file||file.size>MAX_BYTES){status('80 MiB以下の音源を指定してください',0);return;}
 busy=true;const id=++generation;clearOutputs();$('lyricsPreview').textContent='';update();status('音源を読み込み中…',0);
 try{
   // OfflineAudioContext decodes and resamples to the model's required 44.1kHz.
   const ctx=new OfflineAudioContext(2,1,SAMPLE_RATE);
   const buffer=await ctx.decodeAudioData(await file.arrayBuffer());
   if(id!==generation)return;
   if(!Number.isFinite(buffer.duration)||buffer.duration<=0||buffer.duration>MAX_SECONDS)throw Error('音源は10分以下にしてください');
   const left=new Float32Array(buffer.getChannelData(0)),right=new Float32Array(buffer.getChannelData(Math.min(1,buffer.numberOfChannels-1)));
   worker=new Worker('./worker.mjs',{type:'module'});
   worker.onmessage=({data})=>{if(id!==generation)return;
    if(data.type==='progress')status(data.text,data.progress);
    else if(data.type==='error')stop('分離失敗: '+data.message);
    else if(data.type==='separated'){
      worker.terminate();
      const {mono,notes,accompaniment,duration}=data;
      const language=$('language').value;
      worker=new Worker('./transcribe.mjs',{type:'module'});
      worker.onerror=()=>{if(id===generation)stop('歌詞認識の開始に失敗しました。');};
      worker.onmessage=({data:message})=>{
        if(id!==generation)return;
        if(message.type==='progress')status(message.text,message.progress);
        else if(message.type==='error')stop('歌詞抽出失敗: '+message.message);
        else if(message.type==='lyrics'){
          const meta=metadataFiles(duration,notes,message.lyrics,language);
          output('伴奏','accompaniment.mp3',accompaniment,true);
          output('歌詞・表示タイミング','lyrics.json',meta.lyrics);
          output('歌唱メロディー','melody.mid',meta.midi);
          output('カラオケ画面用データ','chart.json',meta.chart);
          $('lyricsPreview').textContent=message.lyrics.length?message.lyrics.map(l=>l.start.toFixed(2)+'秒 – '+l.end.toFixed(2)+'秒　'+l.text).join('\n'):'歌詞を認識できませんでした。音源・言語を確認してください。';
          worker.terminate();worker=null;busy=false;
          status(message.lyrics.length&&notes.length?'変換完了':'変換完了（歌詞または音程が未検出）',1);update();
        }
      };
      worker.postMessage({mono,duration,language},[mono.buffer]);
    }
   };
   worker.onerror=()=>{if(id===generation)stop('AI処理を開始できません。ブラウザや通信環境を確認してください。');};
   worker.postMessage({left,right},[left.buffer,right.buffer]);
 }catch(e){if(id===generation)stop('読み込み失敗: '+e.message);}
};
window.addEventListener('pagehide',()=>{worker?.terminate();clearOutputs();});update();
