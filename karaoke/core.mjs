export const STEP = .05;
export const TOLERANCE = .5; // semitones
export const COLORS = { match:'#f6d94e', miss:'#e96a60', future:'#657588' };
const finite = Number.isFinite;
export function hzToMidi(hz) { return 69 + 12 * Math.log2(hz / 440); }
export function midiName(midi) {
  if (!finite(midi)) return '--';
  const n = Math.round(midi);
  return ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][((n%12)+12)%12] + (Math.floor(n/12)-1);
}
export function validateChart(c) {
  if (!c || c.version !== 1 || c.timeUnit !== 'seconds' || !finite(c.duration) ||
      c.duration <= 0 || c.duration > 600.1 || !Array.isArray(c.notes) ||
      c.notes.length > 20000 || !Array.isArray(c.lyrics) || c.lyrics.length > 10000) throw Error('音程データの形式が不正です。');
  const validTime = n => n && finite(n.start) && finite(n.end) && n.start >= 0 &&
    n.end > n.start && n.end <= c.duration + .002;
  let prev = 0;
  for (const n of c.notes) {
    if (!validTime(n) || !Number.isInteger(n.midi) || n.midi < 0 || n.midi > 127 || n.start < prev - .0001)
      throw Error('音符データが不正です。');
    prev = n.end;
  }
  for (const l of c.lyrics) {
    if (!validTime(l) || typeof l.text !== 'string' || l.text.length > 1000 || !Array.isArray(l.words) ||
        l.words.length > 500 || l.words.some(w => !validTime(w) || typeof w.text !== 'string' ||
          w.text.length > 1000 || w.start < l.start - .002 || w.end > l.end + .002))
      throw Error('歌詞データが不正です。');
  }
  return { ...c, lyrics:[...c.lyrics].sort((a,b)=>a.start-b.start) };
}
export function targetAt(notes, time) {
  let lo=0, hi=notes.length;
  while(lo<hi) { const mid=(lo+hi)>>>1; if(notes[mid].start<=time) lo=mid+1; else hi=mid; }
  const note=notes[lo-1];
  return note && time<note.end ? note : null;
}
export function scorePitch(target, midi) {
  if (!target) return null;
  return finite(midi) && Math.abs(target.midi-midi)<=TOLERANCE ? 'match':'miss';
}
// YIN difference function on a reduced sample rate; 60–1000 Hz. No audio is retained.
export function detectPitch(input, sampleRate) {
  let sum=0;
  for (const x of input) sum+=x*x;
  const rms=Math.sqrt(sum/input.length);
  if (rms<.008) return {hz:null,rms};
  const decimation=Math.max(1,Math.round(sampleRate/12000));
  const rate=sampleRate/decimation, n=Math.floor(input.length/decimation);
  const a=new Float32Array(n);
  for(let i=0;i<n;i++){let v=0;for(let j=0;j<decimation;j++)v+=input[i*decimation+j];a[i]=v/decimation;}
  const min=Math.max(2,Math.floor(rate/1000)), max=Math.min(Math.floor(rate/60),Math.floor(n/2)-1);
  if(max<=min) return {hz:null,rms};
  const d=new Float64Array(max+2);
  let total=0;
  for(let lag=1;lag<=max+1;lag++){
    let s=0;for(let j=0;j<n-max-1;j++){const v=a[j]-a[j+lag];s+=v*v;}
    total+=s;d[lag]=total>0?s*lag/total:1;
  }
  let lag=min;
  while(lag<=max){if(d[lag]<.15){while(lag<max&&d[lag+1]<d[lag])lag++;break;}lag++;}
  if(lag>max)return {hz:null,rms};
  const left=d[lag-1], center=d[lag], right=d[lag+1], denom=2*(2*center-left-right);
  const correction=denom===0?0:Math.max(-.5,Math.min(.5,(right-left)/denom));
  return {hz:rate/(lag+correction),rms};
}
export function sectionAt(duration,time) {
  const count=Math.max(1,Math.min(8,Math.ceil(duration/15)));
  return {count,index:Math.max(0,Math.min(count-1,Math.floor(time/duration*count)))};
}
export function timeLabel(t) {
  t=Math.max(0,Math.floor(t||0));return String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');
}
