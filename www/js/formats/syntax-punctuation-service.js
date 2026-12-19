/**
 * Motor de Sintaxe e Pontuação (Item 12 do plano das 24 ferramentas,
 * 19/12/2026).
 *
 * A árvore sintática muda quando muda a pontuação/segmentação ou a
 * variante. Fontes reais, somente leitura: árvore e tokens da base do
 * Texto Original (macula-service), colações do módulo BibCrit_PT_ARC
 * (bibcrit-service) e leituras de manuscritos do CNTRManuscritos
 * (cntrDoVersiculo). Além disso, um catálogo curado dos casos
 * clássicos de pontuação/segmentação editorial, cada opção com a
 * origem declarada — manuscrito, edição moderna ou proposta de
 * comentarista. Pontuação em grego/hebraico antigo é, na regra,
 * decisão editorial moderna: a tela diz isso sempre.
 *
 * Sem caso clássico e sem variante sintática no versículo, devolve só
 * a árvore padrão e o aviso honesto — nunca inventa disputa.
 * Selos: origem da pontuação/leitura = Fato; árvore redesenhada =
 * Modelo; consequência interpretativa = Inferência.
 */
import { formatReference } from '../core/canon.js';
import { getMaculaVerseBundle } from './macula-service.js';
import { getBibCritVerseBundle } from './bibcrit-service.js';
import { cntrDoVersiculo } from './fontes-novas-service.js';

// Árvore simplificada do catálogo: [rótulo, [filhos]] ou texto-folha.
const T = (label, children) => ({ label, children: children || [] });

