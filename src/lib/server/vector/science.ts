import { hash } from './context';

export type ScienceSource = {id:string;title:string;authors:string;year:number|null;venue:string;kind:string;doi:string|null;
  isbn:string|null;url:string;registry:string;access:'metadata'|'abstract';excerpt:string;openTextId?:string;fullTextExcerpt?:string};
type Row = Record<string,unknown>;
const row = (value:unknown):Row => value && typeof value==='object' ? value as Row : {};
const list = (value:unknown) => Array.isArray(value) ? value : [];
const clean = (value:unknown,max=300) => typeof value==='string' ? value.replace(/<[^>]{0,400}>/g,' ').replace(/\s+/g,' ').trim().slice(0,max) : '';
const doiPattern = /^10\.\d{4,9}\/[a-z0-9][a-z0-9./():;_+%\-]{0,240}$/i;
const isbnPattern = /^(?:\d{9}[0-9X]|97[89]\d{10})$/;
function validIsbn(value:string) {
  if (!isbnPattern.test(value)) return false;
  const sum=[...value].reduce((total,character,i)=>total+(character==='X'?10:Number(character))*
    (value.length===10?10-i:i%2===0?1:3),0);
  return sum%(value.length===10?11:10)===0;
}
const yearOf = (value:unknown) => Number.isInteger(value) && Number(value)>=1400 && Number(value)<=new Date().getUTCFullYear()+2 ? Number(value) : null;
const doiUrl = (doi:string) => 'https://doi.org/'+doi.split('/').map(encodeURIComponent).join('/');
const fetchLimit = 1024*1024;

async function registryText(url:URL,request:typeof fetch,accept='application/json') {
  const result = await request(url,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{accept}});
  if (!result.ok || !result.body) throw new Error('registry-unavailable');
  const reader = result.body.getReader();
  const decode = new TextDecoder();
  let bytes=0, text='';
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes>fetchLimit) throw new Error('registry-size');
      text += decode.decode(part.value,{stream:true});
    }
    return text+decode.decode();
  } finally { await reader.cancel().catch(()=>undefined); }
}

async function registryJson(url:URL,request:typeof fetch) {
  return row(JSON.parse(await registryText(url,request)));
}

async function openText(id:string,request:typeof fetch) {
  const url = new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/'+id+'/fullTextXML');
  const xml = await registryText(url,request,'application/xml');
  const body = /<body(?:\s[^>]*)?>([\s\S]*?)<\/body>/i.exec(xml)?.[1];
  if (!body) return '';
  const sections = [...body.matchAll(/<title(?:\s[^>]*)?>([^<]{2,100})<\/title>([\s\S]*?)(?=<title|$)/gi)];
  return sections.filter(([,title])=>/method|result|discuss|limit/i.test(title)).slice(0,4)
    .map(([,title,text])=>clean(title,100)+': '+clean(text,580)).join('\n').slice(0,2600);
}

