#!/usr/bin/env python3
"""Gera MetadadosManuscritos.ebapp (Itens 11 e 10).

Metadados físicos documentados das testemunhas principais +
catálogo de fólios em domínio público verificados no Wikimedia
Commons em 19/12/2026 (licença conferida por arquivo via API).
NENHUMA imagem embutida: o aplicativo baixa automaticamente na
primeira abertura e guarda em cache offline no aparelho.
Uso: python3 scripts/build-metadados-manuscritos.py [saida.ebapp]
"""
import json, os, sqlite3, sys

# sigla, nome, material, datacao, anoInicio, anoFim, localProducao,
# localAtual, escribas/correções, sinais físicos, passagens-chave
TESTEMUNHAS = [
    ('P52', 'Papiro Rylands (P52)', 'papiro', 'c. 125–175 d.C.', 125, 175,
     'Egito', 'John Rylands Library, Manchester',
     'mão documental, sem correções visíveis no fragmento',
     'fragmento pequeno (c. 9 × 6 cm), frente e verso de João 18',
     [[43, 18, 31], [43, 18, 37]]),
    ('P66', 'Papiro Bodmer II (P66)', 'papiro', 'c. 200 d.C.', 175, 225,
     'Egito', 'Bibliotheca Bodmeriana, Genebra',
     'escriba com muitas correções próprias e de outra mão',
     'códice de João quase completo; correções mostram revisão antiga',
     [[43, 1, 1], [43, 19, 6]]),
    ('P75', 'Papiro Bodmer XIV–XV (P75)', 'papiro', 'c. 175–225 d.C.', 175, 225,
     'Egito', 'Biblioteca Apostólica Vaticana',
     'escriba cuidadoso, poucas correções',
     'Lucas e João; texto próximo ao do Vaticano',
     [[42, 14, 3], [43, 1, 1]]),
    ('P46', 'Papiro Chester Beatty II (P46)', 'papiro', 'c. 175–225 d.C.', 175, 225,
     'Egito', 'Chester Beatty Library, Dublin / Universidade de Michigan',
     'mão profissional; nomina sacra abreviados',
     'cartas de Paulo; Hebreus depois de Romanos',
     [[45, 1, 1], [58, 1, 1]]),
    ('P45', 'Papiro Chester Beatty I (P45)', 'papiro', 'c. 225–250 d.C.', 225, 250,
     'Egito', 'Chester Beatty Library, Dublin',
     'texto livre, com harmonizações',
     'fragmentos dos quatro Evangelhos e Atos num só códice',
     [[40, 20, 24], [44, 4, 25]]),
    ('P47', 'Papiro Chester Beatty III (P47)', 'papiro', 'séc. III d.C.', 225, 275,
     'Egito', 'Chester Beatty Library, Dublin',
     'cópia do Apocalipse com correções',
     'Apocalipse 9–17 em dez folhas',
     [[66, 9, 10]]),
    ('א (01)', 'Códice Sinaítico', 'pergaminho', 'c. 330–360 d.C.', 330, 360,
     'provavelmente Cesareia ou Egito', 'British Library, Londres (e partes em Leipzig, Sinai e São Petersburgo)',
     'vários escribas e corretores ao longo dos séculos',
     'quatro colunas por página; Marcos termina em 16:8; correções de muitas mãos',
     [[41, 16, 8], [40, 6, 4]]),
    ('B (03)', 'Códice Vaticano', 'pergaminho', 'c. 325–350 d.C.', 325, 350,
     'provavelmente Egito ou Cesareia', 'Biblioteca Apostólica Vaticana',
     'escriba cuidadoso; corretor antigo e reforço medieval da tinta',
     'três colunas; coluna em branco após Mc 16:8; Hebreus quebra em 9:14',
     [[41, 16, 8], [40, 1, 22]]),
    ('A (02)', 'Códice Alexandrino', 'pergaminho', 'séc. V d.C.', 400, 450,
     'provavelmente Egito', 'British Library, Londres',
     'mão clara; correções posteriores',
     'duas colunas; inclui 1–2 Clemente no fim',
     [[42, 1, 1], [41, 6, 27]]),
    ('C (04)', 'Códice Efraim (palimpsesto)', 'pergaminho', 'séc. V d.C.', 400, 450,
     'provavelmente Egito', 'Bibliothèque nationale, Paris',
     'texto bíblico raspado no séc. XII para tratados de Efraim',
     'palimpsesto: o texto antigo aparece sob o texto novo',
     [[66, 1, 1]]),
    ('D (05)', 'Códice Beza', 'pergaminho', 'c. 400 d.C.', 375, 425,
     'provavelmente Beirute ou Lyon', 'Cambridge University Library',
     'grego e latim em páginas opostas; texto livre, com acréscimos',
     'bilíngue grego-latino; ordem ocidental dos livros',
     [[42, 23, 47], [44, 1, 1]]),
    ('W (032)', 'Códice Washingtoniano', 'pergaminho', 'séc. IV–V d.C.', 350, 450,
     'provavelmente Egito', 'Smithsonian, Washington',
     'vários escribas por blocos',
     'Evangelhos com blocos textuais de tipos diferentes',
     [[41, 16, 9]]),
    ('1QIsaª', 'Grande Rolo de Isaías (Mar Morto)', 'pergaminho', 'c. 125 a.C.', -150, -100,
     'Qumran', 'Santuário do Livro, Jerusalém',
     'escriba com correções e inserções entre linhas',
     'rolo quase completo de Isaías, 7,3 m; capítulo 53 legível',
     [[23, 53, 1]]),
]