export const PUNCTUATION_CASES = Object.freeze([
  {
    book: 45, chapter: 9, verse: 5, verseEnd: 5,
    title: 'Romanos 9:5 — «Deus bendito» é Cristo ou doxologia ao Pai?',
    note: 'Os manuscritos antigos não trazem a pontuação moderna que decide a frase; vírgula ou ponto aqui é decisão editorial, e as edições modernas divergem.',
    options: [
      {
        id: 'rm95-cristo', label: '«Deus bendito» referido a Cristo',
        origin: 'Pontuação com vírgula após «sobre todos» (edições modernas, ex. a linha NA/UBS): a frase continua descrevendo Cristo.',
        segmentPt: '…dos quais é Cristo segundo a carne, o qual é sobre todos, Deus bendito eternamente. Amém.',
        tree: T('Oração relativa (ὁ ὢν…)', [
          T('Sujeito: Cristo (antecedente de ὁ ὢν)'),
          T('Predicado: ἐπὶ πάντων — sobre todos'),
          T('Aposto: θεὸς εὐλογητός — Deus bendito'),
          T('Adjunto: εἰς τοὺς αἰῶνας — eternamente')
        ])
      },
      {
        id: 'rm95-doxologia', label: 'Doxologia separada ao Pai',
        origin: 'Pontuação com ponto após «sobre todos» (proposta de comentaristas e algumas edições): fecha a frase sobre Cristo e abre louvor independente a Deus.',
        segmentPt: '…dos quais é Cristo segundo a carne, o qual é sobre todos. Deus seja bendito eternamente. Amém.',
        tree: T('Duas frases', [
          T('Frase 1: Cristo… ὁ ὢν ἐπὶ πάντων (sobre todos)'),
          T('Frase 2 (doxologia): θεὸς εὐλογητὸς εἰς τοὺς αἰῶνας')
        ])
      }
    ]
  },
  {
    book: 43, chapter: 1, verse: 3, verseEnd: 4,
    title: 'João 1:3-4 — onde fecha a frase: «o que foi feito»?',
    note: 'A ligação de ὃ γέγονεν (o que veio a ser) ao v. 3 ou ao v. 4 depende da pontuação editorial; testemunhos antigos e edições divergem.',
    options: [
      {
        id: 'jo13-fecho', label: 'Fecha no v. 3 (edições modernas)',
        origin: 'Ponto após ὃ γέγονεν, como nas edições modernas correntes (NA/UBS/SBLGNT).',
        segmentPt: '…sem ele nada do que foi feito se fez. Nele estava a vida…',
        tree: T('Duas frases', [
          T('v. 3: …οὐδὲ ἓν ὃ γέγονεν (nada do que foi feito)'),
          T('v. 4: ἐν αὐτῷ ζωὴ ἦν (nele estava a vida)')
        ])
      },
      {
        id: 'jo13-liga', label: 'Liga ao v. 4 (leitura antiga)',
        origin: 'Sem ponto após ὃ γέγονεν, como em testemunhos patrísticos e edições antigas: «o que foi feito» abre a frase seguinte.',
        segmentPt: '…sem ele nada se fez. O que foi feito, nele estava a vida…',
        tree: T('Frase do v. 4 com sujeito composto', [
          T('Sujeito: ὃ γέγονεν (o que foi feito)'),
          T('Predicado: ἐν αὐτῷ ζωὴ ἦν (nele era vida)')
        ])
      }
    ]
  },
  {
    book: 49, chapter: 1, verse: 4, verseEnd: 5,
    title: 'Efésios 1:4-5 — «em amor» fecha o v. 4 ou abre o v. 5?',
    note: 'ἐν ἀγάπῃ pode qualificar «santos e irrepreensíveis» (v. 4) ou o «predestinou» (v. 5); a vírgula das edições decide.',
    options: [
      {
        id: 'ef14-v4', label: '«Em amor» no v. 4',
        origin: 'Vírgula após ἐν ἀγάπῃ: o amor qualifica os eleitos («santos e irrepreensíveis em amor»).',
        segmentPt: '…para sermos santos e irrepreensíveis diante dele em amor, predestinando-nos…',
        tree: T('Finalidade (εἶναι ἡμᾶς…)', [
          T('Predicativo: ἁγίους καὶ ἀμώμους'),
          T('Adjunto: ἐν ἀγάπῃ (em amor)'),
          T('Particípio seguinte: προορίσας (predestinando)')
        ])
      },
      {
        id: 'ef14-v5', label: '«Em amor» no v. 5',
        origin: 'Vírgula antes de ἐν ἀγάπῃ: o amor qualifica a predestinação («em amor nos predestinou»).',
        segmentPt: '…para sermos santos e irrepreensíveis diante dele; em amor nos predestinou…',
        tree: T('Particípio προορίσας (predestinando)', [
          T('Adjunto: ἐν ἀγάπῃ (em amor)'),
          T('Complemento: ἡμᾶς εἰς υἱοθεσίαν')
        ])
      }
    ]
  },
  {
    book: 56, chapter: 2, verse: 13, verseEnd: 13,
    title: 'Tito 2:13 — «grande Deus e Salvador»: um ou dois?',
    note: 'Não é variante de letras: é segmentação. Um só artigo (τοῦ) governa «grande Deus e Salvador nosso Jesus Cristo».',
    options: [
      {
        id: 'tt213-um', label: 'Um só referente: Jesus Cristo',
        origin: 'Leitura pela construção de artigo único (τοῦ μεγάλου θεοῦ καὶ σωτῆρος ἡμῶν Ἰησοῦ Χριστοῦ): os dois títulos descrevem a mesma pessoa.',
        segmentPt: '…a manifestação da glória do grande Deus e Salvador nosso, Jesus Cristo.',
        tree: T('Sintagma nominal com artigo único', [
          T('τοῦ μεγάλου θεοῦ (do grande Deus)'),
          T('καὶ σωτῆρος ἡμῶν (e Salvador nosso)'),
          T('Aposto: Ἰησοῦ Χριστοῦ')
        ])
      },
      {
        id: 'tt213-dois', label: 'Dois referentes: Deus e Jesus',
        origin: 'Proposta de comentaristas que separam «do grande Deus» e «do Salvador nosso Jesus Cristo», suprindo um segundo artigo que o texto não traz.',
        segmentPt: '…a manifestação da glória do grande Deus e do nosso Salvador Jesus Cristo.',
        tree: T('Dois sintagmas coordenados', [
          T('τοῦ μεγάλου θεοῦ (do grande Deus)'),
          T('[τοῦ] σωτῆρος ἡμῶν Ἰησοῦ Χριστοῦ (artigo suprido)')
        ])
      }
    ]
  },
  {
    book: 50, chapter: 1, verse: 1, verseEnd: 1,
    title: 'Filipenses 1:1 — bispos e diáconos: aposto ou grupos à parte?',
    note: 'σὺν ἐπισκόποις καὶ διακόνοις pode ser aposto de «todos os santos» ou destinatários nomeados à parte; a pontuação das edições sugere uma das leituras.',
    options: [
      {
        id: 'fp11-aposto', label: 'Aposto de «todos os santos»',
        origin: 'Vírgula antes de σύν: bispos e diáconos estão dentro do grupo dos santos em Filipos.',
        segmentPt: '…a todos os santos em Cristo Jesus que estão em Filipos, com os bispos e diáconos.',
        tree: T('Destinatários', [
          T('πᾶσιν τοῖς ἁγίοις (todos os santos)'),
          T('Aposto: σὺν ἐπισκόποις καὶ διακόνοις')
        ])
      },
      {
        id: 'fp11-grupos', label: 'Grupos nomeados à parte',
        origin: 'Sem vírgula / com destaque: a saudação nomeia a comunidade e, dentro dela, suas lideranças como destinatários próprios.',
        segmentPt: '…a todos os santos… em Filipos, juntamente com os bispos e diáconos (destinatários nomeados).',
        tree: T('Destinatários coordenados', [
          T('πᾶσιν τοῖς ἁγίοις'),
          T('σὺν ἐπισκόποις καὶ διακόνοις (grupo à parte)')
        ])
      }
    ]
  },
  {
    book: 46, chapter: 7, verse: 1, verseEnd: 1,
    title: '1 Coríntios 7:1 — «bom é não tocar em mulher»: citação ou afirmação de Paulo?',
    note: 'As aspas são editoriais: os manuscritos não marcam citação. Parte dos comentaristas lê a frase como lema dos coríntios que Paulo passa a responder.',
    options: [
      {
        id: 'co71-citacao', label: 'Citação dos coríntios (aspas editoriais)',
        origin: 'Aspas de edições/traduções modernas que leem a frase como posição dos coríntios («escrevestes-me…»).',
        segmentPt: 'Quanto ao que me escrevestes: «Bom é ao homem não tocar em mulher». Mas, por causa da imoralidade…',
        tree: T('Discurso relatado', [
          T('Introdução: περὶ δὲ ὧν ἐγράψατε'),
          T('Citação: καλὸν ἀνθρώπῳ γυναικὸς μὴ ἅπτεσθαι'),
          T('Resposta de Paulo a partir do v. 2')
        ])
      },
      {
        id: 'co71-paulo', label: 'Afirmação do próprio Paulo',
        origin: 'Sem aspas: a frase é a tese de Paulo, qualificada nos versículos seguintes.',
        segmentPt: 'Quanto ao que me escrevestes, bom é ao homem não tocar em mulher; mas, por causa da imoralidade, cada um tenha a sua esposa…',
        tree: T('Afirmação + qualificação', [
          T('Tese: καλὸν ἀνθρώπῳ γυναικὸς μὴ ἅπτεσθαι'),
          T('Qualificação: διὰ δὲ τὰς πορνείας… (v. 2)')
        ])
      }
    ]
  },
  {
    book: 23, chapter: 40, verse: 3, verseEnd: 3,
    title: 'Isaías 40:3 — a voz clama no deserto, ou manda preparar no deserto?',
    note: 'A segmentação muda conforme a tradição: acentuação massorética e a citação nos Evangelhos pontuam a frase de modos diferentes.',
    options: [
      {
        id: 'is403-mt', label: '«Voz que clama: no deserto preparai» (segmentação hebraica)',
        origin: 'Acentuação do Texto Massorético: «no deserto» liga-se a «preparai o caminho».',
        segmentPt: 'Voz que clama: No deserto preparai o caminho do Senhor…',
        tree: T('Chamada', [
          T('קוֹל קוֹרֵא (voz que clama)'),
          T('בַּמִּדְבָּר פַּנּוּ דֶּרֶךְ (no deserto preparai o caminho)')
        ])
      },
      {
        id: 'is403-nt', label: '«Voz que clama no deserto: preparai» (citação no NT)',
        origin: 'Segmentação da Septuaginta retomada nos Evangelhos (Mt 3:3; Mc 1:3; Lc 3:4; Jo 1:23), aplicada a João Batista.',
        segmentPt: 'Voz que clama no deserto: Preparai o caminho do Senhor…',
        tree: T('Chamada', [
          T('φωνὴ βοῶντος ἐν τῇ ἐρήμῳ (voz que clama no deserto)'),
          T('ἑτοιμάσατε τὴν ὁδόν (preparai o caminho)')
        ])
      }
    ]
  },
  {
    book: 1, chapter: 1, verse: 1, verseEnd: 3,
    title: 'Gênesis 1:1-3 — oração independente ou temporal dependente?',
    note: 'A mesma sequência hebraica sustenta duas segmentações discutidas há séculos; a diferença está em onde a frase principal começa.',
    options: [
      {
        id: 'gn11-indep', label: 'V. 1 independente; v. 3 é a ação seguinte',
        origin: 'Segmentação tradicional: o v. 1 é frase completa, o v. 2 descreve a condição e o v. 3 traz a primeira ordem.',
        segmentPt: 'No princípio criou Deus os céus e a terra. A terra era sem forma e vazia… E disse Deus: Haja luz.',
        tree: T('Três frases', [
          T('v. 1: בְּרֵאשִׁית בָּרָא אֱלֹהִים (criou Deus)'),
          T('v. 2: circunstância (a terra era…)'),
          T('v. 3: וַיֹּאמֶר אֱלֹהִים (e disse Deus)')
        ])
      },
      {
        id: 'gn11-temp', label: 'Temporal dependente; a principal é o v. 3',
        origin: 'Proposta gramatical de comentaristas: בְּרֵאשִׁית בְּרֹא como «quando Deus começou a criar», com a frase principal no v. 3.',
        segmentPt: 'Quando Deus começou a criar os céus e a terra — a terra era sem forma e vazia… — disse Deus: Haja luz.',
        tree: T('Período único', [
          T('Subordinada temporal: בְּרֵאשִׁית בָּרָא אֱלֹהִים'),
          T('Parêntese: v. 2 (condição da terra)'),
          T('Principal: v. 3 וַיֹּאמֶר אֱלֹהִים')
        ])
      }
    ]
  }
]);

