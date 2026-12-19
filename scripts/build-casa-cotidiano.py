#!/usr/bin/env python3
"""Gera CasaCotidiano.ebapp (Item 44 — Casa e Cotidiano).

Plantas esquemáticas de três tipos de casa (rural de quatro cômodos,
urbana com pátio, residência rica com peristilo) com cômodos
clicáveis; elemento reconstruído vai tracejado na tela. Objetos do
cotidiano só entram com foto real CC0 do MoedasFotosMuseus
(ObjetosMuseus: Met/Cleveland/Smithsonian, licença CC0-1.0) —
sem foto real, o objeto não entra; telhado e cisterna são fichas
de estrutura declaradas sem foto.

Uso: python3 scripts/build-casa-cotidiano.py <MoedasFotosMuseus.ebapp> [saida.ebapp]
"""
import json, os, sqlite3, sys

# busca no ObjetosMuseus: (id, nome pt, termos titulo, ficha, passagens)
OBJETOS = [
    ('lamparina', 'Lamparina de azeite', ['oil lamp'],
     'Lamparina de barro com pavio de linho e azeite de oliva; acesa ao entardecer, '
     'iluminava um cômodo por vez. É a luz com que a mulher procura a dracma.',
     [[42, 15, 8], [40, 5, 15]]),
    ('suporte-lamparina', 'Suporte da lamparina', ['lampstand'],
     'Suporte alto onde a lamparina ficava para espalhar a luz pela casa — '
     '"não se acende a candeia para pô-la debaixo do alqueire, mas no velador".',
     [[40, 5, 15], [41, 4, 21]]),
    ('talha', 'Talha de armazenamento', ['storage jar', 'pithos'],
     'Grande vaso de barro para guardar grão, azeite ou vinho, muitas vezes '
     'enterrado até o gargalo no piso do cômodo de despensa.',
     [[43, 2, 6], [11, 17, 14]]),
    ('anfora', 'Ânfora de transporte', ['transport amphora', 'amphora'],
     'Vaso de duas alças e fundo pontudo para transportar vinho e azeite '
     'por terra e mar; ficava apoiado em suporte ou areia.',
     [[24, 13, 12]]),
    ('jarra-agua', 'Jarra de água', ['water jar', 'hydria'],
     'Jarra para buscar e guardar água da fonte/cisterna; trabalho diário, '
     'geralmente das mulheres ao entardecer.',
     [[43, 4, 28], [1, 24, 15]]),
    ('panela', 'Panela de cozinhar', ['cooking pot'],
     'Panela de barro sobre fogareiro ou forno de barro no pátio; '
     'cozinhava-se ensopado de lentilha, grão e legumes.',
     [[1, 25, 34], [12, 4, 38]]),
    ('almofariz', 'Almofariz / pedra de moer', ['mortar'],
     'Pedra dura (basalto) para moer grão e temperos com outra pedra na mão; '
     'o moinho manual de duas pedras fazia a farinha do dia.',
     [[40, 24, 41], [4, 11, 8]]),
    ('peso-tear', 'Peso de tear', ['loom weight'],
     'Pesos de barro pendurados nos fios da urdidura do tear vertical; '
     'tecia-se lã e linho em casa.',
     [[20, 31, 13], [2, 35, 25]]),
    ('fuso', 'Peso de fuso (fiar)', ['spindle whorl'],
     'Discos que davam giro ao fuso para fiar lã e linho — '
     '"estende as mãos à roca, e as suas mãos pegam no fuso".',
     [[20, 31, 19]]),
    ('foice', 'Foice', ['sickle'],
     'Lâmina curva para colher trigo e cevada à mão, feixe por feixe.',
     [[41, 4, 29], [29, 3, 13]]),
    ('jarra', 'Jarra de servir', ['jug'],
     'Jarra menor para servir água e vinho à mesa; as de vidro aparecem '
     'nas casas mais ricas do período romano.',
     [[42, 22, 10]]),
]

