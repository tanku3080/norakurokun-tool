import {sumAccompaniment,encodeMp3} from './core.mjs?v=20261208-4';
import {monoResample} from './metadata.mjs?v=20261208-4';
import {estimateMelody} from './analysis-v4.mjs';
import {extractReference,displayNotes} from '../karaoke/frames-v6.mjs?v=20261209-61';
const BASE='https://cdn.jsdelivr.net/npm/';
const MODEL='https://huggingface.co/timcsy/demucs-web-onnx/resolve/main/htdemucs_embedded.onnx';
const report=(text,progress)=>self.postMessage({type:'progress',text,progress});
self.onmessage=async({data})=>{
 try{
  report('AIライブラリを読み込み中…',.01);
  const [ort,demucs,lame]=await Promise.all([
    import(BASE+'onnxruntime-web@1.22.0/dist/ort.webgpu.min.mjs'),
    import(BASE+'demucs-web@1.0.2/src/index.js'),
    import(BASE+'@breezystack/lamejs@1.2.7/dist/lamejs.js')
  ]);
  ort.env.wasm.numThreads=1;
  ort.env.wasm.wasmPaths=BASE+'onnxruntime-web@1.22.0/dist/';
  let gpu=false;try{gpu=Boolean(await self.navigator.gpu?.requestAdapter());}catch{}
  const processor=new demucs.DemucsProcessor({
    ort,sessionOptions:{executionProviders:gpu?['webgpu','wasm']:['wasm'],enableCpuMemArena:false,enableMemPattern:false},
    onDownloadProgress:(loaded,total)=>report('AIモデル取得中 '+Math.round(loaded/1024/1024)+' MiB',.02+.28*(total?Math.min(1,loaded/total):0)),
    onProgress:({progress,currentSegment,totalSegments})=>report('音源を分離中 '+currentSegment+'/'+totalSegments,.35+.30*Math.min(1,Math.max(0,progress))),
    onLog:()=>{}
  });
  report('AIモデルを読み込み中…',.02);
  await processor.loadModel(MODEL);
  report('音源を分離中…',.35);
  const result=await processor.separate(data.left,data.right);
  report('伴奏MP3を生成中…',.67);
  const mono=monoResample(result.vocals);
  const accompaniment=encodeMp3(sumAccompaniment(result),lame.Mp3Encoder);
  await processor.session?.release?.();
  report('歌唱メロディーを抽出中…',.70);
  const analysis=estimateMelody(mono,16000,p=>report('歌唱メロディーを抽出中…',.70+.07*p));
  const duration=data.left.length/44100;
  const reference=extractReference(mono,p=>report('採点用フレーム抽出中…',.76+.015*p));
  const notes=displayNotes(reference,duration);
  self.postMessage({type:'separated',mono,...analysis,notes,reference,accompaniment,duration},[mono.buffer]);
 }catch(error){self.postMessage({type:'error',message:error instanceof Error?error.message:String(error)});}
};
