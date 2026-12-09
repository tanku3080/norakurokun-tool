import {transposeStereo,waveBlob} from './key-v7.mjs';
self.onmessage=async({data})=>{try{const {left,right}=await transposeStereo(data.left,data.right,data.key);self.postMessage({blob:waveBlob(left,right)});}catch(e){self.postMessage({error:e.message});}};
