import {SAMPLE_RATE,MAX_SECONDS,MAX_BYTES} from './core.mjs';
const $=id=>document.getElementById(id);
let worker=null,busy=false,generation=0,urls=[];
function update(){ $('start').disabled=busy||!$('media').files.length||!$('consent').checked;$('cancel').disabled=!busy;$('media').disabled=busy;$('consent').disabled=busy; }
function status(text,progress){$('status').textContent=text;$('progress').value=Number.isFinite(progress)?Math.max(0,Math.min(1,progress)):0;}
function clearOutputs(){urls.forEach(url=>URL.revokeObjectURL(url));urls=[];$('outputs').replaceChildren();}
function stop(text){generation++;worker?.terminate();worker=null;busy=false;status(text,0);update();}
function output(label,name,blob){const url=URL.createObjectURL(blob);urls.push(url);const row=document.createElement('div');row.className='result';
 const heading=document.createElement('strong');heading.textContent=label+' / '+(blob.size/1024/1024).toFixed(2)+' MiB';
 const audio=document.createElement('audio');audio.src=url;audio.controls=true;audio.preload='none';
 const link=document.createElement('a');link.href=url;link.download=name;link.className='download';link.textContent=name+' を保存';row.append(heading,audio,link);$('outputs').append(row);}
$('media').onchange=update;$('consent').onchange=update;$('cancel').onclick=()=>stop('中止しました');
$('start').onclick=async()=>{
 if(busy||!$('consent').checked)return;
 const file=$('media').files[0];if(!file||file.size>MAX_BYTES){status('80 MiB以下の音源を指定してください',0);return;}
 busy=true;const id=++generation;clearOutputs();update();status('音源を読み込み中…',0);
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
    else if(data.type==='result'){output('ボーカル','vocals.mp3',data.vocals);output('伴奏','accompaniment.mp3',data.accompaniment);worker.terminate();worker=null;busy=false;status('分離完了',1);update();}
   };
   worker.onerror=()=>{if(id===generation)stop('AI処理を開始できません。ブラウザや通信環境を確認してください。');};
   worker.postMessage({left,right},[left.buffer,right.buffer]);
 }catch(e){if(id===generation)stop('読み込み失敗: '+e.message);}
};
window.addEventListener('pagehide',()=>{worker?.terminate();clearOutputs();});update();
