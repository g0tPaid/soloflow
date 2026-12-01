import { NextResponse } from 'next/server';
import { loadKemLogo } from '@/lib/print-pdf/kem-logo';
export const runtime='nodejs';
export async function GET(){
  const src=await loadKemLogo();
  if(!src)return new NextResponse(null,{status:404,headers:{'Cache-Control':'no-store'}});
  return new NextResponse(new Uint8Array(Buffer.from(src.slice('data:image/png;base64,'.length),'base64')),{headers:{'Content-Type':'image/png','Cache-Control':'private, max-age=86400','X-Content-Type-Options':'nosniff'}});
}
