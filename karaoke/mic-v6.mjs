import {createDetector,WINDOW,HOP,RATE} from './frames-v6.mjs?v=20261209-61';
class PitchCapture extends AudioWorkletProcessor{
 constructor(){super();this.ring=new Float32Array(WINDOW);this.frame=new Float32Array(WINDOW);this.pos=0;this.count=0;this.detect=createDetector();}
 process(inputs){
  const channel=inputs[0]?.[0];if(!channel)return true;
  if(sampleRate!==RATE)return false;
  for(let i=0;i<channel.length;i++){
   this.ring[this.pos]=channel[i];this.pos=(this.pos+1)%WINDOW;this.count++;
   if(this.count>=WINDOW&&(this.count-WINDOW)%HOP===0){
    this.frame.set(this.ring.subarray(this.pos));this.frame.set(this.ring.subarray(0,this.pos),WINDOW-this.pos);
    const v=this.detect(this.frame);
    this.port.postMessage({...v,time:(currentFrame+i+1-WINDOW/2)/sampleRate});
   }
  }return true;
 }
}
registerProcessor('norakuro-pitch-v6',PitchCapture);
