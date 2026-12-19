#!/usr/bin/env python3
"""Gera HarpaMusica.ebapp (ou injeta musica-NNN numa cópia do
HarpaCrista.ebapp) no esquema v2 por compasso do Go Bible.

Plano: docs/plano-harpa-partitura.md, item H5 Parte 5B (esquema e
validação do item H1). Regra de ouro do plano: nenhum conteúdo da
Harpa Cristã (letra, imagem, cifra ou notas de hino) fica neste
script nem vai para o repositório — aqui só há o gerador, sem dados.
Os arquivos de entrada do Fabio são sempre somente leitura; a
injeção (--injetar-em) trabalha numa cópia, nunca no original.

Entradas (uma das fontes de imagem, e/ou a pasta já convertida):
  --pdf PDF --mapa MAPA.json   PDF de partituras + mapa de páginas
                               (mesmo JSON de build-harpa-crista.py:
                               {hinos: {"1": {partes: [{pagina,
                               y0, y1}]}}}, y0/y1 em frações)
  --harpa-ebapp HarpaCrista.ebapp
                               lê partitura-NNN/letra-NNN do módulo
  --musicxml-dir PASTA         arquivos .musicxml/.xml/.mxl/.mid já
                               convertidos por qualquer OMR desktop
                               ou fonte verificada; o número do hino
                               vem do nome do arquivo (ex.: 015,
                               hino-015, musica-015). Pode combinar
                               com --harpa-ebapp/--pdf+--mapa para a
                               conferência de sílabas/cobertura.

Saída (uma das duas):
  --saida HarpaMusica.ebapp    módulo novo só com a música
  --injetar-em HarpaCrista.ebapp
                               cópia v2 unificada (com --saida, a
                               cópia vai para esse caminho; sem
                               --saida, vira <nome>-v2.ebapp ao lado)

Motor:
  --engine auto|homr|oemer|musicxml-dir   (padrão: auto)
  auto usa musicxml-dir se --musicxml-dir foi dado; senão procura
  homr e depois oemer no ambiente; sem nenhum motor, os hinos com
  partitura são declarados pendentes no manifesto — nunca inventa
  nota. Pedir homr/oemer explicitamente sem o executável é erro
  claro em pt-BR. O modo musicxml-dir usa só a biblioteca padrão
  (parser MusicXML/MXL e MIDI SMF próprios, sem music21).

Outras opções: --dpi 300, --hinos 1-216 (faixas e listas, ex.:
"1-10,15,20-25"), --checkpoint ARQUIVO.json (retomada: padrão ao
lado da saída; --refazer ignora o reaproveitamento), --fonte e
--licenca (textos gravados no manifesto; declare a origem real).

Formato .ebapp: SQLite com Details + EbAppMeta + EbDados
(chave, parte, dados), JSON fatiado em partes de 400000 caracteres
— idêntico a scripts/build-harpa-crista.py. Chaves gravadas:
manifesto, indice-musica e musica-NNN (esquema v2 compacto:
compassos com s/a/t/b como listas [midi, dur], dur em batidas de
semínima, pausa = midi 0).
"""
import argparse
import base64
import datetime
import importlib.util
import json
import os
import re
import shutil
import sqlite3
import statistics
import subprocess
import sys
import tempfile
import unicodedata
import zipfile
import xml.etree.ElementTree as ET

VERSAO_ESQUEMA = 2
TAMANHO_PARTE = 400000  # mesmo fatiamento de build-harpa-crista.py
VOZES = ('s', 'a', 't', 'b')
COMPASSOS_CONHECIDOS = ('2/4', '3/4', '4/4', '6/8', '9/8', '3/2', '2/2',
                        '12/8', '2/8', '3/8', '5/4', '7/8')


class ErroClaro(Exception):
    """Erro para mostrar ao usuário em pt-BR, sem traceback."""


# ------------------------------------------------------------------
# Utilidades gerais
# ------------------------------------------------------------------

def agora_iso():
    return datetime.datetime.now().astimezone().isoformat(timespec='seconds')


def numero_limpo(valor):
    """1.0 -> 1 (JSON compacto), 0.333333 -> 0.3333."""
    valor = round(float(valor), 4)
    return int(valor) if valor == int(valor) else valor


def parse_hinos(texto):
    """'1-216', '1,3,5-8' -> lista ordenada sem repetição."""
    numeros = []
    for parte in str(texto or '').split(','):
        parte = parte.strip()
        if not parte:
            continue
        m = re.fullmatch(r'(\d{1,3})\s*[-–]\s*(\d{1,3})', parte)
        if m:
            ini, fim = int(m.group(1)), int(m.group(2))
            if ini > fim:
                raise ErroClaro(f'Faixa de hinos invertida: "{parte}". '
                                'Use por exemplo --hinos 1-216.')
            numeros.extend(range(ini, fim + 1))
        elif parte.isdigit():
            numeros.append(int(parte))
        else:
            raise ErroClaro(f'Não entendi "{parte}" em --hinos. '
                            'Use faixas e listas, ex.: --hinos 1-10,15,20-25.')
    numeros = sorted(set(numeros))
    if not numeros or numeros[0] < 1 or numeros[-1] > 640:
        raise ErroClaro('--hinos deve ficar entre 1 e 640, ex.: --hinos 1-216.')
    return numeros


def resumo_faixas(nums):
    if not nums:
        return ''
    faixas = []
    ini = ant = nums[0]
    for n in nums[1:]:
        if n == ant + 1:
            ant = n
        else:
            faixas.append((ini, ant))
            ini = ant = n
    faixas.append((ini, ant))
    return ', '.join(f'{a}–{b}' if a != b else str(a) for a, b in faixas)


def batidas_por_compasso(compasso):
    """Batidas de semínima por compasso cheio: '6/8' -> 3, '3/2' -> 6."""
    m = re.fullmatch(r'(\d+)\s*/\s*(\d+)', str(compasso or ''))
    if not m or int(m.group(2)) == 0:
        return 4.0
    return int(m.group(1)) * 4.0 / int(m.group(2))


# Tonalidade a partir do número de acidentes da armadura (quintas).
_MAIOR_POR_QUINTAS = {-7: 'Cb', -6: 'Gb', -5: 'Db', -4: 'Ab', -3: 'Eb',
                      -2: 'Bb', -1: 'F', 0: 'C', 1: 'G', 2: 'D', 3: 'A',
                      4: 'E', 5: 'B', 6: 'F#', 7: 'C#'}
_MENOR_POR_QUINTAS = {-7: 'Abm', -6: 'Ebm', -5: 'Bbm', -4: 'Fm', -3: 'Cm',
                      -2: 'Gm', -1: 'Dm', 0: 'Am', 1: 'Em', 2: 'Bm',
                      3: 'F#m', 4: 'C#m', 5: 'G#m', 6: 'D#m', 7: 'A#m'}
_NOME_PT = {'C': 'Dó', 'D': 'Ré', 'E': 'Mi', 'F': 'Fá', 'G': 'Sol',
            'A': 'Lá', 'B': 'Si'}
_PC_DA_LETRA = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}


def tonalidade_de_quintas(quintas, modo='major'):
    """(tonalidade, armadura) ex.: (1,'major') -> ('G', 'Sol maior (1#)')."""
    quintas = max(-7, min(7, int(quintas)))
    menor = str(modo or '').lower().startswith('min')
    nome = (_MENOR_POR_QUINTAS if menor else _MAIOR_POR_QUINTAS)[quintas]
    base = nome.rstrip('m')
    pt = _NOME_PT[base[0]]
    if base.endswith('#'):
        pt += '♯'
    elif base.endswith('b'):
        pt += '♭'
    if quintas == 0:
        acidentes = 'sem acidentes'
    elif quintas > 0:
        acidentes = f'{quintas}#'
    else:
        acidentes = f'{-quintas}b'
    return nome, f'{pt} {"menor" if menor else "maior"} ({acidentes})'


def pc_da_tonalidade(tonalidade):
    m = re.match(r'^([A-G])([#b]?)', str(tonalidade or 'C'))
    if not m:
        return 0
    pc = _PC_DA_LETRA[m.group(1)]
    if m.group(2) == '#':
        pc += 1
    elif m.group(2) == 'b':
        pc -= 1
    return pc % 12


def escala_pcs(tonalidade):
    """Classes de altura aceitas sem aviso. Menor aceita também as
    variantes harmônica/melódica (6.º/7.º graus alterados são normais
    em hino), para o aviso não virar ruído."""
    raiz = pc_da_tonalidade(tonalidade)
    if str(tonalidade or '').endswith('m'):
        intervalos = (0, 2, 3, 5, 7, 8, 9, 10, 11)
    else:
        intervalos = (0, 2, 4, 5, 7, 9, 11)
    return {(raiz + i) % 12 for i in intervalos}


# ------------------------------------------------------------------
# Validação matemática (mesmas checagens do H1) e montagem do v2
# ------------------------------------------------------------------

def soma_voz(compasso, voz):
    return sum(float(dur) for _midi, dur in compasso.get(voz) or [])


def estimar_silabas(texto):
    """Heurística do H1: grupos vocálicos por palavra (pt-BR)."""
    total = 0
    for palavra in re.findall(r'[^\W\d_]+', str(texto or ''), re.UNICODE):
        grupos = len(re.findall(r'[aeiouáéíóúâêôãõàü]+', palavra.lower()))
        total += max(1, grupos)
    return total


