import {wordsToLyrics,tidyLyrics} from './analysis-v4.mjs';
self.onmessage=async({data})=>{
 let transcriber;
 try{
   if(!data.windows.length){self.postMessage({type:'lyrics',lyrics:[],warning:'歌唱区間を検出できませんでした'});return;}
   const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js');
   env.allowLocalModels=false;env.backends.onnx.wasm.numThreads=1;
   const model=data.model==='base'?'Xenova/whisper-base':'Xenova/whisper-small';
   transcriber=await pipeline('automatic-speech-recognition',model,{device:'wasm',dtype:'q8',progress_callback:p=>{
     if(p.status==='progress')self.postMessage({type:'progress',text:'歌詞認識モデル取得中… '+Math.round(p.progress||0)+'%',progress:.78});
   }});
   const lyrics=[];
   for(let i=0;i<data.windows.length;i++){
     const w=data.windows[i];
     self.postMessage({type:'progress',text:'歌詞と表示時刻を抽出中 '+(i+1)+'/'+data.windows.length,progress:.80+.18*i/data.windows.length});
     const audio=data.mono.slice(Math.round(w.start*16000),Math.round(w.end*16000));
     const opts={task:'transcribe',return_timestamps:'word',max_new_tokens:128,num_beams:3,no_repeat_ngram_size:4};
     if(data.language!=='auto')opts.language=data.language;
     const result=await transcriber(audio,opts);
     lyrics.push(...wordsToLyrics(result.chunks,w,data.duration));
   }
   self.postMessage({type:'lyrics',lyrics:tidyLyrics(lyrics)});
 }catch(e){self.postMessage({type:'error',message:e instanceof Error?e.message:String(e)});}
 finally{await transcriber?.dispose();}
};
