"""Bounded, offline extraction for one document unit."""
import json
import resource
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as xml
import zipfile

path, mime, position = sys.argv[1], sys.argv[2], int(sys.argv[3])
size = 6000
max_expanded = 48 * 1024 * 1024
resource.setrlimit(resource.RLIMIT_AS, (384 * 1024 * 1024, 384 * 1024 * 1024))
resource.setrlimit(resource.RLIMIT_FSIZE, (48 * 1024 * 1024, 48 * 1024 * 1024))

def process(args, seconds, output=None):
    if output is None:
        return subprocess.check_output(args, timeout=seconds, stderr=subprocess.DEVNULL).decode('utf-8', 'replace')
    subprocess.run(args, stdout=output, stderr=subprocess.DEVNULL, timeout=seconds, check=True)

def blocks(archive, names, tags, target):
    index = 0
    for name in names:
        with archive.open(name) as stream:
            parser = xml.XMLPullParser(events=('end',))
            while True:
                chunk = stream.read(8192)
                if not chunk:
                    parser.close()
                    break
                parser.feed(chunk)
                for _, element in parser.read_events():
                    tag = element.tag.rsplit('}', 1)[-1].lower()
                    if tag not in tags:
                        continue
                    text = ' '.join(''.join(element.itertext()).split())
                    element.clear()
                    if not text:
                        continue
                    if index == target:
                        return text, name + ' · ' + tag + ' ' + str(index + 1), False
                    index += 1
    return '', 'Конец документа', True

if mime == 'application/pdf':
    page = position + 1
    match = re.search(r'^Pages:\s+(\d+)', process(['pdfinfo', path], 8), re.M)
    if not match:
        raise ValueError('invalid-pdf')
    total = int(match[1])
    locator = 'Страница ' + str(page) + ' из ' + str(total)
    if page > total:
        text, complete = '', True
    else:
        with tempfile.TemporaryDirectory(prefix='intra-page-') as folder:
            with tempfile.TemporaryFile(dir=folder) as output:
                process(['pdftotext','-f',str(page),'-l',str(page),'-enc','UTF-8',path,'-'], 10, output)
                output.seek(0)
                text = output.read(1024 * 1024 + 1).decode('utf-8', 'replace').strip()
            if not text:
                try:
                    image = folder + '/page'
                    process(['pdftoppm','-f',str(page),'-l',str(page),'-scale-to','1600','-singlefile','-png',path,image], 10)
                    text = process(['tesseract',image + '.png','stdout','-l','rus+eng'], 15).strip()
                    locator += ' · OCR'
                except (OSError, subprocess.SubprocessError):
                    text = ''
                    locator += ' · OCR недоступен'
            complete = page >= total
elif mime in ('text/plain', 'text/markdown'):
    with open(path, 'rb') as stream:
        stream.seek(position * size)
        data = stream.read(size + 4)
    start = 0
    while start < min(4, len(data)) and data[start] & 0xC0 == 0x80:
        start += 1
    end = min(len(data), size)
    while end < len(data) and data[end] & 0xC0 == 0x80:
        end += 1
    text = data[start:end].decode('utf-8','strict')
    locator = 'Текстовый блок ' + str(position + 1)
    complete = end >= len(data)
else:
    with zipfile.ZipFile(path) as archive:
        entries = archive.infolist()
        if len(entries) > 4000 or sum(item.file_size for item in entries) > max_expanded:
            raise ValueError('expanded-size')
        if mime == 'application/epub+zip':
            names = []
            root = xml.fromstring(archive.read('META-INF/container.xml'))
            rootfile = next(node.attrib['full-path'] for node in root.iter() if 'full-path' in node.attrib)
            package = xml.fromstring(archive.read(rootfile))
            from posixpath import dirname, join, normpath
            from urllib.parse import unquote
            manifest = {node.get('id'):node.get('href') for node in package.iter() if node.tag.rsplit('}',1)[-1]=='item'}
            for node in package.iter():
                if node.tag.rsplit('}',1)[-1] == 'itemref':
                    relative = unquote(manifest.get(node.get('idref')) or '')
                    target = normpath(join(dirname(rootfile),relative))
                    if target in archive.namelist():
                        names.append(target)
            text, locator, complete = blocks(archive,names,{'p','li','h1','h2','h3','blockquote'},position)
        else:
            text, locator, complete = blocks(archive,['word/document.xml'],{'p'},position)
if len(text) > 512000:
    raise ValueError('segment-size')
print(json.dumps({'text':text,'locator':locator[:200],'complete':complete},ensure_ascii=False))