def validar_score(score, letra_blocos=None, avisos_extra=None):
    """Roda as 4 checagens do H1 e grava score['validacao'].

    Nunca altera nota: divergência vira aviso em pt-BR. Checagem 1
    (ritmo) olha s e b, como manda o H1 — voz interna vazia/incompleta
    não é erro. O último compasso complementar à anacruse é aceito.
    """
    avisos = list(avisos_extra or [])
    com_aviso = set()
    esperado = batidas_por_compasso(score.get('compasso'))
    anacruse = float(score.get('anacruseBatidas') or 0)
    compassos = score.get('compassos') or []
    ultimo_n = compassos[-1]['n'] if compassos else None

    def avisar(n, mensagem):
        avisos.append(mensagem)
        if n is not None:
            com_aviso.add(n)

    if score.get('compasso') not in COMPASSOS_CONHECIDOS:
        avisos.append(f'Fórmula de compasso incomum: {score.get("compasso")} '
                      '— confira na partitura.')
    andamento = score.get('andamento')
    if not isinstance(andamento, (int, float)) or not 36 <= andamento <= 200:
        avisos.append(f'Andamento fora da faixa esperada (36–200 BPM): '
                      f'{andamento}.')

    for compasso in compassos:
        n = compasso['n']
        # Checagem 1 — soma de batidas por compasso (s e b).
        for voz, rotulo in (('s', 'melodia'), ('b', 'baixo')):
            notas = compasso.get(voz) or []
            if not notas:
                if voz == 's' and n >= 1:
                    avisar(n, f'Compasso {n}: sem melodia lida.')
                continue
            soma = soma_voz(compasso, voz)
            if n == 0:
                if abs(soma - anacruse) > 0.05:
                    avisar(n, f'Anacruse: {rotulo} soma {soma:g} batida(s), '
                              f'esperado {anacruse:g}.')
            elif abs(soma - esperado) > 0.05:
                complementar = (n == ultimo_n and anacruse > 0
                                and abs(soma + anacruse - esperado) <= 0.05)
                if not complementar:
                    avisar(n, f'Compasso {n}: {rotulo} soma {soma:g} '
                              f'batida(s) em {score.get("compasso")} '
                              f'(esperado {esperado:g}).')
        # Checagem 2b — salto melódico > 14 semitons dentro do compasso.
        anterior = None
        for midi, _dur in compasso.get('s') or []:
            if midi:
                if anterior is not None and abs(midi - anterior) > 14:
                    avisar(n, f'Compasso {n}: salto melódico de '
                              f'{abs(midi - anterior)} semitons — confira '
                              'se não é erro de leitura.')
                anterior = midi
        # Checagem 4 — fundamental da cifra × primeira nota do baixo.
        acorde = compasso.get('acorde')
        if acorde:
            m = re.match(r'^([A-G])([#b]?)', str(acorde))
            baixo = next((midi for midi, _d in compasso.get('b') or []
                          if midi), None)
            if m and baixo is not None:
                pc_acorde = (_PC_DA_LETRA[m.group(1)]
                             + (1 if m.group(2) == '#' else
                                -1 if m.group(2) == 'b' else 0)) % 12
                if pc_acorde != baixo % 12:
                    avisar(n, f'Compasso {n}: cifra {acorde} não bate com '
                              'a primeira nota do baixo (aviso leve — '
                              'pode ser inversão ou nota de passagem).')

    # Checagem 2a — notas da melodia fora da escala da tonalidade.
    melodia = [midi for c in compassos for midi, _d in c.get('s') or []
               if midi]
    if melodia:
        escala = escala_pcs(score.get('tonalidade'))
        fora = sum(1 for midi in melodia if midi % 12 not in escala)
        if fora / len(melodia) > 0.30:
            avisos.append(f'{fora} de {len(melodia)} notas da melodia '
                          f'({fora / len(melodia):.0%}) estão fora da escala '
                          f'de {score.get("armadura") or score.get("tonalidade")} '
                          '— confira tonalidade/armadura.')
    else:
        avisos.append('Nenhuma nota de melodia foi lida.')

    # Checagem 3 — sílabas da 1.ª estrofe × notas da melodia.
    if letra_blocos:
        primeira = next((b for b in letra_blocos
                         if b.get('tipo') == 'estrofe' and b.get('linhas')),
                        None)
        if primeira:
            texto = ' '.join(primeira['linhas'])
            texto = re.sub(r'^\s*\d{1,2}[.\s]\s*', '', texto)
            silabas = estimar_silabas(texto)
            notas_estrofe = sum(
                1 for c in compassos if c.get('secao') != 'coro'
                for midi, _d in c.get('s') or [] if midi)
            if silabas >= 8 and notas_estrofe > 0:
                diferenca = abs(notas_estrofe - silabas) / silabas
                if diferenca > 0.35:
                    avisos.append(
                        f'A melodia lida tem {notas_estrofe} notas na '
                        f'estrofe frente a ~{silabas} sílabas da 1.ª '
                        'estrofe — confira se faltou ou sobrou um sistema.')

    score['validacao'] = {
        'status': 'avisos' if avisos else 'ok',
        'compassosTotal': len(compassos),
        'compassosComAviso': sorted(com_aviso),
        'avisos': avisos,
    }
    return score


def montar_score(numero, andamento, compasso, tonalidade, armadura,
                 anacruse, compassos, fonte, letra_blocos=None,
                 avisos_extra=None):
    """Fecha o dicionário v2 exato do H1 (compacto [midi, dur])."""
    avisos = list(avisos_extra or [])
    if andamento is None:
        andamento = 84
        avisos.append('Andamento não encontrado na fonte; assumidos '
                      '84 BPM — ajuste no aparelho se precisar.')
    andamento = int(round(max(36, min(200, float(andamento)))))
    if len(compassos) > 256:
        compassos = compassos[:256]
        avisos.append('Leitura cortada em 256 compassos (limite do '
                      'esquema v2).')
    score = {
        'v': VERSAO_ESQUEMA,
        'numero': int(numero),
        'andamento': andamento,
        'compasso': compasso or '4/4',
        'tonalidade': tonalidade or 'C',
        'armadura': armadura or tonalidade_de_quintas(0)[1],
        'anacruseBatidas': numero_limpo(anacruse or 0),
        'compassos': compassos,
        'origem': 'modulo_musica',
        'fonte': fonte,
        'criadoEm': agora_iso(),
    }
    return validar_score(score, letra_blocos=letra_blocos,
                         avisos_extra=avisos)


def sanear_eventos(eventos, avisos):
    """Eventos (onset, dur, [midis], tie...) -> notas dentro da faixa
    do H1 (21..108, pausa 0). Fora da faixa vira pausa de mesma
    duração, para não quebrar a soma do compasso."""
    limpos = []
    for evento in eventos:
        onset, dur, midis = evento[0], float(evento[1]), list(evento[2])
        resto = evento[3:]
        if dur <= 0:
            continue
        if dur > 16:
            avisos.append(f'Duração de {dur:g} batidas cortada em 16 '
                          '(limite do esquema v2).')
            dur = 16.0
        validos = []
        for midi in midis:
            if midi == 0 or 21 <= midi <= 108:
                validos.append(int(midi))
            else:
                avisos.append(f'Nota MIDI {midi} fora da faixa 21–108 '
                              'virou pausa.')
        limpos.append((onset, dur, validos or [0]) + tuple(resto))
    return limpos


def eventos_para_voz(eventos, voz):
    """Lista sequencial [midi, dur] de uma voz num compasso.

    Acorde dentro de uma voz colapsa para a nota externa (aguda em
    s/a, grave em t/b): o esquema v2 guarda 1 nota por voz/tempo.
    Lacunas internas/iniciais viram pausa; a cauda NÃO é preenchida,
    para a validação enxergar compasso incompleto de verdade.
    """
    if not eventos:
        return []
    ordenados = sorted(eventos, key=lambda e: (e[0], -max(e[2])))
    notas = []
    cursor = 0.0
    for onset, dur, midis, *resto in ordenados:
        if onset < cursor - 1e-9:
            # Sobreposição (vozes fundidas): encurta a anterior.
            if notas:
                sobra = onset - (cursor - notas[-1][1])
                if sobra <= 0.001:
                    notas.pop()
                else:
                    notas[-1][1] = numero_limpo(sobra)
            cursor = onset
        if onset > cursor + 0.001:
            notas.append([0, numero_limpo(onset - cursor)])
            cursor = onset
        midi = (max(midis) if voz in ('s', 'a') else min(midis)) \
            if midis else 0
        tie_stop = bool(resto and resto[0])
        if (tie_stop and notas and midi and notas[-1][0] == midi
                and abs(cursor - sum(d for _m, d in notas)) < 0.001):
            notas[-1][1] = numero_limpo(notas[-1][1] + dur)
        else:
            notas.append([int(midi), numero_limpo(dur)])
        cursor = onset + dur
    return [n for n in notas if float(n[1]) > 0]


_PALAVRAS_VOZ = (
    ('s', ('soprano', 'melodia', 'melody', 'canto', 'voz principal')),
    ('a', ('contralto', 'alto')),
    ('t', ('tenor',)),
    ('b', ('baixo', 'bass', 'baritono', 'barítono')),
)


def voz_pelo_nome(nome):
    texto = ''.join(c for c in unicodedata.normalize('NFD', str(nome or ''))
                    if not unicodedata.combining(c)).lower()
    for voz, palavras in _PALAVRAS_VOZ:
        for palavra in palavras:
            limpa = ''.join(
                c for c in unicodedata.normalize('NFD', palavra)
                if not unicodedata.combining(c)).lower()
            if re.search(rf'\b{re.escape(limpa)}\b', texto):
                return voz
    return None


