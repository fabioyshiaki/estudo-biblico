#!/usr/bin/env python3
"""Gera ClimaAgricola.ebapp (Item 45 — Agricultura e Calendário).

Dados curados de ciclos agrícolas gerais do Levante antigo:
- Base textual: festas e estações de Lv 23 / Dt 16, chuvas iniciais e
  tardias de Dt 11:14, calendário de Gezer (séc. X a.C.) como
  testemunha antiga do ritmo plantio/colheita.
- Chuva por região/mês é nível qualitativo (0-3) de médias
  climáticas modernas da região — MODELO, declarado na tela; nunca
  apresentado como medição antiga.
- Culturas com solo/água/ferramentas/estação e passagens (referência;
  o texto vem da versão escolhida no aparelho).

Uso: python3 scripts/build-clima-agricola.py [saida.ebapp]
"""
import json, os, sqlite3, sys

MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
         'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']

# chuva 0-3 por mês (jan-dez), nível qualitativo de média moderna
REGIOES = [
    {
        'id': 'galileia', 'nome': 'Galileia',
        'descricao': 'Colinas verdes e lago de água doce; chuvas relativamente abundantes e solos férteis de basalto e calcário.',
        'chuva': [3, 3, 2, 1, 0, 0, 0, 0, 0, 1, 2, 3],
        'notas': 'Chuvas iniciais em out–nov preparam a semeadura; tardias em mar–abr enchem o grão.'
    },
    {
        'id': 'planicie-costeira', 'nome': 'Planície Costeira',
        'descricao': 'Faixa plana junto ao Mediterrâneo (Saron, Filístia); solos aluviais profundos e brisa marítima.',
        'chuva': [3, 2, 2, 1, 0, 0, 0, 0, 0, 1, 2, 3],
        'notas': 'Trigo e cevada em larga escala; dunas e pântanos limitam trechos.'
    },
    {
        'id': 'terras-altas', 'nome': 'Terras Altas de Judá e Samaria',
        'descricao': 'Montanhas de calcário com terraços; solo fino sobre rocha — o cenário clássico da parábola do semeador.',
        'chuva': [3, 3, 2, 1, 0, 0, 0, 0, 0, 1, 2, 3],
        'notas': 'Terraços seguram solo e água; cisternas guardam a chuva do inverno para o verão seco.'
    },
    {
        'id': 'vale-jordao', 'nome': 'Vale do Jordão',
        'descricao': 'Depressão quente abaixo do nível do mar; irrigação do rio e de fontes permite culturas de calor.',
        'chuva': [2, 2, 1, 0, 0, 0, 0, 0, 0, 0, 1, 2],
        'notas': 'Tamareiras e bálsamo em Jericó; colheitas mais cedo que nas montanhas.'
    },
    {
        'id': 'negueve', 'nome': 'Negueve',
        'descricao': 'Deserto ao sul; agricultura de escoamento (runoff) e pastoreio de rebanhos entre poços.',
        'chuva': [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1],
        'notas': 'Chuva escassa e irregular; um ano seco força migração com os rebanhos (Gn 12:10; 26:1).'
    }
]

# ciclo geral por mês gregoriano (jan-dez)
CICLO = [
    {'plantio': [], 'colheita': ['azeitona (fim)'], 'trabalho': 'Poda de videiras e figueiras; chuva forte enche cisternas.'},
    {'plantio': [], 'colheita': [], 'trabalho': 'Floração da amendoeira; ervas daninhas crescem com o grão.'},
    {'plantio': ['linho (fim)'], 'colheita': [], 'trabalho': 'Chuvas tardias enchem o grão; cordeiros nascem.'},
    {'plantio': [], 'colheita': ['cevada', 'linho'], 'trabalho': 'Primícias da cevada (Páscoa); debulha começa nas terras baixas.'},
    {'plantio': [], 'colheita': ['trigo'], 'trabalho': 'Colheita do trigo até Pentecostes; eira a todo vapor.'},
    {'plantio': [], 'colheita': ['trigo (fim)', 'uvas verdes'], 'trabalho': 'Vindima inicial; tosquia das ovelhas.'},
    {'plantio': [], 'colheita': ['uvas', 'figos'], 'trabalho': 'Vindima plena; secagem de figos e passas.'},
    {'plantio': [], 'colheita': ['uvas (fim)', 'figos', 'romãs'], 'trabalho': 'Lagares cheios; armazenamento do vinho novo.'},
    {'plantio': [], 'colheita': ['romãs', 'tâmaras', 'azeitona (início)'], 'trabalho': 'Colheita de outono e Festa dos Tabernáculos; terra espera a chuva.'},
    {'plantio': ['trigo', 'cevada'], 'colheita': ['azeitona'], 'trabalho': 'Chuvas iniciais amolecem a terra; arar e semear.'},
    {'plantio': ['trigo', 'cevada', 'linho'], 'colheita': ['azeitona'], 'trabalho': 'Semeadura principal; prensas de azeite trabalhando.'},
    {'plantio': ['trigo (fim)'], 'colheita': ['azeitona'], 'trabalho': 'Fim da semeadura; inverno chuvoso e frio nas montanhas.'}
]

