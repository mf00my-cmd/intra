import {json} from '@sveltejs/kit';
import {z} from 'zod';
import {LibraryError} from '../../../lib/server/library';
import {applyEntryProposal,proposeEntryEdit} from '../../../lib/server/vector/note-edit';
import {faultText,VectorFault} from '../../../lib/server/vector/provider';
import type {RequestHandler} from './$types';

const input=z.discriminatedUnion('action',[
  z.object({action:z.literal('preview'),entry:z.uuid(),revision:z.number().int().nonnegative()}),
  z.object({action:z.literal('apply'),entry:z.uuid(),revision:z.number().int().nonnegative(),proposal:z.uuid()})
]);
export const POST:RequestHandler=async ({request,url})=>{
  if(request.headers.get('origin')!==url.origin || request.headers.get('content-type')?.split(';')[0]!=='application/json')
    return json({message:'Запрос отклонён.'},{status:403});
  if(!Number.isFinite(Number(request.headers.get('content-length'))) || Number(request.headers.get('content-length'))>1024)
    return json({message:'Запрос слишком большой.'},{status:413});
  try {
    const reader=request.body?.getReader();
    if(!reader)return json({message:'Пустой запрос.'},{status:400});
    const bytes=new Uint8Array(1024);
    let offset=0;
    try {
      for(;;) {
        const part=await reader.read();
        if(part.done)break;
        if(offset+part.value.byteLength>bytes.length)return json({message:'Запрос слишком большой.'},{status:413});
        bytes.set(part.value,offset);
        offset+=part.value.byteLength;
      }
    } finally {await reader.cancel().catch(()=>undefined);}
    const parsed=input.safeParse(JSON.parse(new TextDecoder().decode(bytes.subarray(0,offset))));
    if(!parsed.success)return json({message:'Проверьте параметры записи.'},{status:422});
    const command=parsed.data;
    return json(command.action==='preview' ? await proposeEntryEdit(command.entry,command.revision) :
      applyEntryProposal(command.entry,command.revision,command.proposal));
  } catch(reason) {
    if(reason instanceof LibraryError)return json({message:reason.message},{status:reason.status});
    if(reason instanceof VectorFault)return json({message:reason.code==='meaning'?'Правка может изменить смысл. Исходный текст сохранён.':faultText[reason.code]??faultText.provider},{status:409});
    return json({message:'Правка не выполнена. Исходный текст сохранён.'},{status:422});
  }
};
