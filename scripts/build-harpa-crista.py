#!/usr/bin/env python3
"""Gera o módulo HarpaCrista.ebapp a partir do arquivo do Fabio.

Uso pessoal no aparelho dele: o conteúdo (letra da Harpa Cristã)
NÃO vai para o repositório público — este script é só o gerador.
Entrada: --bok HARPA_CRISTA_710.bok.mybible (SQLite MySword,
tabela journal). Saída: HarpaCrista.ebapp (Details + EbAppMeta +
EbDados) com manifesto, indice, busca e letra-NNN.

Só Letra e Cifras: as partituras foram removidas por ordem do
Fabio em 19/12/2026 ("remover as partituras dessa aplicação,
deixar letras e cifras, e limpar rastros") — este gerador não
lê PDF nem gera partitura-NNN. As cifras ficam no arquivo
HARPACRISTA-cifrada.bok.mybible do tablet, fora do módulo.

Coros (relatos do Fabio em 19/12/2026, hinos 333/345/338 e
335): no original o coro vem marcado — linha vermelha, corrida
em CAIXA ALTA ou marcador "Coro"/"Coro N" — depois da estrofe,
e a assinatura do autor são iniciais no fim (P.L.M., L.F, K.,
J.Car, ***...), solta ou colada na última linha cantada. A
geração antiga assumiu "estrofe = 4 linhas, resto = coro", o
que inventou coro da segunda metade da estrofe, transformou
assinatura em coro e fez o coro engolir estrofes numeradas.
O analisador abaixo reparte só onde o original marca; cauda
sem marcação só vira coro se passar 2+ linhas do tamanho
típico das estrofes seguintes do mesmo hino.
"""
import argparse
import html
import json
import os
import re
import sqlite3
import statistics
import unicodedata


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



# Assinatura do autor no fim: iniciais com ou sem ponto final
# (P.L.M. / P.L.M / L.F / F.V / K. / J.Car / Ja.S. / E.K. e E.C. /
#  B.G./G.F.K./A.L. / l.A.F. / ***)
_SIG_CORE = r'(?:[A-ZÀ-Úl][a-zà-ú]{0,2}\.\s*){0,3}[A-ZÀ-Ú][a-zà-ú]{0,2}\.?'
ASSINATURA_RE = re.compile(
    r'^(?:\*{3}|···|' + _SIG_CORE + r'(?:\s*(?:e|/)\s*' + _SIG_CORE + r')*)[.,]?\s*\.?$')
# sufixo de assinatura colado na última linha cantada
ASSINATURA_SUFIXO_RE = re.compile(
    r'^(.+?)\s+(\*{3}|···|(?:[A-ZÀ-Ú][a-zà-ú]?\.\s*){1,3}[A-ZÀ-Ú][a-zà-ú]{0,2}\.?'
    r'(?:\s*(?:e|/)\s*(?:[A-ZÀ-Ú][a-zà-ú]?\.\s*){1,3}[A-ZÀ-Ú][a-zà-ú]{0,2}\.?)*)$')

def is_assinatura(text):
    t = (text or '').strip()
    if not t or len(t) > 20:
        return False
    if t in ('***', '···'):
        return True
    # precisa ter ponto de inicial e ser quase só maiúsculas/pontos
    if '.' not in t:
        return False
    return bool(ASSINATURA_RE.match(t))

def split_assinatura_sufixo(text):
    m = ASSINATURA_SUFIXO_RE.match((text or '').strip())
    if not m:
        return None
    lyric, sig = m.group(1).strip(), m.group(2).strip()
    # assinatura tem de ser curta e a parte cantada, frase de verdade
    if len(sig) > 16 or len(lyric) < 8:
        return None
    if sig not in ('***', '···') and not is_assinatura(sig):
        return None
    return lyric, sig