ESTRUTURAS = [
    {
        'id': 'telhado', 'nome': 'Telhado plano (e as telhas de Lucas)',
        'ficha': 'Casa comum da Galileia/Judeia: vigas de madeira, galhos, '
                 'esteiras e barro socado — telhado plano usado para dormir no '
                 'verão, secar frutos e orar. Dava para abrir um buraco e descer '
                 'uma maca (Mc 2:4). Lucas fala em "telhas" (Lc 5:19): telha de '
                 'barro cozido era comum em casas urbanas de influência grega/'
                 'romana — a diferença entre os relatos combina com os dois tipos '
                 'de cobertura da época. Sem foto: estrutura reconstruída em '
                 'planta/corte, declarada.',
        'passagens': [[41, 2, 4], [42, 5, 19], [44, 10, 9]],
        'foto': None
    },
    {
        'id': 'cisterna', 'nome': 'Cisterna',
        'ficha': 'Reservatório escavado na rocha e rebocado, sob o pátio, que '
                 'guardava a água da chuva do inverno para o verão seco. '
                 '"Cisternas rotas, que não retêm as águas" (Jr 2:13). '
                 'Sem foto: estrutura sob o piso, declarada.',
        'passagens': [[24, 2, 13], [20, 5, 15]],
        'foto': None
    },
    {
        'id': 'quarto-alto', 'nome': 'Quarto alto / cenáculo',
        'ficha': 'Cômodo sobre a casa, alcançado por escada externa, usado para '
                 'hóspedes, refeições de festa e oração — o "cenáculo" da última '
                 'ceia e de Atos. Sem foto: estrutura reconstruída, declarada.',
        'passagens': [[41, 14, 15], [44, 1, 13]],
        'foto': None
    }
]

