import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { assetId,assetPath } from '../attachments';
import { getMaterial } from '../materials';
import { readVectorSource } from './context';

const convert=promisify(execFile);
export function pdfSource(id:string) {
  const material=getMaterial(id);
  return material?.state==='active' && material.mime==='application/pdf' && material.asset_id &&
    assetId.test(material.asset_id) && Number(material.size)<=35*1024*1024 &&
    readVectorSource({kind:'material',id},true)?.mode==='full' ? material : undefined;
}
export async function readStudyPdf(id:string,requested=2500) {
  const material=pdfSource(id);
  if (!material?.asset_id) return;
  const {stdout}=await convert('pdftotext',['-f','1','-l','12','-enc','UTF-8',assetPath(material.asset_id),'-'],
    {timeout:10000,maxBuffer:128*1024,killSignal:'SIGKILL'});
  const text=stdout.trim();
  return text ? {mode:'Фрагмент загруженного PDF, первые 12 страниц, без OCR',text:text.slice(0,requested)} : undefined;
}
