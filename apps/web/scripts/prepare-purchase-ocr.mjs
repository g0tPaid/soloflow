// Build-time, version-pinned browser assets. Invoices never leave the browser.
import { mkdtempSync, mkdirSync, cpSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public/purchase-ocr/', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'soloflow-ocr-'));
try {
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install','--prefix',tmp,'--no-audit','--no-fund','--ignore-scripts','--omit=optional','--no-package-lock','--save-exact',
    'tesseract.js@6.0.1','tesseract.js-core@6.0.0','@tesseract.js-data/eng@1.0.0','@tesseract.js-data/ara@1.0.0','pdfjs-dist@4.10.38'], { stdio: 'inherit', shell: process.platform === 'win32' });
  const modules = join(tmp,'node_modules');
  mkdirSync(root,{recursive:true});
  const copy=(src,dst)=>cpSync(join(modules,src),join(root,dst),{recursive:true});
  copy('tesseract.js/dist/tesseract.min.js','tesseract.min.js');
  copy('tesseract.js/dist/worker.min.js','worker.min.js');
  mkdirSync(join(root,'core'),{recursive:true});
  for(const file of ['tesseract-core.wasm.js','tesseract-core.wasm','tesseract-core-simd.wasm.js','tesseract-core-simd.wasm','tesseract-core-lstm.wasm.js','tesseract-core-lstm.wasm','tesseract-core-simd-lstm.wasm.js','tesseract-core-simd-lstm.wasm']) {
    if(existsSync(join(modules,'tesseract.js-core',file))) copy('tesseract.js-core/'+file,'core/'+file);
  }
  for(const lang of ['eng','ara']) copy('@tesseract.js-data/'+lang+'/4.0.0_best_int/'+lang+'.traineddata.gz',lang+'.traineddata.gz');
  copy('pdfjs-dist/build/pdf.mjs','pdf.mjs');
  copy('pdfjs-dist/build/pdf.worker.mjs','pdf.worker.mjs');
  for (const folder of ['cmaps','standard_fonts']) copy('pdfjs-dist/'+folder,folder);
  for (const pkg of ['tesseract.js','tesseract.js-core','pdfjs-dist']) {
    const path=join(modules,pkg,'LICENSE');
    if(existsSync(path)) copy(pkg+'/LICENSE',pkg+'-LICENSE.txt');
  }
} finally { rmSync(tmp,{recursive:true,force:true}); }
