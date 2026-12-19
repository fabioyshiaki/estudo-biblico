#!/usr/bin/env python3
"""Gera TemploCamadas.ebapp (Item 48 — Templo em Camadas).

Quatro camadas na mesma escala (grade em côvados, centro comum):
Templo de Salomão (1Rs 6–7), Pós-Exílio/Zorobabel (Ed 6), Herodes
(pátios) e Plataforma atual (Monte do Templo, dimensões medidas em
metros convertidas pelo côvado escolhido na tela). A visão de
Ezequiel (Ez 40–48) vai em camada separada, nunca fundida às
históricas. Elemento reconstruído é tracejado na tela; dimensões
sempre em faixa com grau de certeza declarado.

Uso: python3 scripts/build-templo-camadas.py [saida.ebapp]
"""
import json, os, sqlite3, sys

# coordenadas em côvados, origem no centro, x=leste, y=sul (para baixo)
CAMADAS = [
    {
        'id': 'salomao', 'nome': 'Templo de Salomão', 'cor': '#b87333',
        'periodo': 'séc. X a.C. (1Rs 6–7)',
        'nota': 'Casa de 60×20 côvados, pórtico, santuário e Santo dos Santos; '
                'pátio interno cercado. Posição exata dentro da plataforma posterior '
                'é reconstrução (tracejado onde incerto).',
        'elementos': [
            {'id': 'casa', 'nome': 'A Casa (60×20 côvados)', 'x': -30, 'y': -10, 'w': 60, 'h': 20,
             'reconstruido': False, 'certeza': 'Dimensão do texto (1Rs 6:2); planta interna inferida.',
             'dimensoes': '60 × 20 côvados, 30 de altura',
             'ficha': 'Comprimento 60, largura 20, altura 30 côvados. Por dentro: '
                      'santuário (40) e Santo dos Santos (20×20×20), com câmaras '
                      'laterais em três andares.',
             'passagens': [[11, 6, 2], [11, 6, 16]]},
            {'id': 'portico', 'nome': 'Pórtico e colunas Jaquim/Boaz', 'x': 30, 'y': -10, 'w': 10, 'h': 20,
             'reconstruido': False, 'certeza': 'Texto (1Rs 6:3; 7:15-22).',
             'dimensoes': '20 × 10 côvados; colunas de 18 côvados',
             'ficha': 'Pórtico diante da casa, com as duas colunas de bronze Jaquim '
                      '(direita) e Boaz (esquerda).',
             'passagens': [[11, 6, 3], [11, 7, 21]]},
            {'id': 'altar-bronze', 'nome': 'Altar de bronze', 'x': 48, 'y': -10, 'w': 20, 'h': 20,
             'reconstruido': True, 'certeza': 'Dimensão do texto (2Cr 4:1); posição reconstruída.',
             'dimensoes': '20 × 20 côvados, 10 de altura',
             'ficha': 'Grande altar dos holocaustos no pátio, diante da casa.',
             'passagens': [[14, 4, 1]]},
            {'id': 'mar-bronze', 'nome': 'Mar de bronze', 'x': 44, 'y': 16, 'w': 10, 'h': 10,
             'reconstruido': True, 'certeza': 'Texto (1Rs 7:23-26); posição ao sul reconstruída.',
             'dimensoes': '10 côvados de diâmetro, sobre 12 bois',
             'ficha': 'Grande bacia de bronze para os sacerdotes se lavarem, '
                      'ao lado sudeste da casa.',
             'passagens': [[11, 7, 23]]},
            {'id': 'patio-interno', 'nome': 'Pátio interno', 'x': -52, 'y': -42, 'w': 140, 'h': 84,
             'reconstruido': True, 'certeza': 'Existência no texto (1Rs 6:36); tamanho reconstruído.',
             'dimensoes': 'não medido no texto',
             'ficha': 'Pátio cercado por muro de três fileiras de pedras e uma de '
                      'vigas de cedro. Contorno tracejado: extensão incerta.',
             'passagens': [[11, 6, 36]]}
        ]
    },
    {
        'id': 'zorobabel', 'nome': 'Pós-Exílio (Zorobabel)', 'cor': '#5b8c5a',
        'periodo': 'séc. VI a.C. (Ed 3; 6)',
        'nota': 'Altar restabelecido no mesmo lugar e casa de 60×60 côvados no '
                'decreto de Ciro; mais modesta que a de Salomão (Ag 2:3; Ed 3:12).',
        'elementos': [
            {'id': 'casa', 'nome': 'A Casa (60×60 côvados)', 'x': -30, 'y': -30, 'w': 60, 'h': 60,
             'reconstruido': False, 'certeza': 'Dimensão do decreto (Ed 6:3); planta interna desconhecida.',
             'dimensoes': '60 × 60 côvados (altura no decreto)',
             'ficha': 'O decreto de Ciro manda casa de 60 côvados de altura e 60 de '
                      'largura, com três fileiras de pedras e uma de madeira nova.',
             'passagens': [[15, 6, 3]]},
            {'id': 'altar', 'nome': 'Altar restabelecido', 'x': 44, 'y': -12, 'w': 24, 'h': 24,
             'reconstruido': True, 'certeza': 'Texto (Ed 3:2-3); tamanho reconstruído.',
             'dimensoes': 'não medido no texto',
             'ficha': 'Antes dos alicerces, o altar foi levantado "no seu lugar" e os '
                      'holocaustos recomeçaram, mesmo com medo dos povos vizinhos.',
             'passagens': [[15, 3, 3]]},
            {'id': 'alicerces', 'nome': 'Alicerces e choro dos anciãos', 'x': -46, 'y': -46, 'w': 92, 'h': 92,
             'reconstruido': True, 'certeza': 'Episódio no texto (Ed 3:10-13); contorno reconstruído.',
             'dimensoes': 'não medido no texto',
             'ficha': 'Ao lançar os alicerces, os jovens gritaram de alegria e os '
                      'anciãos que viram a primeira casa choraram em voz alta.',
             'passagens': [[15, 3, 12], [37, 2, 3]]}
        ]
    },
    {
        'id': 'herodes', 'nome': 'Templo de Herodes', 'cor': '#3a6ea5',
        'periodo': 'séc. I a.C.–I d.C.',
        'nota': 'Plataforma ampliada com pátios em níveis: dos Gentios, das '
                'Mulheres, de Israel, dos Sacerdotes e o santuário. Posições '
                'gerais bem estabelecidas; detalhes internos reconstruídos.',
        'elementos': [
            {'id': 'santuario', 'nome': 'Santuário', 'x': -52, 'y': -50, 'w': 100, 'h': 100,
             'reconstruido': True, 'certeza': 'Descrições antigas; planta detalhada reconstruída.',
             'dimensoes': 'fachada de cerca de 100 côvados de altura (relatos antigos)',
             'ficha': 'Casa revestida de ouro e mármore branco, vista de longe como '
                      'montanha de neve. Véu separava o Santo dos Santos.',
             'passagens': [[41, 13, 1], [40, 27, 51]]},
            {'id': 'altar', 'nome': 'Grande altar', 'x': 58, 'y': -16, 'w': 32, 'h': 32,
             'reconstruido': True, 'certeza': 'Relatos antigos; posição reconstruída.',
             'dimensoes': 'cerca de 32 × 32 côvados na base (relatos)',
             'ficha': 'Altar de pedra não lavrada com rampa de acesso pelo sul; '
                      'sacrifícios diários e das festas.',
             'passagens': [[42, 1, 9]]},
            {'id': 'patio-mulheres', 'nome': 'Pátio das Mulheres', 'x': 100, 'y': -55, 'w': 110, 'h': 110,
             'reconstruido': True, 'certeza': 'Relatos antigos; contorno reconstruído.',
             'dimensoes': 'cerca de 135 côvados de lado (relatos)',
             'ficha': 'Onde ficavam as caixas das ofertas; ali a viúva pôs os dois '
                      'leptões e Jesus ensinou na Festa dos Tabernáculos.',
             'passagens': [[41, 12, 41], [43, 8, 20]]},
            {'id': 'patio-gentios', 'nome': 'Pátio dos Gentios', 'x': -330, 'y': -250, 'w': 660, 'h': 500,
             'reconstruido': True, 'certeza': 'Limites = plataforma; uso descrito nos evangelhos.',
             'dimensoes': 'toda a plataforma ampliada',
             'ficha': 'Grande área aberta a todos, com pórticos (Salomão, Real) e '
                      'comércio de animais e câmbio — o cenário da purificação '
                      'do templo.',
             'passagens': [[43, 2, 14], [44, 3, 11]]},
            {'id': 'portico-salomao', 'nome': 'Pórtico de Salomão (leste)', 'x': 300, 'y': -250, 'w': 30, 'h': 500,
             'reconstruido': True, 'certeza': 'Texto (Jo 10:23; At 3:11); forma reconstruída.',
             'dimensoes': 'colunata ao longo do muro leste',
             'ficha': 'Colunata do lado leste onde Jesus andava no inverno e a '
                      'igreja primitiva se reunia.',
             'passagens': [[43, 10, 23], [44, 5, 12]]},
            {'id': 'fortaleza-antonia', 'nome': 'Fortaleza Antônia (noroeste)', 'x': -330, 'y': -330, 'w': 150, 'h': 80,
             'reconstruido': True, 'certeza': 'Relatos antigos; contorno reconstruído.',
             'dimensoes': 'não medido nos textos bíblicos',
             'ficha': 'Guarnição romana encostada no canto noroeste, vigiando os '
                      'pátios; escadas ligavam a fortaleza ao templo.',
             'passagens': [[44, 21, 35]]}
        ]
    },
    {
        'id': 'plataforma', 'nome': 'Plataforma atual', 'cor': '#6b7280',
        'periodo': 'hoje (muros de contenção herodianos e posteriores)',
        'nota': 'Dimensões medidas em metros (aproximadas, forma trapezoidal). '
                'Na tela, converte pelo côvado escolhido para comparar na mesma escala.',
        'metros': {'larguraMedia': 300, 'comprimentoMedio': 480,
                   'muroOeste': 488, 'muroLeste': 470, 'muroNorte': 315, 'muroSul': 280},
        'elementos': [
            {'id': 'muro-ocidental', 'nome': 'Muro Ocidental', 'x': -330, 'y': -250, 'w': 14, 'h': 500,
             'reconstruido': False, 'certeza': 'Muro de contenção existente e medido.',
             'dimensoes': 'cerca de 488 m de extensão total',
             'ficha': 'Muro de contenção oeste da plataforma; trecho exposto é '
                      'lugar de oração judaico. Pedras herodianas na base.',
             'passagens': [[41, 13, 2]]},
            {'id': 'cupula', 'nome': 'Cúpula da Rocha (área do santuário)', 'x': -60, 'y': -60, 'w': 120, 'h': 120,
             'reconstruido': False, 'certeza': 'Construção atual sobre a plataforma elevada.',
             'dimensoes': 'plataforma elevada central',
             'ficha': 'Santuário islâmico do séc. VII sobre a área elevada onde '
                      'ficava o templo; a rocha sob a cúpula é o ponto mais alto.',
             'passagens': []},
            {'id': 'alaqsa', 'nome': 'Mesquita de Al-Aqsa (sul)', 'x': -60, 'y': 170, 'w': 120, 'h': 70,
             'reconstruido': False, 'certeza': 'Construção atual no sul da plataforma.',
             'dimensoes': 'extremo sul da plataforma',
             'ficha': 'Mesquita no lado sul, sobre abóbadas de sustentação '
                      'conhecidas como Estábulos de Salomão.',
             'passagens': []}
        ]
    },
    {
        'id': 'ezequiel', 'nome': 'Visão de Ezequiel (separada)', 'cor': '#6d28d9',
        'periodo': 'Ez 40–48 (visão, não construção histórica)',
        'nota': 'Camada separada de propósito: é a visão profética medida pelo '
                'homem de bronze, nunca fundida às camadas históricas. '
                'Medidas em côvados "longos" (côvado e palmo).',
        'separada': True,
        'elementos': [
            {'id': 'muro-externo', 'nome': 'Muro externo (500×500)', 'x': -250, 'y': -250, 'w': 500, 'h': 500,
             'reconstruido': True, 'certeza': 'Medida da visão (Ez 42:16-20); unidade debatida (côvados/varas).',
             'dimensoes': '500 × 500 (Ez 42:20)',
             'ficha': 'Muro que separa o santo do comum em toda a volta.',
             'passagens': [[26, 42, 20]]},
            {'id': 'casa', 'nome': 'A Casa da visão', 'x': -60, 'y': -40, 'w': 100, 'h': 80,
             'reconstruido': True, 'certeza': 'Medidas da visão (Ez 41); planta reconstruída.',
             'dimensoes': '100 côvados de comprimento (Ez 41:13)',
             'ficha': 'Santuário e Santo dos Santos medidos côvado a côvado; '
                      'glória volta pelo portão do leste (Ez 43).',
             'passagens': [[26, 41, 13], [26, 43, 2]]},
            {'id': 'altar', 'nome': 'Altar da visão', 'x': 56, 'y': -18, 'w': 36, 'h': 36,
             'reconstruido': True, 'certeza': 'Medidas da visão (Ez 43:13-17).',
             'dimensoes': '12 × 12 côvados na lareira (Ez 43:16)',
             'ficha': 'Altar em degraus, com consagração de sete dias.',
             'passagens': [[26, 43, 16]]},
            {'id': 'portao-leste', 'nome': 'Portão do leste (fechado)', 'x': 236, 'y': -30, 'w': 28, 'h': 60,
             'reconstruido': True, 'certeza': 'Texto da visão (Ez 44:1-3).',
             'dimensoes': 'portão oriental do átrio',
             'ficha': '"Este portão permanecerá fechado... porque o Senhor entrou '
                      'por ele" (Ez 44:2).',
             'passagens': [[26, 44, 2]]},
            {'id': 'rio', 'nome': 'Rio que sai do templo', 'x': 60, 'y': 30, 'w': 190, 'h': 12,
             'reconstruido': True, 'certeza': 'Visão (Ez 47:1-12); traçado esquemático.',
             'dimensoes': 'águas que aprofundam até rio intransponível',
             'ficha': 'Água sai de debaixo do limiar, desce ao vale e cura o mar; '
                      'árvores frutíferas nas duas margens.',
             'passagens': [[26, 47, 1]]}
        ]
    }
]