def linha_caixa_alta(text):
    letras = re.sub(r'[^A-Za-zÀ-Úà-ú]', '', text or '')
    if len(letras) < 4 or is_assinatura(text):
        return False
    return sum(c.isupper() for c in letras) / len(letras) > 0.85

CORO_MARCADOR_RE = re.compile(r'^coro\s*\d*\s*[:.-]?$', re.I)

def stanza_number(text, expected):
    """Número da estrofe se a linha abre estrofe, senão None.
    Variantes do original: '2. ...', '2 ...', '2Por...', '2A ...',
    'l. ...' (=1), número sozinho, '20 que...' (= '2 O que...')."""
    t = (text or '').strip()
    if re.fullmatch(r'\d{1,2}', t):
        n = int(t)
        return n if 1 <= n <= 12 else None
    if expected == 2 and re.match(r'^20\s+[a-zà-ú]', t):
        return 2
    m = re.match(r'^(\d{1,2})\s*[.)]\s*\S', t)
    if m:
        n = int(m.group(1))
        return n if 1 <= n <= 12 else None
    m = re.match(r'^(\d)\s+(?=[A-ZÀ-Ú\"“])', t)
    if m and 1 <= int(m.group(1)) <= 9:
        return int(m.group(1))
    m = re.match(r'^(\d)\s+\S', t)
    if m and int(m.group(1)) == expected:
        return expected
    m = re.match(r'^(\d)(?=[A-ZÀ-Ú])', t)
    if m and int(m.group(1)) == expected:
        return expected
    if expected == 1 and re.match(r'^[lI]\.\s+\S', t):
        return 1
    return None

def bok_lines(content):
    out = []
    for chunk in re.findall(r'<p[^>]*>(.*?)</p>', content or '', re.S | re.I):
        red = '_ff0000' in chunk
        text = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', chunk))).strip()
        if text:
            out.append((red, text))
    return out

def parse_body(body):
    """body: [(red, text)] sem título. Devolve blocos."""
    # assinatura no fim (linha solta ou sufixo da última linha)
    assinatura = None
    if body and is_assinatura(body[-1][1]):
        assinatura = body[-1][1]
        body = body[:-1]
    elif body:
        split = split_assinatura_sufixo(body[-1][1])
        if split:
            body = body[:-1] + [(body[-1][0], split[0])]
            assinatura = split[1]

    # segmentos por estrofe numerada / marcador de coro
    # cada segmento: dict(tipo_hint, linhas[(red,text)], numero)
    segments = []
    current = {'tipo': 'estrofe', 'numero': None, 'linhas': []}
    segments.append(current)
    expected = 1
    seen_numbers = set()
    for red, text in body:
        if CORO_MARCADOR_RE.match(text):
            current = {'tipo': 'coro', 'numero': None, 'linhas': []}
            segments.append(current)
            continue
        n = stanza_number(text, expected)
        if n is not None and not (n == 1 and current['linhas'] and 1 in seen_numbers):
            # abre estrofe nova (a 1ª pode ser o segmento inicial vazio)
            if current['linhas'] or n != 1:
                current = {'tipo': 'estrofe', 'numero': n, 'linhas': []}
                segments.append(current)
            else:
                current['numero'] = n
            seen_numbers.add(n)
            expected = n + 1
        current['linhas'].append((red, text))
    segments = [s for s in segments if s['linhas']]

    # tamanho típico da estrofe (segmentos numerados >=2, sem coro)
    later = [len(s['linhas']) for s in segments
             if s['tipo'] == 'estrofe' and (s['numero'] or 0) >= 2]
    typical = statistics.median(later) if later else None

    blocos = []
    def push(tipo, linhas):
        linhas = [t for _, t in linhas] if linhas and isinstance(linhas[0], tuple) else list(linhas)
        linhas = [t for t in linhas if t.strip()]
        if linhas:
            blocos.append({'tipo': tipo, 'linhas': linhas})

    for idx, seg in enumerate(segments):
        linhas = seg['linhas']
        if seg['tipo'] == 'coro':
            push('coro', linhas)
            continue
        # coro dentro do segmento: linha vermelha ou corrida em caixa alta
        coro_at = None
        for i, (red, text) in enumerate(linhas):
            if i == 0:
                continue
            if red:
                coro_at = i
                break
            if linha_caixa_alta(text) and i + 1 < len(linhas) and linha_caixa_alta(linhas[i + 1][1]):
                coro_at = i
                break
        if coro_at is None and typical is not None:
            excess = len(linhas) - typical
            # cauda sem marcação só vira coro se forem 2+ linhas além
            # do tamanho típico da estrofe (1 linha é fecho da estrofe:
            # 'Amém.', 'bem".', assinatura já saiu acima)
            if excess >= 2:
                coro_at = int(typical)
        if coro_at is None and typical is None and idx == 0 and len(segments) == 1 \
                and len(linhas) >= 5:
            # hino de uma estrofe só no original: última linha é o refrão
            coro_at = len(linhas) - 1
        if coro_at is None:
            push('estrofe', linhas)
        else:
            push('estrofe', linhas[:coro_at])
            push('coro', linhas[coro_at:])
    if assinatura:
        push('assinatura', [assinatura])
    return blocos