export function punctuationCaseFor(book, chapter, verse) {
  const b = Number(book) || 0;
  const c = Number(chapter) || 0;
  const v = Number(verse) || 0;
  return PUNCTUATION_CASES.find((item) => item.book === b
    && item.chapter === c && v >= item.verse && v <= item.verseEnd) || null;
}

function distinctCntrReadings(rows) {
  const seen = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const text = String(row.limpo || '').trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, { text, witnesses: [] });
    }
    const label = String(row.sigla || row.nome_pt || row.testemunha || '').trim();
    if (label) seen.get(key).witnesses.push(label);
  }
  return [...seen.values()];
}

/**
 * Reúne árvore atual, caso clássico (se houver), colações BibCrit do
 * versículo e leituras CNTR. Cada fonte degrada sozinha: módulo
 * ausente vira aviso em pt-BR naquela parte, nunca erro da tela.
 */
export async function getSyntaxPunctuation({ book = 45, chapter = 9, verse = 5 } = {}) {
  const b = Number(book) || 45;
  const c = Math.max(1, Number(chapter) || 1);
  const v = Math.max(1, Number(verse) || 1);
  const refPt = formatReference(b, c, v);
  const classic = punctuationCaseFor(b, c, v);

  // Teto de espera por fonte: módulo ausente/ilegível degrada aquela
  // parte com aviso, nunca deixa a tela em carregamento eterno.
  const withTimeout = (promise, fallback) => Promise.race([
    promise,
    new Promise((resolve) => { setTimeout(() => resolve(fallback), 10000); })
  ]);
  const [bundle, bibcrit, cntrRows] = await Promise.all([
    withTimeout(getMaculaVerseBundle(b, c, v).catch(() => null), null),
    withTimeout(getBibCritVerseBundle(b, c, v).catch(() => null), null),
    withTimeout(
      cntrDoVersiculo(b, c, v).catch((err) => ({ __error: String((err && err.message) || err || '') })),
      { __error: 'tempo esgotado ao ler o módulo CNTRManuscritos' }
    )
  ]);

  const tokens = bundle && bundle.available ? bundle.tokens : [];
  const treeRoot = bundle && bundle.syntaxTree ? bundle.syntaxTree.root : null;
  const collations = bibcrit && bibcrit.available && bibcrit.hasVerse
    ? bibcrit.collations : [];
  const cntrError = cntrRows && cntrRows.__error ? cntrRows.__error : '';
  const cntrReadings = cntrError ? [] : distinctCntrReadings(cntrRows);

  // Opções de leitura: caso clássico manda; sem ele, variante do
  // BibCrit/CNTR gera nó alternativo sobre a árvore atual; sem nada,
  // só a leitura padrão com aviso honesto.
  const options = [];
  if (classic) {
    classic.options.forEach((opt) => options.push({ ...opt, kind: 'classico' }));
  }
  options.push({
    id: 'padrao',
    label: classic ? 'Árvore atual da base (Texto Original)' : 'Leitura atual (árvore da base)',
    origin: `Segmentação da edição da base do Texto Original${bundle && bundle.edition ? ` (${bundle.edition})` : ''} — pontuação editorial moderna, não dos manuscritos antigos.`,
    segmentPt: '',
    tree: null,
    kind: 'padrao'
  });
  if (!classic) {
    collations.forEach((col, i) => {
      const readings = (col.witnesses || [])
        .map((w) => w.readingText).filter(Boolean);
      options.push({
        id: `bibcrit-${i}`,
        label: `Variante: ${col.title}`,
        origin: `Colação do módulo BibCrit_PT_ARC (${col.categoryPt || 'colação crítica'}). Testemunhas: ${(col.witnesses || []).map((w) => w.labelPt || w.code).filter(Boolean).join('; ') || 'não listadas'}.`,
        segmentPt: readings.length
          ? `Leituras registradas: ${readings.join(' · ')}`
          : (col.summaryDisplay || ''),
        tree: null,
        highlightText: readings.join(' '),
        kind: 'variante'
      });
    });
    if (!collations.length && cntrReadings.length > 1) {
      cntrReadings.slice(0, 4).forEach((reading, i) => {
        options.push({
          id: `cntr-${i}`,
          label: `Leitura de manuscrito ${i + 1} (CNTR)`,
          origin: `Testemunhas CNTR: ${reading.witnesses.join(', ') || 'não nomeadas'}.`,
          segmentPt: reading.text,
          tree: null,
          highlightText: reading.text,
          kind: 'variante'
        });
      });
    }
  }

  const hasDispute = Boolean(classic) || options.some((o) => o.kind === 'variante');
  return {
    book: b, chapter: c, verse: v, refPt,
    available: Boolean(bundle && bundle.available),
    edition: bundle ? bundle.edition || '' : '',
    isRtl: b <= 39,
    tokens,
    originalText: tokens.filter((t) => !t.isImplicit).map((t) => t.surface).join(' '),
    treeRoot,
    clauseCount: bundle && bundle.syntaxTree ? bundle.syntaxTree.clauseCount : 0,
    clauseDepth: bundle && bundle.syntaxTree ? bundle.syntaxTree.clauseDepth : 0,
    editionDiff: bundle ? bundle.editionDiff : null,
    classic,
    options,
    hasDispute,
    collations,
    bibcritMissing: bibcrit && !bibcrit.available ? (bibcrit.missingMessage || '') : '',
    cntrReadings,
    cntrError
  };
}
