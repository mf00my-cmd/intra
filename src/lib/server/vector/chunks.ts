export type TextWindow={start:number;end:number};
const safeBoundary=(text:string,n:number)=>n>0 && n<text.length && /[\uD800-\uDBFF]/.test(text[n-1]) && /[\uDC00-\uDFFF]/.test(text[n]) ? n-1:n;
export function textWindows(text:string,max=1600,overlap=160):TextWindow[] {
  if(!Number.isInteger(max)||max<32||overlap<0||overlap>=max/2)throw Error('Invalid window bounds');
  const windows:TextWindow[]=[];
  for(let start=0;start<text.length;){
    const limit=safeBoundary(text,Math.min(start+max,text.length));
    let end=limit;
    if(limit<text.length){
      const tail=text.slice(start+Math.floor(max*0.6),limit);
      const base=start+Math.floor(max*0.6);
      for(const rule of [/\n\s*\n/g,/[.!?…][ \t\n]+/g,/\s+/g]){
        const matches=[...tail.matchAll(rule)];
        const last=matches.at(-1);
        if(last){end=safeBoundary(text,base+last.index!+last[0].length);break;}
      }
    }
    windows.push({start,end});
    if(end===text.length)break;
    start=safeBoundary(text,Math.max(start+1,end-overlap));
  }
  return windows;
}
export function coveredLength(windows:readonly TextWindow[]):number {
  let total=0,end=0;
  for(const w of [...windows].sort((a,b)=>a.start-b.start||a.end-b.end)){
    total+=Math.max(0,w.end-Math.max(w.start,end));
    end=Math.max(end,w.end);
  }
  return total;
}
