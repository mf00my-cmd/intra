import {test,expect} from '@playwright/test';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('извлечение порциями сохраняет структуру и доходит до страницы после прежнего предела',()=>{
  const directory=mkdtempSync(join(tmpdir(),'intra-document-'));
  const extract=(file:string,mime:string,index:number)=>{
    const result=spawnSync('python3',['scripts/vector-document.py',join(directory,file),mime,String(index)],{encoding:'utf8'});
    expect(result.status,result.stderr).toBe(0);
    return JSON.parse(result.stdout) as {text:string;locator:string;complete:boolean};
  };
  try {
    writeFileSync(join(directory,'notes.md'),'Ж'.repeat(2999)+'€'+'Проверка границы');
    expect(extract('notes.md','text/markdown',0).text.endsWith('€')).toBe(true);
    expect(extract('notes.md','text/markdown',1)).toMatchObject({text:'Проверка границы',complete:true});
    const generate=spawnSync('python3',['-c',String.raw`
import sys, zipfile
from pathlib import Path
directory=Path(sys.argv[1])
with zipfile.ZipFile(directory/'book.epub','w') as z:
 z.writestr('META-INF/container.xml','<container><rootfile full-path="OPS/book.opf"/></container>')
 z.writestr('OPS/book.opf','<package><manifest><item id="chapter" href="chapter.xhtml"/></manifest><spine><itemref idref="chapter"/></spine></package>')
 z.writestr('OPS/chapter.xhtml','<html><body><h1>Глава</h1><p>Основной текст.</p></body></html>')
with zipfile.ZipFile(directory/'document.docx','w') as z:
 z.writestr('word/document.xml','<document><p>Первый абзац</p><p>Второй абзац</p></document>')
pages=15
font=3+pages*2
objects=[b'<< /Type /Catalog /Pages 2 0 R >>',('<< /Type /Pages /Count %s /Kids [%s] >>' % (pages,' '.join('%s 0 R' % (3+i*2) for i in range(pages)))).encode()]
for i in range(pages):
 body=('BT /F1 18 Tf 40 700 Td (Fixture page %s) Tj ET' % (i+1)).encode()
 objects.append(('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 %s 0 R >> >> /Contents %s 0 R >>' % (font,4+i*2)).encode())
 objects.append(b'<< /Length '+str(len(body)).encode()+b' >>\nstream\n'+body+b'\nendstream')
objects.append(b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
out=bytearray(b'%PDF-1.4\n'); offsets=[]
for i,obj in enumerate(objects,1):
 offsets.append(len(out)); out+=str(i).encode()+b' 0 obj\n'+obj+b'\nendobj\n'
xref=len(out);out+=('xref\n0 %s\n0000000000 65535 f \n' % (len(objects)+1)).encode()
for offset in offsets: out+=('%010d 00000 n \n' % offset).encode()
out+=('trailer\n<< /Size %s /Root 1 0 R >>\nstartxref\n%s\n%%%%EOF\n' % (len(objects)+1,xref)).encode()
(directory/'pages.pdf').write_bytes(out)
`,directory],{encoding:'utf8'});
    expect(generate.status,generate.stderr).toBe(0);
    expect(extract('book.epub','application/epub+zip',1)).toMatchObject({text:'Основной текст.',locator:'OPS/chapter.xhtml · p 2'});
    expect(extract('document.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document',1).text).toBe('Второй абзац');
    expect(extract('pages.pdf','application/pdf',14)).toEqual({text:'Fixture page 15',locator:'Страница 15 из 15',complete:true});
  } finally {rmSync(directory,{force:true,recursive:true});}
});