# plantas em grade 100x70; reconstruido=True desenha tracejado
CASAS = [
    {
        'id': 'rural-4-comodos', 'nome': 'Casa rural de quatro cômodos',
        'periodo': 'Idade do Ferro (séc. X–VI a.C.) e tradição longa nas aldeias',
        'descricao': 'Planta clássica da casa israelita: três cômodos compridos '
                     'e um transversal ao fundo, com pátio central. Animais no '
                     'térreo de um lado, família e despensa do outro, dormir '
                     'muitas vezes no piso superior ou no telhado.',
        'comodos': [
            {'id': 'patio', 'nome': 'Pátio central', 'x': 38, 'y': 18, 'w': 24, 'h': 34,
             'reconstruido': False,
             'ficha': 'Coração da casa: cozinhar, moer grão, tecer e receber visitas. '
                      'Forno de barro e cisterna costumavam ficar aqui.',
             'passagens': [[41, 14, 66]]},
            {'id': 'estabulo', 'nome': 'Cômodo dos animais', 'x': 8, 'y': 18, 'w': 28, 'h': 34,
             'reconstruido': False,
             'ficha': 'Ovelhas e cabras dormiam dentro, aquecendo a casa; manjedoura '
                      'de pedra ou barro junto à parede.',
             'passagens': [[42, 2, 7]]},
            {'id': 'despensa', 'nome': 'Despensa', 'x': 64, 'y': 18, 'w': 28, 'h': 34,
             'reconstruido': False,
             'ficha': 'Talhas de grão, azeite e vinho alinhadas; o tesouro da família '
                      'era comida guardada.',
             'passagens': [[20, 24, 4]]},
            {'id': 'fundo', 'nome': 'Cômodo do fundo (dormir)', 'x': 8, 'y': 54, 'w': 84, 'h': 12,
             'reconstruido': True,
             'ficha': 'Quarto transversal ao fundo, mais reservado; reconstruído a '
                      'partir de fundações escavadas (tracejado).',
             'passagens': [[12, 4, 10]]},
            {'id': 'entrada', 'nome': 'Entrada', 'x': 44, 'y': 4, 'w': 12, 'h': 12,
             'reconstruido': False,
             'ficha': 'Porta única para a rua/alameda da aldeia; limiar de pedra.',
             'passagens': [[2, 12, 7]]}
        ]
    },
    {
        'id': 'urbana-patio', 'nome': 'Casa urbana com pátio',
        'periodo': 'Período helenístico-romano (séc. II a.C.–I d.C.)',
        'descricao': 'Casa de cidade (Cafarnaum, Nazaré urbana, Jerusalém): '
                     'cômodos em volta de um pátio interno, escada externa para '
                     'o telhado/quarto alto, cisterna sob o pátio.',
        'comodos': [
            {'id': 'patio', 'nome': 'Pátio interno', 'x': 34, 'y': 22, 'w': 32, 'h': 28,
             'reconstruido': False,
             'ficha': 'Luz e ar para os cômodos; fogareiro, moinho e tear no dia a dia. '
                      'Era aqui que a lamparina procurava a dracma perdida.',
             'passagens': [[42, 15, 8]]},
            {'id': 'sala', 'nome': 'Sala de refeições', 'x': 8, 'y': 8, 'w': 26, 'h': 26,
             'reconstruido': False,
             'ficha': 'Refeições reclinadas em casas com recursos; em casa comum, '
                      'esteira e prato comum no pátio.',
             'passagens': [[42, 14, 15]]},
            {'id': 'dormir', 'nome': 'Quarto de dormir', 'x': 66, 'y': 8, 'w': 26, 'h': 26,
             'reconstruido': False,
             'ficha': 'Família inteira num cômodo, esteiras desenroladas à noite.',
             'passagens': [[42, 11, 7]]},
            {'id': 'despensa', 'nome': 'Despensa', 'x': 8, 'y': 36, 'w': 24, 'h': 28,
             'reconstruido': False,
             'ficha': 'Talhas e ânforas; azeite para lamparina e comida.',
             'passagens': [[40, 25, 4]]},
            {'id': 'escada', 'nome': 'Escada ao telhado', 'x': 68, 'y': 36, 'w': 24, 'h': 28,
             'reconstruido': True,
             'ficha': 'Escada externa de pedra ao telhado plano e ao quarto alto '
                      '(tracejado: reconstruída). Por ela subiram com o paralítico.',
             'passagens': [[41, 2, 4]]},
            {'id': 'entrada', 'nome': 'Entrada', 'x': 44, 'y': 52, 'w': 12, 'h': 12,
             'reconstruido': False,
             'ficha': 'Porta para a rua; "batei, e abrir-se-vos-á".',
             'passagens': [[42, 11, 9]]}
        ]
    },
    {
        'id': 'peristilo', 'nome': 'Residência rica com peristilo',
        'periodo': 'Elite helenístico-romana (séc. I a.C.–I d.C.)',
        'descricao': 'Casa de gente rica (Herodes, sumo sacerdotes, oficiais): '
                     'pátio com colunas (peristilo), sala de banquete (triclínio), '
                     'mosaicos, banhos e telhas de barro cozido.',
        'comodos': [
            {'id': 'peristilo', 'nome': 'Peristilo (pátio de colunas)', 'x': 30, 'y': 16, 'w': 40, 'h': 38,
             'reconstruido': False,
             'ficha': 'Colunata em volta de jardim/fonte; recepção de clientes e '
                      'demonstração de status.',
             'passagens': [[44, 24, 27]]},
            {'id': 'triclinio', 'nome': 'Triclínio (banquetes)', 'x': 8, 'y': 8, 'w': 20, 'h': 30,
             'reconstruido': False,
             'ficha': 'Divãs em U para banquetes reclinados; lugares de honra disputados.',
             'passagens': [[42, 14, 7]]},
            {'id': 'quartos', 'nome': 'Quartos', 'x': 72, 'y': 8, 'w': 20, 'h': 30,
             'reconstruido': False,
             'ficha': 'Quartos separados para família e hóspedes; servos dormiam '
                      'perto do serviço.',
             'passagens': [[43, 14, 2]]},
            {'id': 'banho', 'nome': 'Banho / mikveh', 'x': 8, 'y': 42, 'w': 20, 'h': 22,
             'reconstruido': True,
             'ficha': 'Banho de imersão ritual (mikveh) em casas judaicas ricas; '
                      'reconstruído de escavações (tracejado).',
             'passagens': [[41, 7, 4]]},
            {'id': 'servico', 'nome': 'Área de serviço', 'x': 72, 'y': 42, 'w': 20, 'h': 22,
             'reconstruido': False,
             'ficha': 'Cozinha, despensa e trabalho dos servos, longe do banquete.',
             'passagens': [[42, 17, 7]]},
            {'id': 'entrada', 'nome': 'Entrada / vestíbulo', 'x': 44, 'y': 56, 'w': 12, 'h': 10,
             'reconstruido': False,
             'ficha': 'Porteiro e espera de clientes; Pedro ficou junto à porta do '
                      'pátio do sumo sacerdote.',
             'passagens': [[43, 18, 16]]}
        ]
    }
]