def atribuir_vozes(fluxos):
    """fluxos: lista de dicts {nome, ordem, mediana, dados}.
    Devolve {voz: [fluxos]}. Nome explícito (Soprano/Baixo...) manda;
    senão: 1 fluxo = melodia; 2 = melodia+baixo (pela altura);
    3 = s/a/b; 4+ = s/a/t/b na ordem da fonte, extras fundem na voz
    de altura mais próxima."""
    resultado = {voz: [] for voz in VOZES}
    restantes = []
    for fluxo in fluxos:
        voz = voz_pelo_nome(fluxo.get('nome'))
        if voz and not resultado[voz]:
            resultado[voz].append(fluxo)
        else:
            restantes.append(fluxo)
    livres = [voz for voz in VOZES if not resultado[voz]]
    if not restantes:
        return resultado
    if len(fluxos) == 1 and livres:
        resultado['s' if 's' in livres else livres[0]].append(restantes[0])
        return resultado
    if len(fluxos) == 2 and set(livres) == set(VOZES):
        alto, baixo = sorted(restantes, key=lambda f: -f['mediana'])
        resultado['s'].append(alto)
        resultado['b'].append(baixo)
        return resultado
    if len(fluxos) == 3 and set(livres) == set(VOZES):
        ordenados = sorted(restantes, key=lambda f: -f['mediana'])
        for voz, fluxo in zip(('s', 'a', 'b'), ordenados):
            resultado[voz].append(fluxo)
        return resultado
    restantes.sort(key=lambda f: f['ordem'])
    for voz, fluxo in zip(livres, restantes):
        resultado[voz].append(fluxo)
    for fluxo in restantes[len(livres):]:
        candidatas = [voz for voz in VOZES if resultado[voz]] or ['t']
        voz = min(candidatas,
                  key=lambda v: abs(resultado[v][0]['mediana']
                                    - fluxo['mediana']))
        resultado[voz].append(fluxo)
    return resultado


# ------------------------------------------------------------------
# MusicXML (.musicxml/.xml) e MXL (.mxl = zip) — só biblioteca padrão
# ------------------------------------------------------------------

def _local(tag):
    return str(tag).rsplit('}', 1)[-1]


def _filhos(elem, nome):
    return [f for f in elem if _local(f.tag) == nome]


def _filho(elem, nome):
    for f in elem:
        if _local(f.tag) == nome:
            return f
    return None


def _texto(elem, nome, padrao=None):
    filho = _filho(elem, nome)
    if filho is None or filho.text is None:
        return padrao
    return filho.text.strip()


def _inteiro(elem, nome, padrao=None):
    texto = _texto(elem, nome)
    try:
        return int(float(texto)) if texto not in (None, '') else padrao
    except ValueError:
        return padrao


def _ler_xml_musicxml(caminho):
    """Bytes do XML principal, desembrulhando .mxl se preciso."""
    if caminho.lower().endswith('.mxl'):
        with zipfile.ZipFile(caminho) as zf:
            nomes = zf.namelist()
            alvo = None
            if 'META-INF/container.xml' in nomes:
                try:
                    raiz = ET.fromstring(zf.read('META-INF/container.xml'))
                    for elem in raiz.iter():
                        if _local(elem.tag) == 'rootfile':
                            alvo = elem.get('full-path')
                            break
                except ET.ParseError:
                    alvo = None
            if not alvo or alvo not in nomes:
                candidatos = [n for n in nomes
                              if n.lower().endswith(('.xml', '.musicxml'))
                              and not n.startswith('META-INF/')]
                if not candidatos:
                    raise ErroClaro('arquivo .mxl sem MusicXML dentro')
                alvo = candidatos[0]
            return zf.read(alvo)
    with open(caminho, 'rb') as fh:
        return fh.read()


_TIPO_DURACAO = {'long': 16, 'breve': 8, 'whole': 4, 'half': 2,
                 'quarter': 1, 'eighth': 0.5, '16th': 0.25,
                 '32nd': 0.125, '64th': 0.0625, '128th': 0.03125}
_KIND_ACORDE = {'major': '', 'minor': 'm', 'dominant': '7',
                'major-seventh': '7M', 'minor-seventh': 'm7',
                'diminished': 'dim', 'diminished-seventh': 'dim7',
                'augmented': 'aug', 'half-diminished': 'm7(b5)',
                'suspended-fourth': 'sus4', 'suspended-second': 'sus2',
                'major-sixth': '6', 'minor-sixth': 'm6',
                'dominant-ninth': '9', 'major-ninth': '9M',
                'power': '5', 'none': ''}


def _acorde_de_harmony(harmony):
    raiz = _filho(harmony, 'root')
    if raiz is None:
        return None
    passo = _texto(raiz, 'root-step')
    if not passo:
        return None
    alter = _inteiro(raiz, 'root-alter', 0) or 0
    acorde = passo + ('#' if alter == 1 else 'b' if alter == -1 else '')
    kind = _filho(harmony, 'kind')
    if kind is not None:
        acorde += kind.get('text') or _KIND_ACORDE.get(
            (kind.text or '').strip(), '')
    baixo = _filho(harmony, 'bass')
    if baixo is not None and _texto(baixo, 'bass-step'):
        alter_b = _inteiro(baixo, 'bass-alter', 0) or 0
        acorde += '/' + _texto(baixo, 'bass-step') + (
            '#' if alter_b == 1 else 'b' if alter_b == -1 else '')
    return acorde


def _secao_de_texto(texto):
    limpo = ''.join(c for c in unicodedata.normalize('NFD', str(texto or ''))
                    if not unicodedata.combining(c)).lower()
    if re.search(r'\b(coro|chorus|refrao|refrain)\b', limpo):
        return 'coro'
    if re.search(r'\b(estrofe|verse|verso)\b', limpo):
        return 'estrofe'
    return None


def parse_musicxml(caminho, numero, fonte, letra_blocos=None):
    """MusicXML -> score v2. Partes/pautas/vozes viram fluxos s/a/t/b;
    repetições (repeat/segno) não são expandidas — a leitura fica na
    ordem escrita, como no esquema v2 (limitação declarada)."""
    try:
        raiz = ET.fromstring(_ler_xml_musicxml(caminho))
    except (ET.ParseError, zipfile.BadZipFile, OSError) as exc:
        raise ErroClaro(f'MusicXML ilegível ({exc})') from exc
    if _local(raiz.tag) not in ('score-partwise', 'score-timewise'):
        raise ErroClaro('o XML não é um MusicXML score-partwise')
    if _local(raiz.tag) == 'score-timewise':
        raise ErroClaro('MusicXML score-timewise não suportado; '
                        'exporte como score-partwise')

    nomes_parte = {}
    for sp in raiz.iter():
        if _local(sp.tag) == 'score-part':
            nomes_parte[sp.get('id')] = (
                _texto(sp, 'part-name') or _texto(sp, 'part-abbreviation')
                or '')

    avisos = []
    andamento = None
    quintas = None
    modo = 'major'
    compasso = None
    acordes = {}          # índice do compasso -> cifra
    secoes = {}           # índice do compasso -> 'estrofe'|'coro'
    fluxos = {}           # (parte, pauta, voz) -> {nome, ordem, compassos}
    total_compassos = 0
    ordem = 0

    partes = _filhos(raiz, 'part')
    for idx_parte, parte in enumerate(partes):
        divisoes = 1
        medidas = _filhos(parte, 'measure')
        total_compassos = max(total_compassos, len(medidas))
        for idx_medida, medida in enumerate(medidas):
            cursor = 0.0
            ultimo_onset = 0.0
            for elem in medida:
                nome = _local(elem.tag)
                if nome == 'attributes':
                    novas = _inteiro(elem, 'divisions')
                    if novas:
                        divisoes = novas
                    chave = _filho(elem, 'key')
                    if chave is not None and quintas is None:
                        quintas = _inteiro(chave, 'fifths', 0)
                        modo = _texto(chave, 'mode', 'major') or 'major'
                    tempo = _filho(elem, 'time')
                    if tempo is not None and compasso is None:
                        beats = _texto(tempo, 'beats')
                        tipo = _texto(tempo, 'beat-type')
                        if beats and tipo:
                            compasso = f'{beats.split("+")[0]}/{tipo}'
                elif nome == 'sound' and andamento is None:
                    if elem.get('tempo'):
                        try:
                            andamento = float(elem.get('tempo'))
                        except ValueError:
                            pass
                elif nome == 'direction':
                    for sub in elem.iter():
                        if _local(sub.tag) == 'sound' and andamento is None \
                                and sub.get('tempo'):
                            try:
                                andamento = float(sub.get('tempo'))
                            except ValueError:
                                pass
                        if _local(sub.tag) == 'metronome' \
                                and andamento is None:
                            por_min = _texto(sub, 'per-minute')
                            unidade = _texto(sub, 'beat-unit', 'quarter')
                            if por_min:
                                try:
                                    fator = _TIPO_DURACAO.get(unidade, 1)
                                    andamento = float(por_min) * fator
                                except ValueError:
                                    pass
                        if _local(sub.tag) in ('words', 'rehearsal') \
                                and sub.text:
                            secao = _secao_de_texto(sub.text)
                            if secao and idx_medida not in secoes:
                                secoes[idx_medida] = secao
                elif nome == 'harmony' and idx_parte == 0:
                    acorde = _acorde_de_harmony(elem)
                    if acorde and idx_medida not in acordes:
                        acordes[idx_medida] = acorde
                elif nome == 'backup':
                    dur = _inteiro(elem, 'duration', 0) or 0
                    cursor = max(0.0, cursor - dur / divisoes)
                elif nome == 'forward':
                    dur = _inteiro(elem, 'duration', 0) or 0
                    cursor += dur / divisoes
                elif nome == 'note':
                    if _filho(elem, 'grace') is not None:
                        continue  # apojatura: sem tempo próprio no v2
                    dur_bruta = _inteiro(elem, 'duration')
                    if dur_bruta is not None:
                        dur = dur_bruta / divisoes
                    else:
                        dur = _TIPO_DURACAO.get(
                            _texto(elem, 'type', 'quarter'), 1)
                        pontos = len(_filhos(elem, 'dot'))
                        dur *= (2 - 0.5 ** pontos) if pontos else 1
                    eh_acorde = _filho(elem, 'chord') is not None
                    onset = ultimo_onset if eh_acorde else cursor
                    voz_txt = _texto(elem, 'voice', '1') or '1'
                    pauta_txt = _texto(elem, 'staff', '1') or '1'
                    chave_fluxo = (idx_parte, pauta_txt, voz_txt)
                    if chave_fluxo not in fluxos:
                        ordem += 1
                        fluxos[chave_fluxo] = {
                            'nome': nomes_parte.get(parte.get('id'), ''),
                            'ordem': ordem, 'compassos': {}}
                    if _filho(elem, 'rest') is not None \
                            or _filho(elem, 'cue') is not None \
                            or _filho(elem, 'unpitched') is not None:
                        midis = [0]
                    else:
                        pitch = _filho(elem, 'pitch')
                        if pitch is None:
                            continue
                        passo = _texto(pitch, 'step', 'C')
                        alter = _inteiro(pitch, 'alter', 0) or 0
                        oitava = _inteiro(pitch, 'octave', 4)
                        midis = [(oitava + 1) * 12
                                 + _PC_DA_LETRA.get(passo, 0) + alter]
                    tie_stop = any(
                        t.get('type') == 'stop'
                        for t in _filhos(elem, 'tie'))
                    eventos = fluxos[chave_fluxo]['compassos'].setdefault(
                        idx_medida, [])
                    if eh_acorde and eventos and eventos[-1][0] == onset \
                            and midis != [0]:
                        # Nota de acorde: junta ao evento do mesmo tempo.
                        anterior = eventos[-1]
                        juntos = [m for m in anterior[2] if m] + midis
                        eventos[-1] = (anterior[0], anterior[1], juntos,
                                       anterior[3])
                    else:
                        eventos.append((onset, dur, midis, tie_stop))
                    if not eh_acorde:
                        ultimo_onset = cursor
                        cursor += dur

    if not total_compassos or not fluxos:
        raise ErroClaro('MusicXML sem compassos/notas aproveitáveis')
    if compasso is None:
        compasso = '4/4'
        avisos.append('Fórmula de compasso não encontrada; assumido 4/4.')
    if quintas is None:
        quintas = 0
        avisos.append('Armadura não encontrada; assumido Dó maior / '
                      'Lá menor (sem acidentes).')

    lista_fluxos = []
    for fluxo in fluxos.values():
        alturas = [midi for eventos in fluxo['compassos'].values()
                   for _o, _d, midis, _t in eventos
                   for midi in midis if midi]
        if not alturas:
            continue
        fluxo['mediana'] = statistics.median(alturas)
        lista_fluxos.append(fluxo)
    if not lista_fluxos:
        raise ErroClaro('MusicXML sem notas com altura (só pausas?)')
    por_voz = atribuir_vozes(lista_fluxos)

    compassos_brutos = []
    secao_atual = 'estrofe'
    for idx in range(total_compassos):
        if idx in secoes:
            secao_atual = secoes[idx]
        compasso_dict = {'secao': secao_atual}
        if idx in acordes:
            compasso_dict['acorde'] = acordes[idx]
        for voz in VOZES:
            eventos = []
            for fluxo in por_voz[voz]:
                eventos.extend(fluxo['compassos'].get(idx, []))
            compasso_dict[voz] = eventos_para_voz(
                sanear_eventos(eventos, avisos), voz)
        compassos_brutos.append(compasso_dict)

    return _fechar_compassos(numero, andamento, compasso, quintas, modo,
                             compassos_brutos, fonte, letra_blocos, avisos)


