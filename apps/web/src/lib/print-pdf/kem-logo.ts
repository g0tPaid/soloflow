import 'server-only';
import sharp from 'sharp';

// Official white Kem wordmark from Kem's own public website. No invoice data
// is included in the request. Cache successes to avoid delaying later PDFs.
const LOGO='https://kemapp.io/_next/image?q=75&url=%2Flanding%2Fkem-logo-white.png&w=256';
let cached:string|undefined;
let inFlight:Promise<string>|undefined;
export async function loadKemLogo():Promise<string>{
  if(cached)return cached;
  if(inFlight)return inFlight;
  inFlight=(async()=>{
    try{
      const response=await fetch(LOGO,{redirect:'error',signal:AbortSignal.timeout(2500),cache:'force-cache',next:{revalidate:86400}});
      if(!response.ok||!/^image\//i.test(response.headers.get('content-type')??''))return '';
      const bytes=Buffer.from(await response.arrayBuffer());
      if(bytes.length>250000)return '';
      const png=await sharp(bytes,{limitInputPixels:1000000}).resize(256,80,{fit:'inside',withoutEnlargement:true}).png().toBuffer();
      cached='data:image/png;base64,'+png.toString('base64');
      return cached;
    }catch{return '';}
    finally{inFlight=undefined;}
  })();
  return inFlight;
}