function crossref(data:Row):ScienceSource[] {
  return list(row(data.message).items).flatMap((item)=>{
    const record=row(item), doi=clean(record.DOI).toLowerCase(), title=clean(list(record.title)[0]);
    if (!doiPattern.test(doi) || !title || record.type==='peer-review') return [];
    const authors=list(record.author).slice(0,20).map((author)=>[row(author).given,row(author).family].map((part)=>clean(part,70)).filter(Boolean).join(' ')).filter(Boolean).join(', ');
    const excerpt=clean(record.abstract,700);
    const date=list(row(record.published ?? record.issued)['date-parts']);
    const isbn=list(record.ISBN).map((value)=>clean(value).replaceAll('-','')).find(validIsbn) ?? null;
    return [{id:hash('doi:'+doi),title,authors,year:yearOf(list(date[0])[0]),venue:clean(list(record['container-title'])[0] ?? record.publisher),
      kind:clean(record.type,60),doi,isbn,url:doiUrl(doi),registry:'Crossref',access:excerpt?'abstract':'metadata',excerpt}];
  });
}
function europePmc(data:Row):ScienceSource[] {
  return list(row(data.resultList).result).flatMap((item)=>{
    const record=row(item), doi=clean(record.doi).toLowerCase(), title=clean(record.title);
    const pmid=clean(record.pmid), pmcid=clean(record.pmcid);
    const useDoi=doiPattern.test(doi);
    const key=/^PMC\d+$/.test(pmcid) ? pmcid : /^\d+$/.test(pmid) ? pmid : '';
    if (!title || (!key && !useDoi)) return [];
    const publicationType = list(row(record.pubTypeList).pubType).map((value)=>clean(value,80)).join(' · ');
    const registryNotes=list(row(record.commentCorrectionList).commentCorrection).map((item)=>clean(row(item).type,65))
      .filter((value)=>/retract|errat|correct|concern/i.test(value)).join(' · ');
    const excerpt=clean(record.abstractText,700);
    return [{id:hash(useDoi?'doi:'+doi:'europepmc:'+key),title,authors:clean(record.authorString,600),
      year:yearOf(Number(record.pubYear)),venue:clean(row(row(record.journalInfo).journal).title),
      kind:[publicationType || 'article',registryNotes].filter(Boolean).join(' · '),doi:useDoi?doi:null,isbn:null,
      url:useDoi?doiUrl(doi):'https://europepmc.org/article/'+(key.startsWith('PMC')?'PMC':'MED')+'/'+key,
      registry:'Europe PMC',access:excerpt?'abstract':'metadata',excerpt,
      openTextId:record.isOpenAccess==='Y' && /^PMC\d+$/.test(pmcid) ? pmcid : undefined}];
  });
}
function openLibrary(data:Row):ScienceSource[] {
  return list(data.docs).flatMap((item)=>{
    const record=row(item), key=clean(record.key), title=clean(record.title);
    if (!/^\/works\/OL\d+W$/.test(key) || !title) return [];
    const isbn=list(record.isbn).map((value)=>clean(value).replaceAll('-','')).find(validIsbn) ?? null;
    return [{id:hash('openlibrary:'+key),title,authors:list(record.author_name).slice(0,20).map((value)=>clean(value,90)).join(', '),
      year:yearOf(record.first_publish_year),venue:clean(list(record.publisher)[0]),kind:'book',doi:null,isbn,
      url:'https://openlibrary.org'+key,registry:'Open Library',access:'metadata',excerpt:''}];
  });
}

export async function searchScience(query:string,request:typeof fetch=fetch) {
  // Providers are fixed. Redirects and arbitrary model-supplied URLs are forbidden.
  const cross=new URL('https://api.crossref.org/works');
  cross.search=new URLSearchParams({query,rows:'12',select:'DOI,title,author,type,abstract,issued,publisher,container-title,ISBN'}).toString();
  const pmc=new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
  pmc.search=new URLSearchParams({query,format:'json',resultType:'core',pageSize:'9'}).toString();
  const books=new URL('https://openlibrary.org/search.json');
  books.search=new URLSearchParams({q:query,limit:'8',fields:'key,title,author_name,first_publish_year,publisher,isbn'}).toString();
  const results=await Promise.allSettled([[cross,crossref],[pmc,europePmc],[books,openLibrary]].map(async ([url,parse]) =>
    (parse as (data:Row)=>ScienceSource[])(await registryJson(url as URL,request))));
  const unique=new Map<string,ScienceSource>();
  for (const result of results) if (result.status==='fulfilled') for (const source of result.value) {
    const prior=unique.get(source.id) ?? [...unique.values()].find((item)=>source.isbn && source.isbn===item.isbn);
    if (!prior || (!prior.excerpt && source.excerpt) || /retract|errat|correct|concern/i.test(source.kind)) {
      unique.set(prior?.id ?? source.id,{...source,id:prior?.id ?? source.id,openTextId:source.openTextId ?? prior?.openTextId});
    } else if (source.openTextId) {
      prior.openTextId=source.openTextId;
    }
  }
  const sources=[...unique.values()].slice(0,20);
  const articles=sources.filter((source)=>source.openTextId).slice(0,2);
  const readings=await Promise.allSettled(articles.map(async (source)=>{
    source.fullTextExcerpt=await openText(source.openTextId!,request);
  }));
  sources.sort((left,right)=>Number(Boolean(right.fullTextExcerpt))-Number(Boolean(left.fullTextExcerpt)));
  return {sources,incomplete:results.some((result)=>result.status==='rejected') || readings.some((result)=>result.status==='rejected'),
    unavailable:results.every((result)=>result.status==='rejected')};
}
