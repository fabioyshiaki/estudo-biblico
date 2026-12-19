#!/usr/bin/env python3
"""Gera HidrologiaBiblica.ebapp (Item 38 — Água e Sobrevivência).

Estruturas de água documentadas (fontes, poços, cisternas, túneis,
aquedutos, tanques) com coordenadas aproximadas do sítio, posição
dentro/fora das muralhas, datação declarada e capacidade sempre em
FAIXA de ordem de grandeza (nunca número inventado como medição).
Passagens são referências; o texto vem da versão escolhida.

Uso: python3 scripts/build-hidrologia-biblica.py [saida.ebapp]
"""
import json, os, sqlite3, sys

# cidade, id, nome, tipo, lat, lng, dentroMuralhas, datacao,
# capacidadeLitros [min,max] ou None, ficha, passagens, trajetos
ESTRUTURAS = [
    ('Jerusalém', 'giom', 'Fonte de Giom', 'fonte', 31.7735, 35.2364, False,
     'usada desde a Idade do Bronze; fortificada na Idade do Ferro',
     None, 'Fonte perene no vale do Cedrom, fora da muralha antiga. '
     'Davi foi ungido ali (1Rs 1); Ezequias escondeu suas águas do assírio.',
     [[11, 1, 33], [14, 32, 30]], []),
    ('Jerusalém', 'tunel-ezequias', 'Túnel de Ezequias (Siloé)', 'túnel', 31.7720, 35.2355, True,
     'c. 701 a.C., antes do cerco de Senaqueribe',
     None, 'Túnel escavado na rocha por duas equipes que se encontraram '
     '(inscrição de Siloé), levando a água de Giom para dentro da cidade.',
     [[12, 20, 20], [14, 32, 30]], [[31.7735, 35.2364], [31.7705, 35.2350]]),
    ('Jerusalém', 'siloe', 'Tanque de Siloé', 'tanque', 31.7705, 35.2350, True,
     'Idade do Ferro; tanque do séc. I escavado em 2004',
     [200000, 600000], 'Reservatório na saída do túnel, dentro da muralha '
     'ampliada. Jesus manda o cego lavar-se ali (Jo 9).',
     [[43, 9, 7], [23, 8, 6]], []),
    ('Jerusalém', 'warren', 'Poço de Warren', 'poço', 31.7740, 35.2358, True,
     'Idade do Bronze/Ferro (datação debatida)',
     None, 'Poço vertical ligado ao sistema de Giom; talvez o "canal" '
     'de 2Sm 5:8 na tomada de Jerusalém por Davi (identificação debatida).',
     [[10, 5, 8]], []),
    ('Jerusalém', 'betesda', 'Tanque de Betesda', 'tanque', 31.7813, 35.2360, True,
     'séc. II a.C. em diante; junto à Porta das Ovelhas',
     [1000000, 3000000], 'Dois grandes reservatórios de chuva com pórticos. '
     'Cena da cura do paralítico (Jo 5).',
     [[43, 5, 2]], []),
    ('Jerusalém', 'aqueduto-inferior', 'Aqueduto inferior (de Belém)', 'aqueduto', 31.7400, 35.2200, True,
     'hasmoneu/herodiano, das fontes de Etam',
     None, 'Aqueduto por gravidade das fontes perto de Belém até o monte '
     'do templo; água de fora trazida para dentro.',
     [[21, 2, 6]], [[31.7050, 35.2020], [31.7400, 35.2200], [31.7780, 35.2350]]),
    ('Megido', 'megido-agua', 'Sistema de água de Megido', 'túnel', 32.5850, 35.1840, True,
     'Idade do Ferro (séc. IX–VIII a.C.)',
     None, 'Poço vertical e túnel horizontal até a fonte fora da muralha, '
     'tampada por fora: água sem sair da cidade em cerco.',
     [[11, 9, 15]], [[32.5850, 35.1840], [32.5830, 35.1810]]),
    ('Hazor', 'hazor-agua', 'Sistema de água de Hazor', 'poço', 33.0170, 35.5680, True,
     'Idade do Ferro (séc. IX a.C.)',
     None, 'Grande poço escavado até o lençol freático dentro da cidade, '
     'no padrão das obras de Acabe.',
     [[11, 9, 15]], []),
    ('Gezer', 'gezer-agua', 'Sistema de água de Gezer', 'túnel', 31.8670, 34.9200, True,
     'Idade do Bronze/Ferro (datação debatida)',
     None, 'Passagem inclinada escavada até a fonte subterrânea dentro '
     'do perímetro defendido.',
     [[11, 9, 16]], []),
    ('Gibeão', 'gibeao-piscina', 'Grande piscina de Gibeão', 'cisterna', 31.8470, 35.1840, True,
     'Idade do Ferro',
     [500000, 1500000], 'Grande cisterna escavada com escadaria em espiral. '
     'Cena do combate junto ao tanque (2Sm 2).',
     [[10, 2, 13]], []),
    ('Berseba', 'berseba-poco', 'Poço de Berseba (Tel)', 'poço', 31.2450, 34.8410, False,
     'Idade do Ferro; tradição dos patriarcas',
     None, 'Poço profundo junto à porta da cidade; Abraão e Isaque '
     'disputam poços na região (Gn 21; 26).',
     [[1, 21, 30], [1, 26, 33]], []),
    ('Arade', 'arade-cisterna', 'Cisterna de Arade', 'cisterna', 31.2800, 35.1240, True,
     'Idade do Ferro',
     [100000, 400000], 'Grande cisterna da fortaleza no Negueve: sem fonte '
     'perene, a cidade vivia da chuva guardada.',
     [[4, 21, 1]], []),
    ('Massada', 'massada-cisternas', 'Cisternas de Massada', 'cisterna', 31.3160, 35.3540, True,
     'Herodes (séc. I a.C.)',
     [20000000, 40000000], 'Cisternas gigantescas alimentadas por enxurradas '
     'canalizadas: reserva para anos de cerco no deserto.',
     [], []),
    ('Cesareia', 'cesareia-aqueduto', 'Aqueduto de Cesareia', 'aqueduto', 32.5200, 34.9050, True,
     'Herodes (séc. I a.C.)',
     None, 'Aqueduto elevado trazendo água das fontes do Carmelo para a '
     'cidade-porto de Herodes.',
     [[44, 10, 1]], [[32.5500, 34.9400], [32.5200, 34.9050], [32.5000, 34.8920]]),
    ('Siquém', 'poco-jaco', 'Poço de Jacó', 'poço', 32.2090, 35.2850, False,
     'antigo; tradição patriarcal',
     None, 'Poço profundo junto a Sicar/Siquém. Jesus pede água à '
     'samaritana ali (Jo 4).',
     [[43, 4, 6], [1, 33, 19]], []),
    ('Jezreel', 'harode', 'Fonte de Harode', 'fonte', 32.5430, 35.3580, False,
     'perene',
     None, 'Fonte ao pé do monte Gilboa onde Gideão provou os 300 '
     'pelo modo de beber (Jz 7).',
     [[7, 7, 5]], []),
    ('Hebrom', 'hebron-cisternas', 'Cisternas de Hebrom', 'cisterna', 31.5320, 35.0990, True,
     'Idade do Ferro em diante',
     [50000, 300000], 'Cidade das terras altas vivendo de cisternas de '
     'chuva e fontes da região; Davi reina ali primeiro.',
     [[10, 2, 1]], []),
    ('Laquis', 'laquis-cisterna', 'Cisterna de Laquis', 'cisterna', 31.5650, 34.8510, True,
     'Idade do Ferro; cerco de 701 a.C.',
     [100000, 500000], 'Reserva interna da fortaleza que Senaqueribe '
     'cercou e tomou (2Rs 18–19; relevos de Nínive).',
     [[12, 18, 14]], []),
]

