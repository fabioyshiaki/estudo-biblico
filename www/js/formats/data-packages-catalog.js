/**
 * Catálogo de pacotes de dados opcionais baixáveis (Semântica, Categorização e Tópicos).
 *
 * Auditoria de 16/12/2026 dos 16 bancos indicados pelo Fabio: só entram aqui os
 * aprovados com licença clara, URL oficial estável e valor sem repetir o que o
 * app já tem. Os descartados e motivos estão no manual e no AGENTS.md §4.10.
 *
 * Cada pacote: baixar só por toque, extrair no aparelho, guardar no IndexedDB
 * e usar offline. Crédito/licença exibidos na tela de pacotes e nas aplicações.
 */

// Abreviações inglesas usadas pelo índice de Nave -> número do livro (1-66).
const NAVE_BOOK_ABBR = {
  Ge: 1, Ex: 2, Le: 3, Nu: 4, De: 5, Jos: 6, Jud: 7, Ru: 8, '1Sa': 9, '2Sa': 10,
  '1Ki': 11, '2Ki': 12, '1Ch': 13, '2Ch': 14, Ezr: 15, Ne: 16, Es: 17, Job: 18,
  Ps: 19, Pr: 20, Ec: 21, So: 22, Isa: 23, Jer: 24, La: 25, Eze: 26, Da: 27,
  Ho: 28, Joe: 29, Am: 30, Ob: 31, Jon: 32, Mic: 33, Na: 34, Hab: 35, Zep: 36,
  Hag: 37, Zec: 38, Mal: 39, Mt: 40, Mr: 41, Lu: 42, Joh: 43, Ac: 44, Ro: 45,
  '1Co': 46, '2Co': 47, Ga: 48, Eph: 49, Php: 50, Col: 51, '1Th': 52, '2Th': 53,
  '1Ti': 54, '2Ti': 55, Tit: 56, Phm: 57, Heb: 58, Jas: 59, '1Pe': 60, '2Pe': 61,
  '1Jo': 62, '2Jo': 63, '3Jo': 64, Jude: 65, Re: 66
};

/** Converte "Ex32:19,25; Mt14:6" em [{book, chapter, verse}] (primeiro versículo de cada trecho). */
export function parseNaveRefs(text) {
  const refs = [];
  String(text || '').split(';').forEach((part) => {
    const m = /^\s*([1-3]?[A-Za-z]+)\s*(\d+):(\d+)/.exec(part);
    if (!m) return;
    const book = NAVE_BOOK_ABBR[m[1]];
    if (!book) return;
    refs.push({ book, chapter: Number(m[2]), verse: Number(m[3]) });
  });
  return refs;
}

function normalizeNave(rows) {
  const topics = new Map(); // id -> {id, name, code}
  const categories = new Map(); // subId -> label
  const subtopics = [];
  rows.forEach((row) => {
    const cells = String(row._raw || '').split('\t');
    if (row._file === 'topics') {
      // id \t NOME \t $$T0001327
      if (cells.length >= 2) topics.set(cells[0], { id: cells[0], name: cells[1].trim(), code: (cells[2] || '').trim() });
    } else if (row._file === 'categories') {
      // topicId \t subId \t rótulo \t ordem \t $$T...
      if (cells.length >= 3) categories.set(cells[1], cells[2].trim());
    } else if (row._file === 'subtopics') {
      // topicId \t subId \t ? \t descrição \t ? \t $$T... \t referências
      if (cells.length >= 7) {
        subtopics.push({
          topicId: cells[0],
          subId: cells[1],
          label: categories.get(cells[1]) || cells[3].trim(),
          description: cells[3].trim(),
          refsText: cells[6].trim(),
          refs: parseNaveRefs(cells[6])
        });
      }
    }
  });
  // Um registro por tópico, com seus subtópicos — consulta rápida offline.
  const byTopic = new Map();
  subtopics.forEach((sub) => {
    if (!byTopic.has(sub.topicId)) byTopic.set(sub.topicId, []);
    byTopic.get(sub.topicId).push(sub);
  });
  const records = [];
  topics.forEach((topic) => {
    const subs = byTopic.get(topic.id) || [];
    records.push({
      id: topic.id,
      name: topic.name,
      code: topic.code,
      subtopics: subs.map((s) => ({
        label: s.label,
        description: s.description,
        refsText: s.refsText,
        refs: s.refs
      })),
      refCount: subs.reduce((acc, s) => acc + s.refs.length, 0)
    });
  });
  return records.sort((a, b) => a.name.localeCompare(b.name));
}

function normalizeHekhal(rows) {
  // O endpoint devolve um objeto único; extractPackageRecords o entrega como
  // registros {_key, value} ou objeto — aqui remontamos as listas úteis.
  const root = {};
  rows.forEach((row) => {
    if (row && row._key) root[row._key] = row.value !== undefined ? row.value : row;
  });
  const chakirot = Array.isArray(root.chakirot) ? root.chakirot : [];
  const holders = Array.isArray(root.holders) ? root.holders : [];
  const passages = Array.isArray(root.passages) ? root.passages : [];
  const records = chakirot.map((c) => ({ kind: 'chakirah', ...c }));
  holders.forEach((h) => records.push({ kind: 'holder', ...h }));
  passages.forEach((p) => records.push({ kind: 'passage', ...p }));
  return records;
}

function normalizeStructuredScripture(rows) {
  return rows
    .filter((row) => row && (row.passage || row.id))
    .map((row) => ({
      id: String(row.id || row.passage || ''),
      passage: String(row.passage || ''),
      temporal: String(row.temporal || ''),
      text: String(row.text || ''),
      theology: String(row.theology || ''),
      humanMeaning: String(row.human_meaning || row.humanMeaning || ''),
      questions: String(row.questions || '')
    }));
}

