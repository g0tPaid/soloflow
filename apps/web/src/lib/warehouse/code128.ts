// Code 128 bar widths, by symbol value.
const WIDTHS=(
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 ' +
  '112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 ' +
  '311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 ' +
  '112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 ' +
  '313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 ' +
  '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 ' +
  '122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 ' +
  '124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 ' +
  '114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112'
).split(' ');
const START_B=104,START_C=105,TO_C=99,TO_B=100,STOP=106;

/** One boolean per module (true = black), or null if the text can't be a Code 128 barcode. */
export function code128(text:string):boolean[]|null{
  if(!/^[\x20-\x7e]+$/.test(text))return null;
  // Set C packs two digits into one symbol, which keeps long numbers short.
  const values:number[]=[];
  let inC=false;
  for(let i=0;i<text.length;){
    const digits:number=/^\d*/.exec(text.slice(i))![0].length;
    const wantC:boolean=inC?digits>=2:digits>=4&&(digits%2===0)||(digits>=2&&digits%2===0&&digits===text.length);
    if(!values.length)values.push(wantC?START_C:START_B);
    else if(wantC!==inC)values.push(wantC?TO_C:TO_B);
    inC=wantC;
    if(inC){values.push(Number(text.slice(i,i+2)));i+=2;}
    else{values.push(text.charCodeAt(i)-32);i+=1;}
  }
  values.push(values.reduce((sum,v,i)=>sum+v*Math.max(1,i),0)%103,STOP);
  return values.flatMap(v=>Array.from(WIDTHS[v]).flatMap((n,i)=>Array<boolean>(Number(n)).fill(i%2===0)));
}