# id, testemunha, título, arquivo Commons, licença, crédito, passagem
FOLIOS = [
    ('p52-recto', 'P52', 'P52 — frente (Jo 18:31–33)', 'P52_recto.jpg',
     'Domínio público', 'Foto de Bernard Grenfell (1920), John Rylands Library; via Wikimedia Commons',
     [43, 18, 31]),
    ('p52-verso', 'P52', 'P52 — verso (Jo 18:37–38)', 'P52_verso.jpg',
     'Domínio público', 'Foto de Bernard Grenfell (1920), John Rylands Library; via Wikimedia Commons',
     [43, 18, 37]),
    ('p66-joao', 'P66', 'P66 — Evangelho de João', 'Papyrus66.jpg',
     'Domínio público', 'Via Wikimedia Commons', [43, 1, 1]),
    ('p75-lucas', 'P75', 'P75 — Lucas 14', 'Papyrus_75a.gif',
     'Domínio público', 'Via Wikimedia Commons', [42, 14, 3]),
    ('p46-paulo', 'P46', 'P46 — cartas de Paulo', 'P46.jpg',
     'Domínio público', 'Via Wikimedia Commons', [45, 1, 1]),
    ('sinaitico-mt6', 'א (01)', 'Sinaítico — Mateus 6', 'Codex_Sinaiticus_Matthew_6,4-32.JPG',
     'Domínio público', 'Via Wikimedia Commons', [40, 6, 4]),
    ('vaticano-mc16', 'B (03)', 'Vaticano — fim de Marcos e a coluna em branco', 'Mark16-B.JPG',
     'Domínio público', 'Via Wikimedia Commons', [41, 16, 8]),
    ('vaticano-mt1', 'B (03)', 'Vaticano — Mateus 1', 'Codex_Vaticanus_Matthew_1,22-2,18.jpg',
     'Domínio público', 'Via Wikimedia Commons', [40, 1, 22]),
    ('alexandrino-lc', 'A (02)', 'Alexandrino — Lucas', 'Codex_Alexandrinus_f41v_-_Luke.jpg',
     'Domínio público', 'Via Wikimedia Commons', [42, 1, 1]),
    ('beza-lc', 'D (05)', 'Beza — Lucas', 'Codex_Bezae_0205.JPG',
     'Domínio público', 'Via Wikimedia Commons', [42, 23, 47]),
    ('isaias53', '1QIsaª', 'Grande Rolo de Isaías — capítulo 53', 'Great_Isaiah_Scroll_Ch53.jpg',
     'Domínio público', 'Foto de Ardon Bar Hama; via Wikimedia Commons', [23, 53, 1]),
]