MESES_HEBRAICOS = [
    {'num': 1, 'nome': 'Nisã (Abibe)', 'gregoriano': 'Mar–Abr', 'festas': ['Páscoa', 'Pães Asmos', 'Primícias']},
    {'num': 2, 'nome': 'Iar (Zive)', 'gregoriano': 'Abr–Mai', 'festas': ['Segunda Páscoa']},
    {'num': 3, 'nome': 'Sivã', 'gregoriano': 'Mai–Jun', 'festas': ['Pentecostes (Semanas)']},
    {'num': 4, 'nome': 'Tamuz', 'gregoriano': 'Jun–Jul', 'festas': []},
    {'num': 5, 'nome': 'Ave', 'gregoriano': 'Jul–Ago', 'festas': []},
    {'num': 6, 'nome': 'Elul', 'gregoriano': 'Ago–Set', 'festas': []},
    {'num': 7, 'nome': 'Tisri (Etanim)', 'gregoriano': 'Set–Out', 'festas': ['Trombetas', 'Dia da Expiação', 'Tabernáculos']},
    {'num': 8, 'nome': 'Marquesvã (Bul)', 'gregoriano': 'Out–Nov', 'festas': []},
    {'num': 9, 'nome': 'Quisleu', 'gregoriano': 'Nov–Dez', 'festas': ['Dedicação (Hanucá)']},
    {'num': 10, 'nome': 'Tebete', 'gregoriano': 'Dez–Jan', 'festas': []},
    {'num': 11, 'nome': 'Sebate', 'gregoriano': 'Jan–Fev', 'festas': []},
    {'num': 12, 'nome': 'Adar', 'gregoriano': 'Fev–Mar', 'festas': ['Purim']}
]

CULTURAS = [
    {'id': 'trigo', 'nome': 'Trigo', 'solo': 'Solos profundos de vale e terraços bem cuidados',
     'agua': 'Depende das chuvas iniciais (semeadura) e tardias (enchimento do grão)',
     'ferramentas': 'Arado de madeira com relha, foice, eira, joeira e mó',
     'estacao': 'Semeia out–dez; colhe mai–jun',
     'descricao': 'Grão nobre do pão; a colheita do trigo marca Pentecostes.',
     'passagens': [[8, 12, 17], [42, 22, 31], [43, 12, 24]]},
    {'id': 'cevada', 'nome': 'Cevada', 'solo': 'Tolera solo fino e seco melhor que o trigo',
     'agua': 'Amadurece com menos chuva; primeira colheita do ano',
     'ferramentas': 'Foice e eira; grão de pobre e ração animal',
     'estacao': 'Semeia out–nov; colhe abr (Primícias)',
     'descricao': 'Pão dos pobres e medida de valor em Rute; cinco pães de cevada em Jo 6.',
     'passagens': [[8, 1, 22], [43, 6, 9], [26, 4, 9]]},
    {'id': 'oliveira', 'nome': 'Oliveira', 'solo': 'Encostas de calcário, mesmo pedregosas',
     'agua': 'Raiz profunda; vive de chuva de inverno guardada no solo',
     'ferramentas': 'Vara para bater os ramos, prensa de azeite, talhas',
     'estacao': 'Colhe out–dez; poda no inverno',
     'descricao': 'Azeite para comida, luz, unção e remédio; árvore de décadas.',
     'passagens': [[5, 8, 8], [45, 11, 17], [56, 5, 14]]},
    {'id': 'videira', 'nome': 'Videira', 'solo': 'Encostas ensolaradas com terraços e muros de pedra',
     'agua': 'Chuva de inverno; verão seco concentra o açúcar',
     'ferramentas': 'Podão, lagar escavado na rocha, odres e talhas',
     'estacao': 'Poda jan–fev; vindima jul–set',
     'descricao': 'Vinha cercada, torre e lagar são a imagem de Is 5 e Mt 21.',
     'passagens': [[23, 5, 2], [40, 21, 33], [43, 15, 1]]},
    {'id': 'figueira', 'nome': 'Figueira', 'solo': 'Perto de casas e caminhos; sombra generosa',
     'agua': 'Raízes buscam água profunda; duas safras possíveis',
     'ferramentas': 'Colheita à mão; secagem em esteiras (pasta de figos)',
     'estacao': 'Figos verdes jun; maduros ago–set',
     'descricao': '"Debaixo da figueira" é imagem de paz e segurança (Mq 4:4).',
     'passagens': [[33, 4, 4], [41, 11, 13], [43, 1, 48]]},
    {'id': 'roma', 'nome': 'Romãzeira', 'solo': 'Jardins e pomares irrigados ou de encosta',
     'agua': 'Precisa de água regular para encher o fruto',
     'ferramentas': 'Colheita à mão no outono',
     'estacao': 'Floresce na primavera; colhe ago–out',
     'descricao': 'Fruto da terra prometida e ornamento do templo (1Rs 7).',
     'passagens': [[5, 8, 8], [11, 7, 18], [22, 4, 3]]},
    {'id': 'tamareira', 'nome': 'Tamareira', 'solo': 'Oásis e vale quente com água subterrânea',
     'agua': 'Raiz na água, copa no sol — ditado dos oásis',
     'ferramentas': 'Escalada do tronco; polinização manual',
     'estacao': 'Colhe set–out',
     'descricao': 'Jericó, "cidade das palmeiras"; tâmaras secas viajavam longe.',
     'passagens': [[19, 92, 12], [5, 34, 3], [43, 12, 13]]},
    {'id': 'linho', 'nome': 'Linho', 'solo': 'Terras baixas úmidas e margens irrigadas',
     'agua': 'Muita água na germinação e no curtume das fibras',
     'ferramentas': 'Arrancado à mão, macerado, batido e fiado',
     'estacao': 'Semeia nov–mar; colhe abr',
     'descricao': 'Fibra do tecido fino sacerdotal e das mortalhas; Raabe esconde os espias sob talos de linho.',
     'passagens': [[6, 2, 6], [2, 28, 39], [43, 19, 40]]}
]