def _fechar_compassos(numero, andamento, compasso, quintas, modo,
                      compassos_brutos, fonte, letra_blocos, avisos):
    """Numera compassos (0 = anacruse quando o 1.º é incompleto) e
    monta o score v2 validado."""
    esperado = batidas_por_compasso(compasso)
    primeiro = compassos_brutos[0] if compassos_brutos else {}
    soma_primeiro = max((soma_voz(primeiro, voz) for voz in VOZES),
                        default=0)
    anacruse = 0.0
    if 0 < soma_primeiro < esperado - 0.05:
        anacruse = soma_primeiro
    compassos = []
    for i, bruto in enumerate(compassos_brutos):
        n = i if anacruse else i + 1
        item = {'n': n, 'secao': bruto.get('secao', 'estrofe')}
        if bruto.get('acorde'):
            item['acorde'] = bruto['acorde']
        for voz in VOZES:
            item[voz] = bruto.get(voz) or []
        compassos.append(item)
    tonalidade, armadura = tonalidade_de_quintas(quintas or 0, modo)
    return montar_score(numero, andamento, compasso, tonalidade, armadura,
                        anacruse, compassos, fonte,
                        letra_blocos=letra_blocos, avisos_extra=avisos)


# ------------------------------------------------------------------
# MIDI SMF (.mid) — parser próprio, só biblioteca padrão
# ------------------------------------------------------------------

def _ler_vlq(dados, pos):
    valor = 0
    while True:
        if pos >= len(dados):
            raise ErroClaro('arquivo MIDI truncado')
        byte = dados[pos]
        pos += 1
        valor = (valor << 7) | (byte & 0x7F)
        if not byte & 0x80:
            return valor, pos


