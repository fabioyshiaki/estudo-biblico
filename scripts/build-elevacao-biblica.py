#!/usr/bin/env python3
"""Gera ElevacaoBiblica.ebapp (Itens 34+35 e 41 — Viagem e Alcance /
Campo de Visão).

Grade compacta de elevação REAL da região bíblica (lat 29,3–33,6;
lng 34,2–36,6; passo 0,01° ≈ 1,1 km), amostrada dos tiles Terrarium
(AWS Open Data, fonte SRTM/NASA) no zoom 9. Nada de elevação
inventada: célula sem dado vira null e a tela declara. Lugares são
coordenadas de sítios identificados (identificação debatida marcada);
passagens são referências — o texto vem da versão escolhida.

Uso: python3 scripts/build-elevacao-biblica.py [saida.ebapp]
"""
import io, json, math, os, sqlite3, sys, urllib.request
from PIL import Image

LAT_MIN, LAT_MAX = 29.3, 33.6
LNG_MIN, LNG_MAX = 34.2, 36.6
STEP = 0.01
ZOOM = 9

# id, nome, lat, lng, certeza ('identificado'|'debatido'), passagens
LUGARES = [
    ('nazare', 'Nazaré', 32.702, 35.298, 'identificado', [[42, 2, 39], [42, 4, 16]]),
    ('belem', 'Belém', 31.705, 35.202, 'identificado', [[40, 2, 1], [42, 2, 4]]),
    ('jerusalem', 'Jerusalém', 31.778, 35.235, 'identificado', [[42, 2, 22], [44, 1, 8]]),
    ('jerico', 'Jericó', 31.871, 35.444, 'identificado', [[6, 6, 1], [42, 19, 1]]),
    ('samaria', 'Samaria (Sebaste)', 32.276, 35.190, 'identificado', [[11, 16, 24], [43, 4, 4]]),
    ('siquem', 'Siquém', 32.213, 35.281, 'identificado', [[1, 12, 6], [43, 4, 5]]),
    ('hebron', 'Hebrom', 31.532, 35.099, 'identificado', [[1, 23, 2], [10, 5, 1]]),
    ('berseba', 'Berseba', 31.244, 34.793, 'identificado', [[1, 21, 31], [11, 19, 3]]),
    ('gaza', 'Gaza', 31.501, 34.467, 'identificado', [[7, 16, 1], [44, 8, 26]]),
    ('jope', 'Jope', 32.055, 34.752, 'identificado', [[32, 1, 3], [44, 9, 36]]),
    ('cesareia', 'Cesareia Marítima', 32.500, 34.892, 'identificado', [[44, 10, 1], [44, 23, 23]]),
    ('tiro', 'Tiro', 33.270, 35.204, 'identificado', [[26, 27, 3], [44, 21, 3]]),
    ('sidom', 'Sidom', 33.561, 35.372, 'identificado', [[11, 17, 9], [44, 27, 3]]),
    ('damasco', 'Damasco', 33.513, 36.292, 'identificado', [[11, 15, 18], [44, 9, 2]]),
    ('cafarnaum', 'Cafarnaum', 32.881, 35.575, 'identificado', [[40, 4, 13], [41, 1, 21]]),
    ('tiberiades', 'Tiberíades', 32.795, 35.531, 'identificado', [[43, 6, 1]]),
    ('megido', 'Megido', 32.585, 35.184, 'identificado', [[7, 5, 19], [12, 23, 29]]),
    ('hazor', 'Hazor', 33.017, 35.568, 'identificado', [[6, 11, 10], [7, 4, 2]]),
    ('laquis', 'Laquis', 31.565, 34.851, 'identificado', [[12, 18, 14], [24, 34, 7]]),
    ('ai', 'Ai (et-Tell)', 31.917, 35.261, 'debatido', [[6, 7, 2], [6, 8, 1]]),
    ('betel', 'Betel', 31.926, 35.222, 'identificado', [[1, 28, 19], [7, 20, 18]]),
    ('silo', 'Siló', 32.056, 35.289, 'identificado', [[9, 1, 3], [24, 7, 12]]),
    ('dota', 'Dotã', 32.412, 35.241, 'identificado', [[1, 37, 17], [12, 6, 13]]),
    ('jezreel', 'Jezreel', 32.559, 35.328, 'identificado', [[11, 21, 1], [12, 9, 30]]),
    ('betsaida', 'Betsaida', 32.911, 35.630, 'debatido', [[41, 8, 22], [42, 9, 10]]),
    ('corazim', 'Corazim', 32.911, 35.565, 'identificado', [[40, 11, 21]]),
    ('magdala', 'Magdala', 32.826, 35.513, 'identificado', [[42, 8, 2]]),
    ('cana', 'Caná (Khirbet Qana)', 32.746, 35.339, 'debatido', [[43, 2, 1]]),
    ('naim', 'Naim', 32.637, 35.348, 'identificado', [[42, 7, 11]]),
    ('endor', 'En-Dor', 32.645, 35.392, 'identificado', [[9, 28, 7]]),
    ('sunem', 'Suném', 32.604, 35.339, 'identificado', [[12, 4, 8]]),
    ('mizpa', 'Mizpá (Tell en-Nasbeh)', 31.888, 35.216, 'debatido', [[9, 7, 5], [24, 40, 6]]),
    ('gibea', 'Gibeá (Tell el-Ful)', 31.824, 35.230, 'debatido', [[7, 19, 12], [9, 10, 26]]),
    ('rama', 'Ramá', 31.847, 35.211, 'identificado', [[9, 1, 19], [24, 31, 15]]),
    ('emaus', 'Emaús (Nicópolis)', 31.839, 34.989, 'debatido', [[42, 24, 13]]),
    ('lida', 'Lida', 31.951, 34.895, 'identificado', [[44, 9, 32]]),
    ('azoto', 'Azoto (Asdode)', 31.816, 34.655, 'identificado', [[9, 5, 1], [44, 8, 40]]),
    ('ascalom', 'Ascalom', 31.669, 34.574, 'identificado', [[7, 14, 19]]),
    ('ecrom', 'Ecrom (Tel Miqne)', 31.776, 34.850, 'identificado', [[9, 5, 10]]),
    ('gate', 'Gate (Tell es-Safi)', 31.700, 34.847, 'debatido', [[9, 17, 4]]),
    ('arade', 'Arade', 31.280, 35.124, 'identificado', [[4, 21, 1]]),
    ('en-gedi', 'En-Gedi', 31.461, 35.386, 'identificado', [[9, 24, 1]]),
    ('massada', 'Massada', 31.316, 35.354, 'identificado', [ ]),
    ('qumran', 'Qumran', 31.741, 35.458, 'identificado', []),
    ('socó', 'Socó (vale de Elá)', 31.687, 34.979, 'identificado', [[9, 17, 1]]),
    ('azeca', 'Azeca', 31.700, 34.937, 'identificado', [[6, 10, 10], [9, 17, 1]]),
    ('bet-semes', 'Bete-Semes', 31.757, 34.985, 'identificado', [[9, 6, 12]]),
    ('gilgal', 'Gilgal (planície de Jericó)', 31.870, 35.480, 'debatido', [[6, 4, 19]]),
    ('bete-anat', 'Bete-Anate / Dan', 33.248, 35.652, 'identificado', [[7, 18, 29]]),
    ('banias', 'Cesareia de Filipe (Banias)', 33.248, 35.694, 'identificado', [[40, 16, 13]]),
    ('acó', 'Aco (Ptolemaida)', 32.933, 35.083, 'identificado', [[44, 21, 7]]),
    ('antioquia-siria', 'Antioquia (borda norte da grade)', 33.600, 36.150, 'debatido', [[44, 11, 26]]),
]