REBANHOS = {
    'descricao': 'Ovelhas e cabras pastam o restolho depois da colheita e as encostas no verão; '
                 'no inverno ficam perto dos povoados. Cordeiros nascem no fim do inverno; '
                 'a tosquia marca festa e pagamento (1Sm 25).',
    'passagens': [[19, 23, 1], [42, 15, 4], [9, 25, 4]]
}

SEMEADOR = {
    'titulo': 'O semeador (Mc 4) no solo das Terras Altas',
    'texto': 'Nas montanhas de calcário o solo é uma camada fina sobre a rocha: onde a rocha aflora, '
             'a semente germina rápido com a umidade superficial e seca sem raiz quando o sol aperta — '
             'o "solo pedregoso". Caminhos batidos entre terraços são o "à beira do caminho"; '
             'espinhos são as bordas não capinadas. A semeadura espera as chuvas iniciais (out–nov) '
             'amolecerem a terra dura do verão; sem chuva inicial, não há plantio.',
    'passagens': [[41, 4, 3], [41, 4, 26], [5, 11, 14]]
}

DADOS = {
    'meses': MESES,
    'regioes': REGIOES,
    'ciclo': CICLO,
    'mesesHebraicos': MESES_HEBRAICOS,
    'culturas': CULTURAS,
    'rebanhos': REBANHOS,
    'semeador': SEMEADOR,
    'chuvaLegenda': ['sem chuva', 'chuva escassa', 'chuva moderada', 'chuva forte']
}

MANIFESTO = {
    'modulo': 'ClimaAgricola',
    'item': 45,
    'conteudo': 'Ciclos agrícolas por região (Galileia, Planície Costeira, Terras Altas, Vale do Jordão, Negueve), '
                'chuvas iniciais/tardias em nível qualitativo, meses hebraicos/gregorianos, culturas e rebanhos.',
    'fontes': [
        'Base textual: Lv 23 e Dt 16 (festas e colheitas), Dt 11:14 (chuva inicial e tardia), '
        'calendário de Gezer (ritmo antigo de plantio/colheita).',
        'Níveis de chuva por região/mês: médias climáticas modernas da região, em faixa qualitativa — '
        'modelo de aproximação, declarado na tela; não é medição antiga.',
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
    out = sys.argv[1] if len(sys.argv) > 1 else 'ClimaAgricola.ebapp'
    size = make_ebapp(
        out, 'Clima e Agricultura Bíblica', 'ClimaAgricola',
        'Roda do ano produtivo: regiões, chuvas iniciais/tardias, plantio, colheita, festas e culturas. Módulo de Aplicações.',
        'Estúdio Visual → Agricultura e Calendário', DADOS, MANIFESTO)
    print(out, size, 'bytes')