def parse_hymn(numero, content):
    lines = bok_lines(content)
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
    blocos = parse_body(body)
    primeira = ''
    for bloco in blocos:
        if bloco['linhas']:
            primeira = re.sub(r'^\d{1,2}[.\s]\s*', '', bloco['linhas'][0])
            break
    return title_case(titulo), blocos, primeira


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
    ap.add_argument('--saida', required=True)
    args = ap.parse_args()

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
                ('Harpa Cristã', 'Hinos 1–640 com letra, para uso pessoal no aparelho.',
                 'HarpaCrista', 'Módulo de Aplicações gerado dos arquivos enviados pelo Fabio.',
                 '1.2', '2026-12-19', '2026', 'Go Bible', 'Go Bible', 'pt', 0, 0))
    for chave, valor in [('tipo', 'aplicacao'), ('id', 'HarpaCrista'),
                         ('versao_esquema', '1'),
                         ('aplicacao_destino', 'Menu principal → Harpa Cristã')]:
        cur.execute('INSERT INTO EbAppMeta VALUES (?, ?)', (chave, valor))

    indice = []
    busca = {}
    for numero in range(1, 641):
        if numero not in rows:
            raise SystemExit(f'Hino {numero} ausente no .bok')
        titulo, blocos, primeira = parse_hymn(numero, rows[numero])
        indice.append({'n': numero, 'titulo': titulo, 'primeiraLinha': primeira})
        texto = ' '.join(l for b in blocos for l in b['linhas'])
        busca[str(numero)] = fold(f'{titulo} {texto}')
        put_json(cur, f'letra-{numero:03d}',
                 {'n': numero, 'titulo': titulo, 'blocos': blocos})

    cobertura = {'letras': '1–640'}
    put_json(cur, 'indice', {'hinos': indice, 'cobertura': cobertura})
    put_json(cur, 'busca', {'textos': busca})
    put_json(cur, 'manifesto', {
        'modulo': 'HarpaCrista',
        'conteudo': 'Letra dos hinos 1–640 (coros repartidos conforme a '
                    'marcação do arquivo original; assinatura do autor '
                    'separada). Partituras removidas em 19/12/2026 por '
                    'ordem do Fabio.',
        'cobertura': cobertura,
        'origem': 'Arquivos enviados pelo Fabio para uso pessoal no aparelho dele.',
        'destino': 'Menu principal → Harpa Cristã (Letra e Cifras).',
        'cifras': 'Lidas no tablet de HARPACRISTA-cifrada.bok.mybible (mysword/books), fora deste módulo.'
    })
    out.commit()
    out.close()
    print('saida', args.saida, os.path.getsize(args.saida))


if __name__ == '__main__':
    main()