# Estações/navegação declaradas (não são medição): mare clausum
# novembro–março no Mediterrâneo antigo; horas de luz aproximadas.
ESTACOES = {
    'verao': {'rotulo': 'Verão (abril–outubro)', 'horasLuz': 13.5, 'marAberto': True,
              'nota': 'Mar navegável na estação clássica de navegação.'},
    'inverno': {'rotulo': 'Inverno (novembro–março)', 'horasLuz': 10.0, 'marAberto': False,
                'nota': 'Mare clausum: mar fechado no inverno; At 27 mostra o risco de '
                        'navegar depois do jejum (At 27:9). Barco fica bloqueado ou muito lento.'},
}

TRANSPORTES = {
    'pe': {'rotulo': 'A pé', 'kmDiaMin': 20, 'kmDiaMax': 30, 'fator': 1.0},
    'animal': {'rotulo': 'Jumento / animal de carga', 'kmDiaMin': 25, 'kmDiaMax': 35, 'fator': 1.15},
    'caravana': {'rotulo': 'Caravana', 'kmDiaMin': 25, 'kmDiaMax': 40, 'fator': 1.3},
    'mensageiro': {'rotulo': 'Mensageiro rápido', 'kmDiaMin': 40, 'kmDiaMax': 60, 'fator': 1.9},
    'barco': {'rotulo': 'Barco (mar/lago)', 'kmDiaMin': 60, 'kmDiaMax': 110, 'fator': 3.2},
}