function normalizeTinyVirtues(rows) {
  return rows.map((row) => {
    if (row && row.virtue && row.tradition && row.definition) {
      return {
        kind: 'virtue',
        id: String(row.id || ''),
        tradition: String(row.tradition || ''),
        listName: String(row.list_name || ''),
        virtue: String(row.virtue || ''),
        virtueKind: String(row.kind || ''),
        definition: String(row.definition || '')
      };
    }
    // História/dilema: mantém texto e os rótulos mais fortes.
    const labels = [];
    const rawLabels = row && row.virtue_labels && typeof row.virtue_labels === 'object'
      ? row.virtue_labels : {};
    Object.entries(rawLabels).forEach(([key, value]) => {
      const signed = value && typeof value === 'object' ? Number(value.signed) : Number(value);
      if (Number.isFinite(signed) && Math.abs(signed) >= 0.5) {
        labels.push({ key, signed });
      }
    });
    labels.sort((a, b) => Math.abs(b.signed) - Math.abs(a.signed));
    return {
      kind: 'story',
      id: String((row && row.id) || ''),
      story: String((row && row.story) || ''),
      actor: String((row && row.actor) || ''),
      act: String((row && row.act) || ''),
      tradition: String((row && row.tradition) || ''),
      source: String((row && row.source) || ''),
      labels: labels.slice(0, 8)
    };
  }).filter((r) => r.kind === 'virtue' || r.story);
}

export const DATA_PACKAGES_CATALOG = Object.freeze([
  {
    id: 'nave-topicos',
    title: 'Índice Tópico de Nave (tópicos e passagens)',
    description: 'O clássico índice tópico de Orville Nave: milhares de tópicos com subtópicos e referências bíblicas, para buscar passagens por tema e ver os tópicos de um versículo. Nomes dos tópicos em inglês, como na obra original.',
    sourceUrl: 'https://github.com/rdtaylorjr/ecce',
    license: 'Obra de Nave em domínio público (arquivos do JustVerses.com)',
    credit: "Orville J. Nave, Nave's Topical Bible; arquivos do JustVerses.com, indicados pelo projeto ecce",
    sizeBytes: 3880937,
    recordCount: 4673,
    format: 'zip',
    entryPattern: '(topics|categories|subtopics)\.txt$',
    innerFormat: 'tsv-raw',
    // ATENÇÃO: http:// de propósito — o JustVerses só serve HTTP (o HTTPS
    // fecha a conexão vazio; conferido em 16/12/2026: esta URL responde
    // 200, 3.880.937 bytes, SHA-256 abaixo confere). Por isso o download
    // vai pelo caminho nativo (MapReader.downloadDataPackage, fora da
    // WebView: sem conteúdo misto/CORS), com exceção de texto claro só
    // para www.justverses.com (network_security_config.xml) e integridade
    // garantida pelo SHA-256 antes de instalar. Não "corrigir" para https.
    downloadUrl: 'http://www.justverses.com/downloads/zips/nave.zip',
    sha256: '4e41e97b2f035c723b98bbac88a5ef39e306bece6c1cf8d10edb97d31bc3cc8a',
    normalize: normalizeNave
  },
  {
    id: 'hekhal-desacordos',
    title: 'Hekhal Chakirot (desacordos teológicos entre tradições)',
    description: 'Mapa das grandes linhas de desacordo teológico nas tradições abraâmicas (judaísmo, cristianismo e islamismo): cada questão, quem sustenta cada posição e as passagens citadas. Material provisório assistido por IA, sem adjudicar nenhuma posição.',
    sourceUrl: 'https://hekhal.org/topology',
    downloadUrl: 'https://hekhal.org/data/topology.json',
    license: 'CC BY-SA 4.0',
    credit: 'Hekhal Chakirot (hekhal.org)',
    sizeBytes: 200000,
    format: 'json',
    normalize: normalizeHekhal
  },
  {
    id: 'structured-scripture',
    title: 'Passagens em camadas (Structured Scripture for AI)',
    description: 'Oito passagens-chave anotadas em camadas — o que aconteceu, o que significa teologicamente, o que significa para a vida e perguntas para refletir. Conteúdo em inglês, em notação simbólica e sem fontes citadas por anotação: use como molde de estudo, não como autoridade.',
    sourceUrl: 'https://huggingface.co/datasets/monetise/Structured-Scripture-for-AI',
    downloadUrl: 'https://huggingface.co/datasets/monetise/Structured-Scripture-for-AI/resolve/main/dataset.jsonl',
    license: 'MIT (estrutura de anotação); texto bíblico em domínio público',
    credit: 'Structured Scripture for AI (DOI 10.5281/zenodo.19630962)',
    sizeBytes: 60500,
    recordCount: 8,
    format: 'jsonl',
    normalize: normalizeStructuredScripture
  },
  {
    id: 'tiny-virtues-virtudes',
    title: 'Virtudes e vícios de nove tradições (tiny-virtues)',
    description: 'As virtudes e vícios de nove tradições (cristã, estoica, budista e outras) em 569 registros de listas, com definição de cada uma, para comparar como cada tradição entende coragem, humildade, generosidade etc. Definições em inglês.',
    sourceUrl: 'https://huggingface.co/datasets/wassname/tiny-virtues',
    license: 'CC BY 4.0',
    credit: 'tiny-virtues (wassname)',
    sizeBytes: 57405,
    recordCount: 569,
    rowsApi: { dataset: 'wassname/tiny-virtues', config: 'virtues', split: 'train', total: 569 },
    normalize: normalizeTinyVirtues
  },
]);

export function getDataPackageById(id) {
  return DATA_PACKAGES_CATALOG.find((pkg) => pkg.id === id) || null;
}