def parse_midi(caminho, numero, fonte, letra_blocos=None):
    """SMF tipo 0/1: trilhas/canais viram fluxos s/a/t/b; notas que
    cruzam a barra são fatiadas por compasso (a soma fecha; o player
    rearticula na barra). Mudança de compasso/tempo no meio é
    declarada em aviso e vale o primeiro valor."""
    with open(caminho, 'rb') as fh:
        dados = fh.read()
    if len(dados) < 14 or dados[:4] != b'MThd':
        raise ErroClaro('o arquivo não é um MIDI SMF (sem cabeçalho MThd)')
    tam_cab = int.from_bytes(dados[4:8], 'big')
    formato = int.from_bytes(dados[8:10], 'big')
    n_trilhas = int.from_bytes(dados[10:12], 'big')
    divisao = int.from_bytes(dados[12:14], 'big')
    if formato == 2:
        raise ErroClaro('MIDI SMF tipo 2 não suportado')
    avisos = []
    smpte = bool(divisao & 0x8000)
    if smpte:
        fps = 256 - (divisao >> 8)
        ticks_por_quadro = divisao & 0xFF
        seg_por_tick = 1.0 / max(1, fps * ticks_por_quadro)
        avisos.append('MIDI com divisão SMPTE: tempos convertidos pelo '
                      'andamento inicial (aproximação declarada).')
        ticks_por_batida = None
    else:
        ticks_por_batida = divisao or 480
        seg_por_tick = None

    pos = 8 + tam_cab
    andamento = None
    compasso = None
    quintas = None
    modo = 'major'
    mudancas = 0
    marcadores = []       # (tick, secao)
    fluxos = {}           # (trilha, canal) -> {nome, ordem, notas}
    ordem = 0

    for idx_trilha in range(n_trilhas):
        if dados[pos:pos + 4] != b'MTrk' or pos + 8 > len(dados):
            break
        tam = int.from_bytes(dados[pos + 4:pos + 8], 'big')
        fim = min(len(dados), pos + 8 + tam)
        p = pos + 8
        tick = 0
        status_corrente = None
        nome_trilha = ''
        abertas = {}      # (canal, midi) -> [ticks de início]
        while p < fim:
            delta, p = _ler_vlq(dados, p)
            tick += delta
            if p >= fim:
                break
            byte = dados[p]
            if byte & 0x80:
                status = byte
                p += 1
                if status < 0xF0:
                    status_corrente = status
            elif status_corrente is not None:
                status = status_corrente
            else:
                raise ErroClaro('MIDI ilegível (evento sem status)')
            if status == 0xFF:  # meta
                tipo = dados[p]
                p += 1
                tamanho, p = _ler_vlq(dados, p)
                corpo = dados[p:p + tamanho]
                p += tamanho
                if tipo == 0x51 and len(corpo) == 3:
                    micros = int.from_bytes(corpo, 'big')
                    if micros:
                        bpm = 60_000_000 / micros
                        if andamento is None:
                            andamento = bpm
                        elif abs(bpm - andamento) > 0.5:
                            mudancas += 1
                elif tipo == 0x58 and len(corpo) >= 2:
                    novo = f'{corpo[0]}/{2 ** corpo[1]}'
                    if compasso is None:
                        compasso = novo
                    elif novo != compasso:
                        mudancas += 1
                elif tipo == 0x59 and len(corpo) >= 2 and quintas is None:
                    quintas = corpo[0] - 256 if corpo[0] > 127 else corpo[0]
                    modo = 'minor' if corpo[1] else 'major'
                elif tipo == 0x03:
                    nome_trilha = corpo.decode('utf-8', 'replace')
                elif tipo in (0x06, 0x01):
                    secao = _secao_de_texto(
                        corpo.decode('utf-8', 'replace'))
                    if secao:
                        marcadores.append((tick, secao))
                elif tipo == 0x2F:
                    break
            elif status in (0xF0, 0xF7):  # sysex
                tamanho, p = _ler_vlq(dados, p)
                p += tamanho
            else:
                tipo_ev = status & 0xF0
                canal = status & 0x0F
                n_dados = 1 if tipo_ev in (0xC0, 0xD0) else 2
                valores = dados[p:p + n_dados]
                p += n_dados
                if len(valores) < n_dados:
                    break
                if canal == 9:
                    continue  # percussão não é voz do hino
                if tipo_ev == 0x90 and valores[1] > 0:
                    abertas.setdefault((canal, valores[0]),
                                       []).append(tick)
                elif tipo_ev == 0x80 or (tipo_ev == 0x90
                                         and valores[1] == 0):
                    inicios = abertas.get((canal, valores[0])) or []
                    if inicios:
                        inicio = inicios.pop(0)
                        chave = (idx_trilha, canal)
                        if chave not in fluxos:
                            ordem += 1
                            fluxos[chave] = {'nome': nome_trilha,
                                             'ordem': ordem, 'notas': []}
                        fluxos[chave]['notas'].append(
                            (inicio, max(1, tick - inicio), valores[0]))
        pos = fim

    if mudancas:
        avisos.append(f'{mudancas} mudança(s) de andamento/compasso no '
                      'meio do MIDI foram ignoradas (vale o primeiro '
                      'valor) — confira se o hino muda de fórmula.')
    if andamento is None:
        andamento = 120  # padrão do SMF (500000 µs por semínima)
    if compasso is None:
        compasso = '4/4'
        avisos.append('Fórmula de compasso não encontrada no MIDI; '
                      'assumido 4/4.')
    if quintas is None:
        quintas = 0
        avisos.append('Armadura não encontrada no MIDI; assumido Dó '
                      'maior / Lá menor (sem acidentes).')

    def para_batidas(tick):
        if smpte:
            return tick * seg_por_tick * andamento / 60.0
        return tick / ticks_por_batida

    lista_fluxos = []
    for fluxo in fluxos.values():
        if not fluxo['notas']:
            continue
        fluxo['notas_batidas'] = sorted(
            (para_batidas(i), para_batidas(d), midi)
            for i, d, midi in fluxo['notas'])
        fluxo['mediana'] = statistics.median(
            midi for _i, _d, midi in fluxo['notas_batidas'])
        lista_fluxos.append(fluxo)
    if not lista_fluxos:
        raise ErroClaro('MIDI sem notas aproveitáveis')

    esperado = batidas_por_compasso(compasso)
    inicio_geral = min(nota[0] for f in lista_fluxos
                       for nota in f['notas_batidas'])
    fim_geral = max(nota[0] + nota[1] for f in lista_fluxos
                    for nota in f['notas_batidas'])
    # Anacruse só é detectável quando o arquivo começa com pausa
    # parcial: o que falta para fechar o 1.º compasso é a anacruse.
    anacruse = 0.0
    deslocamento = inicio_geral
    if 0.05 < inicio_geral < esperado - 0.05:
        anacruse = esperado - inicio_geral
    elif inicio_geral >= esperado:
        deslocamento = int(inicio_geral // esperado) * esperado
    else:
        deslocamento = 0.0

    # Um único fluxo polifônico: nota mais aguda vira melodia e a mais
    # grave vira baixo (notas do meio se perdem — declarado em aviso).
    por_voz = {voz: [] for voz in VOZES}
    if len(lista_fluxos) == 1:
        notas = lista_fluxos[0]['notas_batidas']
        polifonico = any(notas[i][0] < notas[i - 1][0] + notas[i - 1][1]
                         - 0.001 for i in range(1, len(notas)))
        if polifonico:
            avisos.append('MIDI de trilha única polifônico: melodia = '
                          'nota mais aguda e baixo = mais grave de cada '
                          'tempo; notas internas não foram aproveitadas.')
            por_voz['s'] = [{'notas_batidas': notas, 'extremo': 'max'}]
            por_voz['b'] = [{'notas_batidas': notas, 'extremo': 'min'}]
        else:
            por_voz['s'] = lista_fluxos
    else:
        por_voz = atribuir_vozes(lista_fluxos)

    total = fim_geral - deslocamento
    if anacruse:
        n_compassos = 1 + max(
            0, int((total - anacruse - 0.001) // esperado) + 1) \
            if total > anacruse + 0.001 else 1
    else:
        n_compassos = max(1, int((total - 0.001) // esperado) + 1)

    def limites(idx):
        if anacruse:
            if idx == 0:
                return 0.0, anacruse
            ini = anacruse + (idx - 1) * esperado
            return ini, ini + esperado
        return idx * esperado, (idx + 1) * esperado

    secoes_por_idx = {}
    for tick, secao in marcadores:
        ponto = para_batidas(tick) - deslocamento
        for idx in range(n_compassos):
            ini, fim_c = limites(idx)
            if ini - 0.001 <= ponto < fim_c:
                secoes_por_idx.setdefault(idx, secao)
                break

    compassos_brutos = []
    secao_atual = 'estrofe'
    for idx in range(n_compassos):
        if idx in secoes_por_idx:
            secao_atual = secoes_por_idx[idx]
        ini, fim_c = limites(idx)
        # No último compasso, preenche só até o fim real da música,
        # para a validação enxergar final incompleto/complementar.
        teto = min(fim_c, total) if idx == n_compassos - 1 else fim_c
        compasso_dict = {'secao': secao_atual}
        for voz in VOZES:
            segmentos = []
            for fluxo in por_voz[voz]:
                for inicio, dur, midi in fluxo['notas_batidas']:
                    ini_n = inicio - deslocamento
                    fim_n = ini_n + dur
                    if fim_n <= ini + 0.001 or ini_n >= fim_c - 0.001:
                        continue
                    seg_ini = max(ini_n, ini)
                    seg_fim = min(fim_n, fim_c)
                    if seg_fim - seg_ini > 0.001:
                        segmentos.append((seg_ini - ini,
                                          seg_fim - seg_ini, [midi],
                                          fluxo.get('extremo')))
            compasso_dict[voz] = _segmentos_midi_para_voz(
                segmentos, voz, teto - ini, avisos)
        compassos_brutos.append(compasso_dict)

    compassos = []
    for i, bruto in enumerate(compassos_brutos):
        item = {'n': i if anacruse else i + 1,
                'secao': bruto.get('secao', 'estrofe')}
        for voz in VOZES:
            item[voz] = bruto.get(voz) or []
        compassos.append(item)
    tonalidade, armadura = tonalidade_de_quintas(quintas, modo)
    return montar_score(numero, andamento, compasso, tonalidade, armadura,
                        anacruse, compassos, fonte,
                        letra_blocos=letra_blocos, avisos_extra=avisos)


def _segmentos_midi_para_voz(segmentos, voz, largura, avisos):
    """Fatias de notas (possivelmente sobrepostas) -> [midi, dur]
    sequencial preenchendo pausas até `largura` (no MIDI, silêncio
    entre notas é pausa de verdade)."""
    if not segmentos:
        return []
    segmentos = sanear_eventos(
        [(o, d, m) for o, d, m, _e in segmentos], avisos)
    pontos = sorted({0.0, largura}
                    | {round(o, 4) for o, _d, _m in segmentos}
                    | {round(o + d, 4) for o, d, _m in segmentos
                       if o + d <= largura + 0.001})
    notas = []
    for ini, fim in zip(pontos, pontos[1:]):
        if fim - ini <= 0.001 or ini >= largura - 0.001:
            continue
        fim = min(fim, largura)
        ativos = [m[0] for o, d, m in segmentos
                  if o <= ini + 0.001 and o + d >= fim - 0.001 and m[0]]
        if ativos:
            midi = max(ativos) if voz in ('s', 'a') else min(ativos)
        else:
            midi = 0
        if notas and notas[-1][0] == midi:
            notas[-1][1] = numero_limpo(notas[-1][1] + fim - ini)
        else:
            notas.append([int(midi), numero_limpo(fim - ini)])
    return notas


# ------------------------------------------------------------------
# .ebapp: leitura somente leitura e escrita (formato do gerador
# existente: Details + EbAppMeta + EbDados, JSON fatiado)
# ------------------------------------------------------------------

def put_json(cur, chave, obj):
    text = json.dumps(obj, ensure_ascii=False)
    partes = [text[i:i + TAMANHO_PARTE]
              for i in range(0, len(text), TAMANHO_PARTE)] or ['']
    for i, parte in enumerate(partes):
        cur.execute('INSERT INTO EbDados (chave, parte, dados) '
                    'VALUES (?, ?, ?)', (chave, i, parte))


def ler_chave_ebapp(caminho, chave):
    """JSON de uma chave do .ebapp, abrindo somente leitura."""
    con = sqlite3.connect(f'file:{caminho}?mode=ro', uri=True)
    try:
        linhas = con.execute(
            'SELECT dados FROM EbDados WHERE chave = ? ORDER BY parte',
            (chave,)).fetchall()
    except sqlite3.Error as exc:
        raise ErroClaro(f'Não consegui ler {os.path.basename(caminho)} '
                        f'como módulo .ebapp ({exc}).') from exc
    finally:
        con.close()
    if not linhas:
        return None
    try:
        return json.loads(''.join(linha[0] for linha in linhas))
    except (json.JSONDecodeError, TypeError):
        return None


def chaves_ebapp(caminho):
    con = sqlite3.connect(f'file:{caminho}?mode=ro', uri=True)
    try:
        return {linha[0] for linha in con.execute(
            'SELECT DISTINCT chave FROM EbDados')}
    except sqlite3.Error as exc:
        raise ErroClaro(f'Não consegui ler {os.path.basename(caminho)} '
                        f'como módulo .ebapp ({exc}).') from exc
    finally:
        con.close()


def assinatura_arquivo(caminho):
    try:
        st = os.stat(caminho)
        return f'{os.path.abspath(caminho)}|{st.st_size}|{int(st.st_mtime)}'
    except OSError:
        return os.path.abspath(caminho)


# ------------------------------------------------------------------
# Checkpoint JSON retomável (scores já prontos; pendentes tentam de
# novo na próxima execução). Contém música gerada: fica ao lado da
# saída, fora do repositório, como o próprio .ebapp.
# ------------------------------------------------------------------

class Checkpoint:
    def __init__(self, caminho, refazer=False):
        self.caminho = caminho
        self.refazer = refazer
        self.dados = {'versao': 1, 'concluidos': {}, 'pendentes': {}}
        if caminho and not refazer and os.path.exists(caminho):
            try:
                with open(caminho, encoding='utf-8') as fh:
                    lido = json.load(fh)
                if isinstance(lido, dict) and 'concluidos' in lido:
                    self.dados = lido
            except (OSError, json.JSONDecodeError):
                print(f'Aviso: checkpoint {caminho} ilegível; '
                      'começando do zero.', file=sys.stderr)

    def reaproveitar(self, numero, assinatura):
        if self.refazer:
            return None
        item = self.dados.get('concluidos', {}).get(str(numero))
        if item and item.get('assinatura') == assinatura \
                and isinstance(item.get('score'), dict):
            return item['score']
        return None

    def registrar(self, numero, assinatura, score):
        self.dados.setdefault('concluidos', {})[str(numero)] = {
            'assinatura': assinatura, 'score': score}
        self.dados.get('pendentes', {}).pop(str(numero), None)
        self.salvar()

    def registrar_pendente(self, numero, motivo):
        self.dados.setdefault('pendentes', {})[str(numero)] = motivo
        self.salvar()

    def salvar(self):
        if not self.caminho:
            return
        self.dados['atualizadoEm'] = agora_iso()
        pasta = os.path.dirname(os.path.abspath(self.caminho))
        os.makedirs(pasta, exist_ok=True)
        tmp = self.caminho + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as fh:
            json.dump(self.dados, fh, ensure_ascii=False)
        os.replace(tmp, self.caminho)


# ------------------------------------------------------------------
# Fontes: pasta MusicXML/MIDI, imagens do PDF+mapa e do .ebapp
# ------------------------------------------------------------------

_EXT_PRIORIDADE = {'.musicxml': 0, '.mxl': 1, '.xml': 2,
                   '.mid': 3, '.midi': 3}


def numero_do_nome_arquivo(nome):
    base = os.path.splitext(os.path.basename(nome))[0]
    m = re.search(r'(?:musica|hino|harpa)[-_ ]?0*(\d{1,3})(?!\d)',
                  base, re.I)
    if m:
        return int(m.group(1))
    m = re.fullmatch(r'0*(\d{1,3})', base)
    if m:
        return int(m.group(1))
    m = re.search(r'[-_ ]0*(\d{1,3})$', base)
    if m:
        return int(m.group(1))
    return None


def descobrir_arquivos_musica(pasta):
    """{numero: caminho} + avisos. Duplicado: vale a extensão de
    maior prioridade (.musicxml > .mxl > .xml > .mid)."""
    if not os.path.isdir(pasta):
        raise ErroClaro(f'Pasta --musicxml-dir não encontrada: {pasta}')
    achados = {}
    avisos = []
    for raiz_dir, _dirs, arquivos in os.walk(pasta):
        for nome in sorted(arquivos):
            ext = os.path.splitext(nome)[1].lower()
            if ext not in _EXT_PRIORIDADE:
                continue
            caminho = os.path.join(raiz_dir, nome)
            numero = numero_do_nome_arquivo(nome)
            if numero is None or not 1 <= numero <= 640:
                avisos.append(f'Arquivo ignorado (sem número de hino '
                              f'no nome): {nome}')
                continue
            atual = achados.get(numero)
            if atual is None:
                achados[numero] = caminho
            else:
                ext_atual = os.path.splitext(atual)[1].lower()
                if _EXT_PRIORIDADE[ext] < _EXT_PRIORIDADE[ext_atual]:
                    avisos.append(
                        f'Hino {numero}: dois arquivos '
                        f'({os.path.basename(atual)} e {nome}); usado '
                        f'{nome}.')
                    achados[numero] = caminho
                else:
                    avisos.append(
                        f'Hino {numero}: dois arquivos '
                        f'({os.path.basename(atual)} e {nome}); usado '
                        f'{os.path.basename(atual)}.')
    return achados, avisos


def converter_arquivo_musica(caminho, numero, fonte, letra_blocos):
    ext = os.path.splitext(caminho)[1].lower()
    if ext in ('.mid', '.midi'):
        return parse_midi(caminho, numero, fonte, letra_blocos)
    return parse_musicxml(caminho, numero, fonte, letra_blocos)


def imagens_do_pdf(pdf, mapa_hinos, numero, dpi, tmpdir):
    """Renderiza a(s) página(s) do hino a `dpi` e recorta a faixa
    y0–y1 do mapa (Pillow se houver; senão página inteira, declarado
    no aviso devolvido)."""
    partes = (mapa_hinos.get(str(numero)) or {}).get('partes') or []
    if not partes:
        return [], 'sem partitura no mapa do PDF'
    if not shutil.which('pdftoppm'):
        raise ErroClaro('pdftoppm não encontrado (pacote poppler-utils); '
                        'sem ele não dá para renderizar o PDF. '
                        'Alternativa: --engine musicxml-dir.')
    try:
        from PIL import Image
    except ImportError:
        Image = None
    imagens = []
    aviso = None
    for i, parte in enumerate(partes):
        pagina = int(parte['pagina'])
        prefixo = os.path.join(tmpdir, f'h{numero:03d}-p{pagina}-{i}')
        proc = subprocess.run(
            ['pdftoppm', '-png', '-gray', '-r', str(dpi),
             '-f', str(pagina), '-l', str(pagina), pdf, prefixo],
            capture_output=True, text=True)
        gerados = sorted(f for f in os.listdir(tmpdir)
                         if f.startswith(os.path.basename(prefixo)))
        if proc.returncode != 0 or not gerados:
            return [], f'falha ao renderizar a página {pagina} do PDF'
        caminho = os.path.join(tmpdir, gerados[0])
        if Image is not None:
            with Image.open(caminho) as img:
                largura, altura = img.size
                topo = max(0, int(altura * float(parte.get('y0', 0))))
                base = min(altura, int(altura * float(parte.get('y1', 1))))
                recorte = os.path.join(
                    tmpdir, f'h{numero:03d}-parte{i}.png')
                img.crop((0, topo, largura, base)).save(recorte)
                caminho = recorte
        else:
            aviso = ('Pillow ausente: página inteira enviada ao motor '
                     'OMR, sem recorte da faixa do hino.')
        imagens.append(caminho)
    return imagens, aviso


def imagens_do_ebapp(caminho_ebapp, numero, tmpdir):
    dados = ler_chave_ebapp(caminho_ebapp, f'partitura-{numero:03d}')
    if not dados or not dados.get('imagens'):
        return [], 'sem partitura neste módulo (partitura-NNN ausente)'
    imagens = []
    for i, imagem in enumerate(dados['imagens']):
        bruto = imagem.get('dados') if isinstance(imagem, dict) else None
        if not bruto:
            continue
        ext = '.jpg'
        if isinstance(bruto, str) and bruto.startswith('data:'):
            cabecalho, _, payload = bruto.partition(',')
            if 'png' in cabecalho:
                ext = '.png'
            bruto = payload
        try:
            conteudo = base64.b64decode(bruto)
        except (ValueError, TypeError):
            continue
        caminho = os.path.join(tmpdir, f'h{numero:03d}-parte{i}{ext}')
        with open(caminho, 'wb') as fh:
            fh.write(conteudo)
        imagens.append(caminho)
    if not imagens:
        return [], 'partitura-NNN sem imagem decodificável'
    return imagens, None


# ------------------------------------------------------------------
# Motores OMR externos (homr/oemer): detectar, nunca inventar
# ------------------------------------------------------------------

def detectar_motor(nome):
    """Prefixo de comando do motor, ou None se ausente."""
    executavel = shutil.which(nome)
    if executavel:
        return [executavel]
    if importlib.util.find_spec(nome) is not None:
        return [sys.executable, '-m', nome]
    return None


def rodar_omr(nome, comando, imagem, tmpdir, timeout):
    """Roda o motor numa imagem e devolve o MusicXML/MIDI gerado.
    Convenções usuais: homr <imagem> (escreve ao lado/no cwd) e
    oemer -o <pasta> <imagem>. Se nada for gerado, erro claro —
    o hino fica pendente, sem nota inventada."""
    saida_dir = tempfile.mkdtemp(prefix='omr-', dir=tmpdir)
    copia = os.path.join(saida_dir, os.path.basename(imagem))
    shutil.copyfile(imagem, copia)
    if nome == 'oemer':
        argv = comando + ['-o', saida_dir, copia]
    else:
        argv = comando + [copia]
    try:
        proc = subprocess.run(argv, cwd=saida_dir, capture_output=True,
                              text=True, timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        raise ErroClaro(f'motor {nome} passou de {timeout}s nesta '
                        'imagem') from exc
    except OSError as exc:
        raise ErroClaro(f'não consegui executar o motor {nome} '
                        f'({exc})') from exc
    gerados = []
    for raiz_dir, _dirs, arquivos in os.walk(saida_dir):
        for nome_arq in arquivos:
            if os.path.splitext(nome_arq)[1].lower() in _EXT_PRIORIDADE:
                gerados.append(os.path.join(raiz_dir, nome_arq))
    if not gerados:
        detalhe = (proc.stderr or proc.stdout or '').strip().splitlines()
        extra = f' Saída do motor: {detalhe[-1][:200]}' if detalhe else ''
        raise ErroClaro(f'motor {nome} não gerou MusicXML/MIDI para '
                        f'esta imagem (código {proc.returncode}).{extra}')
    gerados.sort(key=lambda c: _EXT_PRIORIDADE[
        os.path.splitext(c)[1].lower()])
    return gerados[0]


def fundir_scores(parciais, numero, fonte, letra_blocos):
    """Várias imagens/sistemas do mesmo hino -> um score: compassos
    concatenados e renumerados (anacruse só do primeiro)."""
    if len(parciais) == 1:
        return parciais[0]
    primeiro = parciais[0]
    compassos = []
    avisos = []
    for parcial in parciais:
        if parcial['compasso'] != primeiro['compasso'] \
                or parcial['tonalidade'] != primeiro['tonalidade']:
            avisos.append('Sistemas com compasso/tonalidade diferentes '
                          'na leitura OMR; valem os do primeiro sistema.')
        avisos.extend(parcial['validacao']['avisos'])
        for compasso in parcial['compassos']:
            item = {'secao': compasso.get('secao', 'estrofe')}
            if compasso.get('acorde'):
                item['acorde'] = compasso['acorde']
            for voz in VOZES:
                item[voz] = compasso.get(voz) or []
            compassos.append(item)
    anacruse = primeiro['anacruseBatidas']
    for i, compasso in enumerate(compassos):
        compasso_novo = {'n': i if anacruse else i + 1}
        compasso_novo.update(compasso)
        compassos[i] = compasso_novo
    return montar_score(numero, primeiro['andamento'],
                        primeiro['compasso'], primeiro['tonalidade'],
                        primeiro['armadura'], anacruse, compassos, fonte,
                        letra_blocos=letra_blocos, avisos_extra=avisos)


# ------------------------------------------------------------------
# Escrita do módulo (novo ou injetado numa cópia)
# ------------------------------------------------------------------

def escrever_modulo(destino, injetar_em, scores, manifesto, indice):
    pasta = os.path.dirname(os.path.abspath(destino))
    os.makedirs(pasta, exist_ok=True)
    fd, tmp = tempfile.mkstemp(prefix='.harpa-musica-', suffix='.ebapp',
                               dir=pasta)
    os.close(fd)
    try:
        if injetar_em:
            shutil.copyfile(injetar_em, tmp)
            con = sqlite3.connect(tmp)
            cur = con.cursor()
            # Só as chaves da música são substituídas; letra, partitura,
            # índice e busca do módulo original ficam intactos na cópia.
            cur.execute("DELETE FROM EbDados WHERE chave = 'indice-musica' "
                        "OR chave LIKE 'musica-%'")
            antigo = ler_chave_ebapp(injetar_em, 'manifesto') or {}
            if not isinstance(antigo, dict):
                antigo = {'manifestoAnterior': antigo}
            antigo['musica'] = manifesto
            manifesto_final = antigo
            cur.execute("DELETE FROM EbDados WHERE chave = 'manifesto'")
            put_json(cur, 'manifesto', manifesto_final)
            put_json(cur, 'indice-musica', indice)
            for numero in sorted(scores):
                put_json(cur, f'musica-{numero:03d}', scores[numero])
            for chave, valor in (('versao_esquema', str(VERSAO_ESQUEMA)),
                                 ('musica_versao_esquema',
                                  str(VERSAO_ESQUEMA))):
                cur.execute('DELETE FROM EbAppMeta WHERE chave = ?',
                            (chave,))
                cur.execute('INSERT INTO EbAppMeta VALUES (?, ?)',
                            (chave, valor))
            try:
                cur.execute("UPDATE Details SET version = '2.0'")
            except sqlite3.Error:
                pass
            con.commit()
            con.close()
        else:
            os.remove(tmp)
            con = sqlite3.connect(tmp)
            cur = con.cursor()
            cur.execute("""CREATE TABLE Details (title TEXT,
              description TEXT, abbreviation TEXT, information TEXT,
              version TEXT, publishDate TEXT, year TEXT, author TEXT,
              publisher TEXT, language TEXT, strongs INTEGER,
              rightToLeft INTEGER)""")
            cur.execute('CREATE TABLE EbAppMeta (chave TEXT, valor TEXT)')
            cur.execute('CREATE TABLE EbDados (chave TEXT, '
                        'parte INTEGER, dados TEXT)')
            hoje = datetime.date.today()
            cur.execute(
                'INSERT INTO Details VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '
                '?, ?, ?)',
                ('Harpa Cristã — Música',
                 'Notas pré-computadas dos hinos (esquema v2 por '
                 'compasso), para tocar offline no aparelho.',
                 'HarpaMusica',
                 'Módulo complementar gerado por '
                 'scripts/build-harpa-musica.py dos arquivos do Fabio.',
                 '1.0', hoje.isoformat(), str(hoje.year), 'Go Bible',
                 'Go Bible', 'pt', 0, 0))
            for chave, valor in (
                    ('tipo', 'aplicacao'), ('id', 'HarpaMusica'),
                    ('versao_esquema', str(VERSAO_ESQUEMA)),
                    ('aplicacao_destino',
                     'Menu principal → Harpa Cristã (aba Partitura)')):
                cur.execute('INSERT INTO EbAppMeta VALUES (?, ?)',
                            (chave, valor))
            put_json(cur, 'manifesto', manifesto)
            put_json(cur, 'indice-musica', indice)
            for numero in sorted(scores):
                put_json(cur, f'musica-{numero:03d}', scores[numero])
            con.commit()
            con.close()
        os.replace(tmp, destino)
    except BaseException:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise


# ------------------------------------------------------------------
# Programa principal
# ------------------------------------------------------------------

def main(argv=None):
    ap = argparse.ArgumentParser(
        description='Gera HarpaMusica.ebapp (musica-NNN, esquema v2) '
                    'sem conteúdo da Harpa no repositório.')
    ap.add_argument('--pdf', help='PDF de partituras escaneadas')
    ap.add_argument('--mapa', help='JSON de páginas/faixas por hino '
                                   '(mesmo formato de '
                                   'build-harpa-crista.py)')
    ap.add_argument('--harpa-ebapp',
                    help='HarpaCrista.ebapp já pronto (somente leitura)')
    ap.add_argument('--musicxml-dir',
                    help='pasta com .musicxml/.xml/.mxl/.mid por hino')
    ap.add_argument('--saida', help='HarpaMusica.ebapp de saída')
    ap.add_argument('--injetar-em',
                    help='HarpaCrista.ebapp para gerar cópia v2 '
                         'unificada (original intacto)')
    ap.add_argument('--engine', default='auto',
                    choices=('auto', 'homr', 'oemer', 'musicxml-dir'),
                    help='motor de leitura (padrão: auto)')
    ap.add_argument('--dpi', type=int, default=300,
                    help='resolução ao renderizar o PDF (padrão: 300)')
    ap.add_argument('--hinos', default='1-216',
                    help='faixas/listas, ex.: 1-216 ou 1-10,15 '
                         '(padrão: 1-216)')
    ap.add_argument('--checkpoint',
                    help='JSON de retomada (padrão: ao lado da saída)')
    ap.add_argument('--refazer', action='store_true',
                    help='ignora o checkpoint e relê todos os hinos')
    ap.add_argument('--fonte',
                    help='texto de fonte gravado no manifesto '
                         '(declare a origem real dos arquivos)')
    ap.add_argument('--licenca',
                    help='texto de licença/uso gravado no manifesto')
    ap.add_argument('--timeout-omr', type=int, default=600,
                    help='segundos por imagem no motor OMR '
                         '(padrão: 600)')
    args = ap.parse_args(argv)

    try:
        return executar(args)
    except ErroClaro as exc:
        print(f'Erro: {exc}', file=sys.stderr)
        return 2


def executar(args):
    hinos = parse_hinos(args.hinos)
    if bool(args.pdf) != bool(args.mapa):
        raise ErroClaro('--pdf e --mapa andam juntos: informe os dois '
                        '(PDF de partituras + JSON de páginas/faixas).')
    if not args.pdf and not args.harpa_ebapp and not args.musicxml_dir:
        raise ErroClaro('Informe uma fonte: --pdf + --mapa, '
                        '--harpa-ebapp e/ou --musicxml-dir.')
    if not args.saida and not args.injetar_em:
        raise ErroClaro('Informe a saída: --saida HarpaMusica.ebapp ou '
                        '--injetar-em HarpaCrista.ebapp.')
    for rotulo, caminho in (('--pdf', args.pdf), ('--mapa', args.mapa),
                            ('--harpa-ebapp', args.harpa_ebapp),
                            ('--injetar-em', args.injetar_em)):
        if caminho and not os.path.exists(caminho):
            raise ErroClaro(f'Arquivo de {rotulo} não encontrado: '
                            f'{caminho}')

    destino = args.saida
    if not destino:
        base, ext = os.path.splitext(args.injetar_em)
        destino = f'{base}-v2{ext or ".ebapp"}'
    protegidos = {os.path.abspath(c) for c in
                  (args.pdf, args.mapa, args.harpa_ebapp,
                   args.injetar_em) if c}
    if os.path.abspath(destino) in protegidos:
        raise ErroClaro('A saída não pode ser um dos arquivos de '
                        'entrada: os originais são somente leitura. '
                        'Escolha outro --saida.')

    # Resolução do motor.
    engine = args.engine
    comando_motor = None
    if engine == 'musicxml-dir' and not args.musicxml_dir:
        raise ErroClaro('--engine musicxml-dir exige --musicxml-dir '
                        'PASTA com os arquivos .musicxml/.mxl/.mid.')
    if engine in ('homr', 'oemer'):
        if not args.pdf and not args.harpa_ebapp:
            raise ErroClaro(f'--engine {engine} lê imagens de partitura: '
                            'informe --pdf + --mapa ou --harpa-ebapp. '
                            'Para arquivos já convertidos, use '
                            '--engine musicxml-dir.')
        comando_motor = detectar_motor(engine)
        if comando_motor is None:
            raise ErroClaro(
                f'Motor OMR "{engine}" não encontrado neste ambiente '
                f'(nem executável "{engine}" no PATH, nem módulo '
                f'Python "{engine}"). Instale o {engine} ou use '
                '--engine musicxml-dir com arquivos já convertidos. '
                'Nenhuma nota foi inventada.')
    elif engine == 'auto':
        if args.musicxml_dir:
            engine = 'musicxml-dir'
        else:
            for candidato in ('homr', 'oemer'):
                comando_motor = detectar_motor(candidato)
                if comando_motor:
                    engine = candidato
                    break
            else:
                engine = 'nenhum'

    mapa_hinos = {}
    if args.mapa:
        with open(args.mapa, encoding='utf-8') as fh:
            mapa_hinos = (json.load(fh) or {}).get('hinos', {})

    arquivos_musica = {}
    avisos_gerais = []
    if args.musicxml_dir:
        arquivos_musica, avisos_gerais = descobrir_arquivos_musica(
            args.musicxml_dir)
        for aviso in avisos_gerais:
            print(f'Aviso: {aviso}', file=sys.stderr)

    # Letra para a checagem de sílabas: do --harpa-ebapp, ou do módulo
    # que vai receber a injeção (sempre somente leitura).
    fonte_letra = args.harpa_ebapp or args.injetar_em

    def letra_blocos(numero):
        if not fonte_letra:
            return None
        dados = ler_chave_ebapp(fonte_letra, f'letra-{numero:03d}')
        if isinstance(dados, dict):
            return dados.get('blocos')
        return None

    if args.fonte:
        fonte_manifesto = args.fonte
    elif engine == 'musicxml-dir':
        fonte_manifesto = ('Arquivos MusicXML/MIDI fornecidos pelo '
                           f'usuário (pasta '
                           f'{os.path.basename(os.path.abspath(args.musicxml_dir))}), '
                           'convertidos localmente pelo '
                           'build-harpa-musica.py.')
    elif engine in ('homr', 'oemer'):
        fonte_manifesto = (f'Leitura OMR local com {engine} das '
                           'imagens de partitura fornecidas pelo '
                           f'usuário (PDF a {args.dpi} DPI ou módulo '
                           'HarpaCrista.ebapp).')
    else:
        fonte_manifesto = ('Nenhum motor OMR disponível neste ambiente; '
                           'hinos declarados pendentes, sem notas '
                           'inventadas.')
    licenca = args.licenca or (
        'Uso pessoal no aparelho do usuário; conteúdo musical gerado '
        'dos arquivos dele — não redistribuir.')

    checkpoint_caminho = args.checkpoint or (destino + '.checkpoint.json')
    checkpoint = Checkpoint(checkpoint_caminho, refazer=args.refazer)

    scores = {}
    pendentes = {}
    reaproveitados = 0
    with tempfile.TemporaryDirectory(prefix='harpa-musica-') as tmpdir:
        for posicao, numero in enumerate(hinos, 1):
            rotulo = f'[{posicao}/{len(hinos)}] hino {numero:03d}'
            assinatura, produzir = _preparar_hino(
                args, engine, comando_motor, numero, mapa_hinos,
                arquivos_musica, letra_blocos(numero), tmpdir)
            if produzir is None:
                pendentes[numero] = assinatura  # assinatura = motivo
                checkpoint.registrar_pendente(numero, assinatura)
                print(f'{rotulo}: pendente — {assinatura}')
                continue
            pronto = checkpoint.reaproveitar(numero, assinatura)
            if pronto is not None:
                scores[numero] = pronto
                reaproveitados += 1
                print(f'{rotulo}: reaproveitado do checkpoint '
                      f'({pronto["validacao"]["status"]})')
                continue
            try:
                score = produzir()
            except ErroClaro as exc:
                pendentes[numero] = str(exc)
                checkpoint.registrar_pendente(numero, str(exc))
                print(f'{rotulo}: pendente — {exc}')
                continue
            scores[numero] = score
            checkpoint.registrar(numero, assinatura, score)
            validacao = score['validacao']
            print(f'{rotulo}: {validacao["status"]} '
                  f'({validacao["compassosTotal"]} compassos, '
                  f'{len(validacao["avisos"])} aviso(s))')

    hinos_ok = sorted(n for n, s in scores.items()
                      if s['validacao']['status'] == 'ok')
    hinos_avisos = sorted(n for n, s in scores.items()
                          if s['validacao']['status'] != 'ok')
    hinos_pendentes = sorted(pendentes)
    manifesto = {
        'modulo': 'HarpaMusica' if not args.injetar_em else 'HarpaCrista',
        'conteudo': 'Notas dos hinos no esquema v2 por compasso '
                    '(chaves musica-NNN), para tocar offline.',
        'esquema': VERSAO_ESQUEMA,
        'engine': engine,
        'fonte': fonte_manifesto,
        'licenca': licenca,
        'geradoEm': agora_iso(),
        'dpi': args.dpi if args.pdf else None,
        'hinosSolicitados': resumo_faixas(hinos),
        'hinosOk': hinos_ok,
        'hinosComAvisos': hinos_avisos,
        'hinosPendentes': hinos_pendentes,
        'detalhesPendentes': {str(n): pendentes[n]
                              for n in hinos_pendentes},
        'avisosGerais': avisos_gerais,
        'cobertura': {
            'solicitados': len(hinos),
            'comMusica': len(scores),
            'ok': len(hinos_ok),
            'comAvisos': len(hinos_avisos),
            'pendentes': len(hinos_pendentes),
        },
        'validacao': 'Validação matemática automática do H1 (soma de '
                     'batidas por compasso, escala/saltos, sílabas da '
                     '1.ª estrofe quando há letra, cifra × baixo). '
                     'Aviso não é erro confirmado: confira no aparelho.',
    }
    indice = {
        'hinos': [{
            'n': numero,
            'temMusica': numero in scores,
            'status': (scores[numero]['validacao']['status']
                       if numero in scores else 'pendente'),
            'compassos': (scores[numero]['validacao']['compassosTotal']
                          if numero in scores else 0),
            'andamento': scores[numero]['andamento']
            if numero in scores else None,
            'compasso': scores[numero]['compasso']
            if numero in scores else None,
            'tonalidade': scores[numero]['tonalidade']
            if numero in scores else None,
        } for numero in hinos],
        'cobertura': manifesto['cobertura'],
    }
    escrever_modulo(destino, args.injetar_em, scores, manifesto, indice)
    print(json.dumps(manifesto['cobertura'], ensure_ascii=False))
    if reaproveitados:
        print(f'{reaproveitados} hino(s) reaproveitado(s) do '
              f'checkpoint {checkpoint_caminho}')
    print(f'saida {destino} {os.path.getsize(destino)} bytes')
    if hinos_pendentes:
        print(f'Atenção: {len(hinos_pendentes)} hino(s) pendente(s) '
              f'({resumo_faixas(hinos_pendentes)}) — motivos no '
              'manifesto do módulo.', file=sys.stderr)
    return 0


def _preparar_hino(args, engine, comando_motor, numero, mapa_hinos,
                   arquivos_musica, blocos_letra, tmpdir):
    """(assinatura, função que produz o score) ou (motivo, None)
    quando o hino já nasce pendente."""
    if engine == 'musicxml-dir':
        caminho = arquivos_musica.get(numero)
        if not caminho:
            return ('sem arquivo MusicXML/MIDI deste hino na pasta '
                    '--musicxml-dir', None)
        fonte = ('Arquivo MusicXML/MIDI fornecido pelo usuário '
                 f'({os.path.basename(caminho)}), convertido para o '
                 'esquema v2.')
        return assinatura_arquivo(caminho), lambda: converter_arquivo_musica(
            caminho, numero, fonte, blocos_letra)

    # Daqui em diante a fonte é imagem de partitura.
    if args.harpa_ebapp:
        imagens, motivo = imagens_do_ebapp(args.harpa_ebapp, numero,
                                           tmpdir)
        assinatura_base = assinatura_arquivo(args.harpa_ebapp)
    else:
        imagens, motivo = imagens_do_pdf(args.pdf, mapa_hinos, numero,
                                         args.dpi, tmpdir)
        assinatura_base = (assinatura_arquivo(args.pdf) + '|'
                           + assinatura_arquivo(args.mapa)
                           + f'|dpi={args.dpi}')
    if not imagens:
        return motivo, None
    if engine == 'nenhum':
        return ('partitura presente, mas nenhum motor OMR (homr/oemer) '
                'foi encontrado neste ambiente; instale um deles ou '
                'use --engine musicxml-dir com arquivos já '
                'convertidos', None)
    fonte = (f'Leitura OMR local com {engine} da imagem da partitura '
             'fornecida pelo usuário.')

    def produzir():
        parciais = []
        for imagem in imagens:
            gerado = rodar_omr(engine, comando_motor, imagem, tmpdir,
                               args.timeout_omr)
            parciais.append(converter_arquivo_musica(
                gerado, numero, fonte, blocos_letra))
        score = fundir_scores(parciais, numero, fonte, blocos_letra)
        if motivo:  # aviso de recorte ausente etc.
            score['validacao']['avisos'].append(motivo)
            score['validacao']['status'] = 'avisos'
        return score

    return f'{assinatura_base}|engine={engine}', produzir


if __name__ == '__main__':
    sys.exit(main())