CIDADES_CERCO = [
    {'id': 'jerusalem', 'nome': 'Jerusalém', 'populacaoPadrao': 15000,
     'nota': 'População de referência editável; compare com Demografia Estimada.'},
    {'id': 'megido', 'nome': 'Megido', 'populacaoPadrao': 3000,
     'nota': 'Fortaleza do vale de Jezreel.'},
    {'id': 'hazor', 'nome': 'Hazor', 'populacaoPadrao': 5000,
     'nota': 'Cidade do norte com poço interno.'},
    {'id': 'laquis', 'nome': 'Laquis', 'populacaoPadrao': 3000,
     'nota': 'Cercada por Senaqueribe em 701 a.C.'},
    {'id': 'arade', 'nome': 'Arade', 'populacaoPadrao': 1000,
     'nota': 'Fortaleza do Negueve, só cisterna.'},
    {'id': 'massada', 'nome': 'Massada', 'populacaoPadrao': 1000,
     'nota': 'Cisternas herodianas gigantes.'},
]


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
    out = sys.argv[1] if len(sys.argv) > 1 else 'HidrologiaBiblica.ebapp'
    dados = {
        'estruturas': [
            {'cidade': cidade, 'id': i, 'nome': nome, 'tipo': tipo,
             'lat': lat, 'lng': lng, 'dentroMuralhas': dentro,
             'datacao': datacao, 'capacidadeLitros': capacidade,
             'ficha': ficha, 'passagens': passagens, 'trajeto': trajeto}
            for (cidade, i, nome, tipo, lat, lng, dentro, datacao,
                 capacidade, ficha, passagens, trajeto) in ESTRUTURAS
        ],
        'cidadesCerco': CIDADES_CERCO,
        'premissasCerco': {
            'litrosPessoaDiaMin': 3, 'litrosPessoaDiaMax': 8,
            'nota': 'Faixa de sobrevivência declarada: beber e cozinhar com '
                    'racionamento (3 L) até uso apertado (8 L). Animais, '
                    'higiene e perdas ficam fora — a faixa é otimista.'
        },
    }
    manifesto = {
        'modulo': 'HidrologiaBiblica', 'item': 38,
        'conteudo': 'Estruturas de água documentadas (dentro/fora das muralhas) '
                    '+ calculadora de cerco em faixa para Mapas e Atlas.',
        'fontes': [
            'Estruturas escavadas/documentadas com datação declarada por ficha.',
            'Capacidade sempre em faixa de ordem de grandeza, nunca medição.',
            'Coordenadas aproximadas do sítio.',
            'Passagens são referências; o texto vem da versão escolhida.',
        ],
        'licenca': 'Dados curados para o Go Bible; referências de domínio público.',
    }
    size = make_ebapp(
        out, 'Hidrologia Bíblica', 'HidrologiaBiblica',
        'Fontes, poços, cisternas, túneis e aquedutos bíblicos + cerco. '
        'Módulo de Aplicações.',
        'Mapas e Atlas → Água e Sobrevivência', dados, manifesto)
    print(out, size, 'bytes;', len(ESTRUTURAS), 'estruturas')
