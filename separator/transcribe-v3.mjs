// Separate worker keeps the ASR model runtime independent of Demucs' ONNX runtime.
import {makeLyrics} from './metadata.mjs?v=20261208-3';
self.onmessage=async({data})=>{
  try{
    const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js');
    env.allowLocalModels=false;
    env.backends.onnx.wasm.numThreads=1;
    const transcriber=await pipeline('automatic-speech-recognition','Xenova/whisper-tiny',{
      device:'wasm',dtype:'q8',progress_callback:p=>{
        if(p.status==='progress')self.postMessage({type:'progress',text:'歌詞認識モデル取得中… '+Math.round(p.progress||0)+'%',progress:.78});
      }
    });
    self.postMessage({type:'progress',text:'歌詞と表示タイミングを抽出中…',progress:.86});
    const result=await transcriber(data.mono,{language:data.language,task:'transcribe',return_timestamps:true,chunk_length_s:30,stride_length_s:5});
    await transcriber.dispose();
    self.postMessage({type:'lyrics',lyrics:makeLyrics(result.chunks,data.duration)});
  }catch(e){self.postMessage({type:'error',message:e instanceof Error?e.message:String(e)});}
};