DADOS = {
    'camadas': CAMADAS,
    'covado': {'minCm': 44.5, 'maxCm': 52.5, 'padraoCm': 45,
               'nota': 'Côvado comum ≈ 44,5 cm; côvado real/longo ≈ 52,5 cm (côvado e palmo, Ez 40:5).'},
    'posicaoTerreno': {'lat': 31.778, 'lng': 35.2354,
                       'rotulo': 'Monte do Templo, Jerusalém'}
}

MANIFESTO = {
    'modulo': 'TemploCamadas', 'item': 48,
    'conteudo': 'Camadas do templo na mesma escala (Salomão, Pós-Exílio, Herodes, '
                'plataforma atual) + visão de Ezequiel separada; côvado ajustável.',
    'fontes': [
        'Dimensões textuais: 1Rs 6–7, 2Cr 3–4, Ed 6:3, Ez 40–48.',
        'Pátios herodianos e plataforma: relatos antigos e medidas atuais '
        'aproximadas, declaradas em faixa com grau de certeza por elemento.',
        'Elemento reconstruído vai tracejado na tela; Ezequiel nunca é fundido '
        'às camadas históricas.',
        'Passagens são referências; o texto exibido vem da versão escolhida no aparelho.'
    ],
    'licenca': 'Dados curados para o Go Bible; referências bíblicas de domínio público.'
}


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
    out = sys.argv[1] if len(sys.argv) > 1 else 'TemploCamadas.ebapp'
    size = make_ebapp(
        out, 'Templo em Camadas', 'TemploCamadas',
        'Salomão, Pós-Exílio, Herodes e plataforma atual na mesma escala; Ezequiel separado. Módulo de Aplicações.',
        'Estúdio Visual → Templo em Camadas', DADOS, MANIFESTO)
    print(out, size, 'bytes;', len(CAMADAS), 'camadas')