def escolher_objetos(conn):
    objetos, faltantes = [], []
    for oid, nome, termos, ficha, passagens in OBJETOS:
        escolhido = None
        for termo in termos:
            rows = conn.execute(
                """SELECT titulo, museu, licenca, cultura, periodo, data_texto,
                          imagem_url, imagem_pequena_url, item_url, dimensoes,
                          ano_inicio, ano_fim
                   FROM ObjetosMuseus
                   WHERE titulo LIKE ? AND licenca LIKE 'CC0%'
                     AND imagem_url LIKE 'http%'
                     AND titulo NOT LIKE '%sword%' AND titulo NOT LIKE '%statuette%'
                   ORDER BY
                     CASE WHEN cultura LIKE '%Palestinian%' OR cultura LIKE '%Jewish%'
                               OR cultura LIKE '%Syrian%' OR cultura LIKE '%Roman%' THEN 0
                          WHEN cultura LIKE '%Cypriot%' OR cultura LIKE '%Greek%' THEN 1
                          ELSE 2 END,
                     CASE WHEN ano_inicio IS NOT NULL AND ano_inicio BETWEEN -1200 AND 300
                          THEN 0 ELSE 1 END
                   LIMIT 1""", (f'%{termo}%',)).fetchone()
            if rows:
                escolhido = rows
                break
        if not escolhido:
            faltantes.append(oid)
            continue
        (titulo, museu, licenca, cultura, periodo, data_texto, imagem_url,
         imagem_pequena_url, item_url, dimensoes, ano_inicio, ano_fim) = escolhido
        objetos.append({
            'id': oid, 'nome': nome, 'ficha': ficha, 'passagens': passagens,
            'foto': {
                'tituloOriginal': titulo, 'museu': museu, 'licenca': licenca,
                'cultura': cultura or '', 'periodo': periodo or '',
                'dataTexto': data_texto or '', 'imagemUrl': imagem_url,
                'imagemPequenaUrl': imagem_pequena_url or '',
                'itemUrl': item_url or '', 'dimensoes': dimensoes or ''
            }
        })
    return objetos, faltantes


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
    fonte = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else 'CasaCotidiano.ebapp'
    conn = sqlite3.connect(f'file:{fonte}?mode=ro', uri=True)
    objetos, faltantes = escolher_objetos(conn)
    conn.close()
    dados = {'casas': CASAS, 'objetos': objetos, 'estruturas': ESTRUTURAS,
             'objetosSemFotoReal': faltantes}
    manifesto = {
        'modulo': 'CasaCotidiano', 'item': 44,
        'conteudo': 'Três tipos de casa com planta clicável (rural de quatro cômodos, '
                    'urbana com pátio, residência rica com peristilo), objetos do '
                    'cotidiano com foto real CC0 e estruturas declaradas sem foto.',
        'fontes': [
            'Fotos: ObjetosMuseus do MoedasFotosMuseus (Met/Cleveland/Smithsonian), '
            'licença CC0-1.0, título/museu/cultura/período na legenda de cada objeto.',
            'Plantas: esquemas gerais dos tipos de casa escavados no Levante; '
            'elemento reconstruído vai tracejado na tela.',
            'Objeto sem foto real CC0 não entra no módulo (lista em objetosSemFotoReal).',
            'Passagens são referências; o texto exibido vem da versão escolhida no aparelho.'
        ],
        'licenca': 'Fotos CC0-1.0 dos museus indicados; textos curados para o Go Bible.'
    }
    size = make_ebapp(
        out, 'Casa e Cotidiano Bíblico', 'CasaCotidiano',
        'Plantas de casas antigas e objetos do dia a dia com foto real de museu. Módulo de Aplicações.',
        'Estúdio Visual → Casa e Cotidiano', dados, manifesto)
    print(out, size, 'bytes;', len(objetos), 'objetos com foto real; sem foto:', faltantes)
    for o in objetos:
        print(' -', o['id'], '|', o['foto']['tituloOriginal'], '|', o['foto']['cultura'],
              '|', o['foto']['periodo'], '|', o['foto']['licenca'])
