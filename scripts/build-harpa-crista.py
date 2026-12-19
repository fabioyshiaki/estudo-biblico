#!/usr/bin/env python3
"""Gera o módulo HarpaCrista.ebapp a partir dos arquivos do Fabio.

Uso pessoal no aparelho dele: o conteúdo (letra e imagens da Harpa
Cristã) NÃO vai para o repositório público — este script é só o
gerador. Entradas (arquivos enviados pelo Fabio):
  --bok   HARPA_CRISTA_710.bok.mybible (SQLite MySword, tabela journal)
  --pdf   PDF escaneado com partituras (só imagem, sem texto)
  --mapa  JSON {hinos: {"1": {partes: [{pagina, y0, y1}]}}} com a
          página do PDF e a faixa vertical de cada hino (frações).
Saída: HarpaCrista.ebapp (Details + EbAppMeta + EbDados), com
manifesto (cobertura real), indice, busca, letra-NNN e
partitura-NNN (imagens JPEG em base64 dentro do JSON).
"""
import argparse
import base64
import html
import io
import json
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
import unicodedata

from PIL import Image, ImageOps


def fold(text):
    return ''.join(
        c for c in unicodedata.normalize('NFD', str(text or ''))
        if not unicodedata.combining(c)
    ).lower()


def title_case(title):
    small = {'de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'à', 'ao', 'em', 'no', 'na'}
    words = str(title or '').strip().split()
    out = []
    for i, w in enumerate(words):
        lw = w.lower()
        if i > 0 and lw in small:
            out.append(lw)
        elif w.isupper() or w.islower():
            out.append(w[:1].upper() + w[1:].lower())
        else:
            out.append(w)
    return ' '.join(out)


def bok_lines(content):
    """Linhas (vermelha, texto) dos <p> do journal MySword."""
    out = []
    for chunk in re.findall(r'<p[^>]*>(.*?)</p>', content or '', re.S | re.I):
        red = '_ff0000' in chunk
        text = re.sub(r'<[^>]+>', ' ', chunk)
        text = re.sub(r'\s+', ' ', html.unescape(text)).strip()
        if text:
            out.append((red, text))
    return out


def parse_hymn(numero, content):
    lines = bok_lines(content)
    # Remove cabeçalhos de índice e lixo curto antes do título.
    cleaned = []
    for red, text in lines:
        up = text.upper().strip(' -')
        if up == 'INDICE GERAL' or up == 'ÍNDICE GERAL':
            continue
        m = re.match(r'^(?:INDICE GERAL|ÍNDICE GERAL)\s*-?\s*(\d{1,3}\..*)$', text, re.I)
        if m:
            text = m.group(1)
        cleaned.append((red, text))
    if cleaned and cleaned[0][1] == 'V':
        cleaned = cleaned[1:]
    titulo = ''
    body = cleaned
    if cleaned:
        first = cleaned[0][1]
        m = re.match(rf'^{numero}\.?\s+(.+)$', first)
        if m:
            titulo = m.group(1).strip()
            body = cleaned[1:]
        elif len(first) <= 60 and not re.match(r'^\d+\s', first):
            titulo = first
            body = cleaned[1:]
    if not titulo:
        titulo = f'Hino {numero}'
    # Blocos: linha que começa com o próximo número de estrofe abre
    # estrofe; bloco sem número depois de estrofe é o coro.
    blocos = []
    current = None
    next_verse = 1
    for red, text in body:
        m = re.match(r'^(\d{1,2})[.\s]\s*(.*)$', text)
        is_verse_start = bool(m) and int(m.group(1)) == next_verse and len(m.group(2)) > 2
        if is_verse_start:
            next_verse += 1
            current = {'tipo': 'estrofe', 'linhas': [text]}
            blocos.append(current)
        elif current is None:
            current = {'tipo': 'estrofe', 'linhas': [text]}
            blocos.append(current)
        elif red and current['tipo'] == 'estrofe' and blocos and len(blocos) >= 1 \
                and any(b['tipo'] == 'estrofe' for b in blocos) \
                and not any(b['tipo'] == 'coro' for b in blocos):
            current = {'tipo': 'coro', 'linhas': [text]}
            blocos.append(current)
        elif current['tipo'] == 'coro' and not red and text[:1].islower():
            current['linhas'].append(text)
        else:
            # Linha sem número depois de estrofe completa: coro se ainda
            # não houve coro e a estrofe já tem 4+ linhas; senão continua.
            if current['tipo'] == 'estrofe' and len(current['linhas']) >= 4 \
                    and not any(b['tipo'] == 'coro' for b in blocos):
                current = {'tipo': 'coro', 'linhas': [text]}
                blocos.append(current)
            else:
                current['linhas'].append(text)
    primeira = ''
    for bloco in blocos:
        if bloco['linhas']:
            primeira = re.sub(r'^\d{1,2}[.\s]\s*', '', bloco['linhas'][0])
            break
    return title_case(titulo), blocos, primeira


def render_page(pdf, pagina, dpi, tmpdir):
    prefix = os.path.join(tmpdir, f'p{pagina:03d}')
    subprocess.run(
        ['pdftoppm', '-jpeg', '-jpegopt', 'quality=90', '-gray',
         '-r', str(dpi), '-f', str(pagina), '-l', str(pagina), pdf, prefix],
        check=True, capture_output=True)
    files = [f for f in os.listdir(tmpdir) if f.startswith(f'p{pagina:03d}')]
    if not files:
        raise RuntimeError(f'pdftoppm não gerou a página {pagina}')
    return Image.open(os.path.join(tmpdir, sorted(files)[0])).convert('L')


def crop_part(page_img, y0, y1):
    w, h = page_img.size
    top = max(0, int(h * y0))
    bottom = min(h, int(h * y1))
    crop = page_img.crop((0, top, w, bottom))
    # Contraste suave para a pauta ficar legível no tablet.
    crop = ImageOps.autocontrast(crop, cutoff=0.5)
    buf = io.BytesIO()
    crop.save(buf, 'JPEG', quality=72, optimize=True)
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()


def put_json(cur, chave, obj):
    text = json.dumps(obj, ensure_ascii=False)
    chunk = 400000
    parts = [text[i:i + chunk] for i in range(0, len(text), chunk)] or ['']
    for i, part in enumerate(parts):
        cur.execute('INSERT INTO EbDados (chave, parte, dados) VALUES (?, ?, ?)',
                    (chave, i, part))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--bok', required=True)
    ap.add_argument('--pdf', required=True)
    ap.add_argument('--mapa', required=True)
    ap.add_argument('--saida', required=True)
    ap.add_argument('--dpi', type=int, default=140)
    args = ap.parse_args()

    mapa = json.load(open(args.mapa, encoding='utf-8'))
    mapa_hinos = mapa.get('hinos', {})

    con = sqlite3.connect(f'file:{args.bok}?mode=ro', uri=True)
    rows = {int(i): c for i, c in con.execute(
        "SELECT id, content FROM journal WHERE id GLOB '[0-9][0-9][0-9]'")}
    con.close()

    if os.path.exists(args.saida):
        os.remove(args.saida)
    out = sqlite3.connect(args.saida)
    cur = out.cursor()
    cur.execute("""CREATE TABLE Details (title TEXT, description TEXT, abbreviation TEXT,
      information TEXT, version TEXT, publishDate TEXT, year TEXT,
      author TEXT, publisher TEXT, language TEXT, strongs INTEGER,
      rightToLeft INTEGER)""")
    cur.execute('CREATE TABLE EbAppMeta (chave TEXT, valor TEXT)')
    cur.execute('CREATE TABLE EbDados (chave TEXT, parte INTEGER, dados TEXT)')
    cur.execute('INSERT INTO Details VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                ('Harpa Cristã', 'Hinos 1–640 com letra e partitura, para uso pessoal no aparelho.',
                 'HarpaCrista', 'Módulo de Aplicações gerado dos arquivos enviados pelo Fabio.',
                 '1.0', '2026-12-19', '2026', 'Go Bible', 'Go Bible', 'pt', 0, 0))
    for chave, valor in [('tipo', 'aplicacao'), ('id', 'HarpaCrista'),
                         ('versao_esquema', '1'),
                         ('aplicacao_destino', 'Menu principal → Harpa Cristã')]:
        cur.execute('INSERT INTO EbAppMeta VALUES (?, ?)', (chave, valor))

    indice = []
    busca = {}
    sem_partitura = []
    com_partitura = []
    page_cache = {}
    with tempfile.TemporaryDirectory() as tmpdir:
        for numero in range(1, 641):
            if numero not in rows:
                raise SystemExit(f'Hino {numero} ausente no .bok')
            titulo, blocos, primeira = parse_hymn(numero, rows[numero])
            partes = (mapa_hinos.get(str(numero)) or {}).get('partes') or []
            imagens = []
            paginas = []
            for parte in partes:
                pagina = int(parte['pagina'])
                if pagina not in page_cache:
                    page_cache[pagina] = render_page(args.pdf, pagina, args.dpi, tmpdir)
                imagens.append({'dados': crop_part(page_cache[pagina],
                                                   float(parte['y0']), float(parte['y1']))})
                paginas.append(pagina)
            tem = bool(imagens)
            (com_partitura if tem else sem_partitura).append(numero)
            indice.append({'n': numero, 'titulo': titulo, 'primeiraLinha': primeira,
                           'temPartitura': tem})
            texto = ' '.join(l for b in blocos for l in b['linhas'])
            busca[str(numero)] = fold(f'{titulo} {texto}')
            put_json(cur, f'letra-{numero:03d}',
                     {'n': numero, 'titulo': titulo, 'blocos': blocos})
            if tem:
                put_json(cur, f'partitura-{numero:03d}',
                         {'n': numero, 'imagens': imagens,
                          'paginasPdf': ', '.join(str(p) for p in paginas)})
            if numero % 80 == 0:
                print(f'{numero}/640', flush=True)

    def resumo(nums):
        if not nums:
            return ''
        faixas = []
        start = prev = nums[0]
        for n in nums[1:]:
            if n == prev + 1:
                prev = n
            else:
                faixas.append((start, prev))
                start = prev = n
        faixas.append((start, prev))
        return ', '.join(f'{a}–{b}' if a != b else str(a) for a, b in faixas)

    cobertura = {
        'letras': '1–640',
        'partituraResumo': resumo(com_partitura),
        'semPartitura': sem_partitura,
        'hinosComPartitura': len(com_partitura),
        'hinosSemPartitura': len(sem_partitura)
    }
    put_json(cur, 'indice', {'hinos': indice, 'cobertura': cobertura})
    put_json(cur, 'busca', {'textos': busca})
    put_json(cur, 'manifesto', {
        'modulo': 'HarpaCrista',
        'conteudo': 'Letra dos hinos 1–640 e imagens de partitura separadas por hino.',
        'cobertura': cobertura,
        'origem': 'Arquivos enviados pelo Fabio para uso pessoal no aparelho dele.',
        'destino': 'Menu principal → Harpa Cristã (abas Letra, Cifras e Partitura).',
        'cifras': 'Lidas no tablet de HARPACRISTA-cifrada.bok.mybible (mysword/books), fora deste módulo.'
    })
    out.commit()
    out.close()
    print(json.dumps(cobertura, ensure_ascii=False))
    print('saida', args.saida, os.path.getsize(args.saida))


if __name__ == '__main__':
    main()