def tile_xy(lat, lng, z):
    n = 2 ** z
    x = int((lng + 180.0) / 360.0 * n)
    y = int((1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n)
    return x, y


def fetch_grid():
    cols = int(round((LNG_MAX - LNG_MIN) / STEP)) + 1
    rows = int(round((LAT_MAX - LAT_MIN) / STEP)) + 1
    x0, y0 = tile_xy(LAT_MAX, LNG_MIN, ZOOM)
    x1, y1 = tile_xy(LAT_MIN, LNG_MAX, ZOOM)
    tiles = {}
    for ty in range(y0, y1 + 1):
        for tx in range(x0, x1 + 1):
            url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{ZOOM}/{tx}/{ty}.png'
            req = urllib.request.Request(url, headers={'User-Agent': 'GoBible-module-builder/1.0'})
            with urllib.request.urlopen(req, timeout=60) as resp:
                tiles[(tx, ty)] = Image.open(io.BytesIO(resp.read())).convert('RGB')
            print('tile', tx, ty, file=sys.stderr)
    n = 2 ** ZOOM
    grid = []
    for r in range(rows):
        lat = LAT_MAX - r * STEP
        row = []
        for c in range(cols):
            lng = LNG_MIN + c * STEP
            fx = (lng + 180.0) / 360.0 * n
            fy = (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n
            tx, ty = int(fx), int(fy)
            img = tiles.get((tx, ty))
            if img is None:
                row.append(None)
                continue
            px = min(255, max(0, int((fx - tx) * 256)))
            py = min(255, max(0, int((fy - ty) * 256)))
            red, green, blue = img.getpixel((px, py))
            elev = (red * 256 + green + blue / 256.0) - 32768
            row.append(int(round(elev)))
        grid.append(row)
    return grid, rows, cols


def make_ebapp(path, title, abbr, description, destino, dados, manifesto):
    if os.path.exists(path):
        os.unlink(path)
    conn = sqlite3.connect(path)
    conn.executescript("""
    CREATE TABLE Details (title TEXT, description TEXT, abbreviation TEXT,
      information TEXT, version TEXT, publishDate TEXT, year TEXT,
      author TEXT, publisher TEXT, language TEXT, strongs INTEGER,
      rightToLeft INTEGER);
    CREATE TABLE EbAppMeta (chave TEXT, valor TEXT);
    CREATE TABLE EbDados (chave TEXT, parte INTEGER, dados TEXT);
    """)
    conn.execute("INSERT INTO Details VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        (title, description, abbr, description, '1.0', '2026-12-19', '2026',
         'Go Bible', 'Go Bible', 'pt', 0, 0))
    for chave, valor in [('tipo', 'aplicacao'), ('id', abbr),
                         ('versao_esquema', '1'),
                         ('aplicacao_destino', destino)]:
        conn.execute("INSERT INTO EbAppMeta VALUES (?,?)", (chave, valor))
    for chave, payload in [('dados', dados), ('manifesto', manifesto)]:
        text = json.dumps(payload, ensure_ascii=False)
        chunks = [text[i:i+200000] for i in range(0, len(text), 200000)] or ['']
        for parte, chunk in enumerate(chunks):
            conn.execute("INSERT INTO EbDados VALUES (?,?,?)", (chave, parte, chunk))
    conn.commit()
    conn.close()
    return os.path.getsize(path)


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else 'ElevacaoBiblica.ebapp'
    grid, rows, cols = fetch_grid()
    dados = {
        'grade': {'latMax': LAT_MAX, 'lngMin': LNG_MIN, 'passo': STEP,
                  'linhas': rows, 'colunas': cols, 'elevacoes': grid},
        'lugares': [
            {'id': i, 'nome': nome, 'lat': lat, 'lng': lng,
             'certeza': certeza, 'passagens': passagens}
            for (i, nome, lat, lng, certeza, passagens) in LUGARES
        ],
        'estacoes': ESTACOES,
        'transportes': TRANSPORTES,
        'fonteGrade': 'Elevação SRTM (NASA) via tiles Terrarium do AWS Open Data '
                      '(Mapzen), zoom 9, amostrada a cada 0,01° em 19/12/2026. '
                      'Célula em metros; valor negativo é abaixo do nível do mar '
                      '(Mar Morto, vale do Jordão) ou fundo do mar.',
    }
    manifesto = {
        'modulo': 'ElevacaoBiblica', 'item': '34+35/41',
        'conteudo': 'Grade de elevação SRTM da região bíblica + lugares '
                    'identificados/debatidos + estações e transportes declarados, '
                    'para Viagem e Alcance e Campo de Visão em Mapas e Atlas.',
        'fontes': [
            dados['fonteGrade'],
            'Coordenadas de sítios identificados; sítio debatido vai marcado.',
            'Mare clausum de inverno e ritmos por transporte são premissas '
            'declaradas e editáveis na tela, nunca medição.',
            'Passagens são referências; o texto vem da versão escolhida no aparelho.',
        ],
        'licenca': 'SRTM: domínio público (NASA). Tiles Terrarium: AWS Open Data '
                   'com atribuição. Lugares curados para o Go Bible.',
    }
    size = make_ebapp(
        out, 'Elevação Bíblica', 'ElevacaoBiblica',
        'Grade de elevação SRTM e lugares para Viagem e Alcance e Campo de Visão. '
        'Módulo de Aplicações.',
        'Mapas e Atlas → Viagem e Alcance / Campo de Visão', dados, manifesto)
    flat = [v for row in grid for v in row if v is not None]
    print(out, size, 'bytes;', rows, 'x', cols, 'células; elevação',
          min(flat), 'a', max(flat), 'm;', len(LUGARES), 'lugares')