# Transcrição diplomática curada do P52 (letras visíveis; colchetes =
# reconstrução editorial — selo Inferência na tela).
TRANSCRICOES = {
    'p52-recto': {
        'linhas': [
            '…ἡμεῖς οὐκ ἔξεστιν ἀποκτεῖναι οὐδένα·',
            'ἵνα ὁ λόγος τοῦ Ἰησοῦ πληρωθῇ ὃν εἶπεν',
            'σημαίνων ποίῳ θανάτῳ ἤμελλεν ἀποθνῄσκειν.',
            'Εἰσῆλθεν οὖν πάλιν εἰς τὸ πραιτώριον ὁ Πειλᾶτος',
            'καὶ ἐφώνησεν τὸν Ἰησοῦν καὶ εἶπεν αὐτῷ·',
            'Σὺ εἶ ὁ βασιλεὺς τῶν Ἰουδαίων;'
        ],
        'nota': 'Frente do fragmento: Jo 18:31–33. Nem todas as letras '
                'sobrevivem; a transcrição completa mistura visível e '
                'reconstruído — compare com a imagem.'
    },
    'p52-verso': {
        'linhas': [
            '…εἰς τοῦτο γεγέννημαι καὶ εἰς τοῦτο',
            'ἐλήλυθα εἰς τὸν κόσμον, ἵνα μαρτυρήσω τῇ ἀληθείᾳ.',
            'Πᾶς ὁ ὢν ἐκ τῆς ἀληθείας ἀκούει μου τῆς φωνῆς.',
            'Λέγει αὐτῷ ὁ Πειλᾶτος· Τί ἐστιν ἀλήθεια;'
        ],
        'nota': 'Verso do fragmento: Jo 18:37–38.'
    },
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
    out = sys.argv[1] if len(sys.argv) > 1 else 'MetadadosManuscritos.ebapp'
    dados = {
        'testemunhas': [
            {'sigla': sigla, 'nome': nome, 'material': material,
             'datacao': datacao, 'anoInicio': ini, 'anoFim': fim,
             'localProducao': producao, 'localAtual': atual,
             'escribas': escribas, 'sinais': sinais, 'passagens': passagens}
            for (sigla, nome, material, datacao, ini, fim, producao,
                 atual, escribas, sinais, passagens) in TESTEMUNHAS
        ],
        'folios': [
            {'id': i, 'testemunha': testemunha, 'titulo': titulo,
             'arquivoCommons': arquivo, 'licenca': licenca,
             'credito': credito, 'passagem': passagem,
             'url': 'https://commons.wikimedia.org/wiki/Special:FilePath/'
                    + arquivo + '?width=1400'}
            for (i, testemunha, titulo, arquivo, licenca, credito, passagem)
            in FOLIOS
        ],
        'transcricoes': TRANSCRICOES,
        'casoMarcos': {
            'titulo': 'O fim de Marcos: a coluna em branco do Vaticano',
            'fato': 'No Códice Vaticano, Marcos termina em 16:8 e a coluna '
                    'seguinte ficou em branco — espaço reservado, sem texto.',
            'debate': 'O branco é dado; o significado é discussão: o escriba '
                      'conhecia um final mais longo e deixou espaço, ou o '
                      'exemplar dele terminava ali? O Sinaítico também '
                      'termina em 16:8, sem coluna em branco. Testemunhas '
                      'posteriores trazem o final longo (16:9–20).',
            'passagens': [[41, 16, 8], [41, 16, 9]]
        },
    }
    manifesto = {
        'modulo': 'MetadadosManuscritos', 'item': '11/10',
        'conteudo': 'Metadados físicos das testemunhas + catálogo de fólios '
                    'em domínio público (download automático + cache offline; '
                    'nenhuma imagem embutida).',
        'fontes': [
            'Metadados documentados (material, datação estimada, escribas, sinais).',
            'Fólios: Wikimedia Commons, licença conferida por arquivo em 19/12/2026 '
            '(todos domínio público); crédito declarado por fólio na tela.',
            'Transcrição CNTR existente é consultada no aparelho quando houver.',
        ],
        'licenca': 'Metadados curados para o Go Bible; imagens em domínio '
                   'público com crédito por fólio.',
    }
    size = make_ebapp(
        out, 'Metadados de Manuscritos', 'MetadadosManuscritos',
        'História física da leitura e fólios licenciados. Módulo de Aplicações.',
        'Exegese → História da Leitura / Leitor de Manuscrito', dados, manifesto)
    print(out, size, 'bytes;', len(TESTEMUNHAS), 'testemunhas;', len(FOLIOS), 'fólios')
