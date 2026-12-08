import {validateChart} from './core.mjs';
export async function readKaraokeBundle(file) {
  if(!file||file.size<9||file.size>24*1024*1024)throw Error('カラオケパックの容量が不正です');
  const prefix=new DataView(await file.slice(0,8).arrayBuffer());
  if(prefix.getUint32(0)!==0x4e524b31)throw Error('カラオケパックの形式が不正です');
  const length=prefix.getUint32(4);
  if(length<2||length>4096||8+length>=file.size)throw Error('ヘッダーが不正です');
  const header=JSON.parse(await file.slice(8,8+length).text());
  if(!header||header.version!==1||typeof header.title!=='string'||header.title.length>100||
    typeof header.audioName!=='string'||!/^accompaniment\.(mp3|wav|ogg|m4a|flac|opus)$/u.test(header.audioName)||
    !Number.isSafeInteger(header.chartLength)||header.chartLength<=0||header.chartLength>2*1024*1024||
    !Number.isSafeInteger(header.audioLength)||header.audioLength<=0||header.audioLength>20*1024*1024||
    8+length+header.chartLength+header.audioLength!==file.size)throw Error('カラオケパックの内容が不正です');
  const start=8+length,end=start+header.chartLength;
  const chart=validateChart(JSON.parse(await file.slice(start,end).text()));
  if(!chart.notes.length)throw Error('音程データがありません');
  const mime={mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',m4a:'audio/mp4',flac:'audio/flac',opus:'audio/ogg'};
  return {title:header.title,chart,audio:file.slice(end,file.size,mime[header.audioName.split('.').pop()])};
}
