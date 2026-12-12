/**
 * Motor Off-line de Marcação por Cores e Compilação Determinística do Criador MySword (v3).
 * - 100% off-line (0 tokens de IA) para extrair páginas de PDF/EPUB/DOCX/TXT, limpar ruídos
 *   (capa, ficha catalográfica, sumário, cabeçalhos, rodapés, números de página, índices finais)
 *   e aplicar marcações preliminares por cores.
 * - Regra absoluta: TUDO que não tiver marcação (`tag === 'none'`) NÃO entra no módulo final.
 * - Compila determinística e fielmente os 3 tipos de módulos MySword:
 *   • Bíblia (`.bbl.mybible`)
 *   • Comentário (`.cmt.mybible`) — suporta versículo único, porção ou capítulo inteiro sem versículo
 *   • Dicionário (`.dct.mybible`) — suporta introdução, termos, definições e links cruzados entre verbetes
 */

import { nativeBridge } from '../bridge/native-bridge.js';
import { extractPdfTextPages } from './library-pdf-ocr-service.js';
import { resolveBookIdFlexible } from './mysword-builder-engine.js';

export const MARKUP_PALETTES = Object.freeze({
  bible: [
    {
      id: 'intro',
      label: 'Introdução',
      short: 'Intro',
      color: '#7c3aed',
      bg: 'rgba(124, 58, 237, 0.14)',
      desc: 'Texto introdutório da Bíblia ou do livro (vira nota de introdução).'
    },
    {
      id: 'book_name',
      label: 'Nome do Livro',
      short: 'Livro',
      color: '#2563eb',
      bg: 'rgba(37, 99, 235, 0.15)',
      desc: 'Nome do livro bíblico (ex.: Gênesis, Salmos, Mateus).'
    },
    {
      id: 'chapter_num',
      label: 'Nº Capítulo',
      short: 'Cap.',
      color: '#059669',
      bg: 'rgba(5, 150, 105, 0.15)',
      desc: 'Número do capítulo ou salmo (ex.: Capítulo 1, Salmo 23).'
    },
    {
      id: 'verse_num',
      label: 'Nº Versículo',
      short: 'Vers.',
      color: '#d97706',
      bg: 'rgba(217, 119, 6, 0.16)',
      desc: 'Número do versículo (ex.: 1, 2, 14) que inicia cada versículo.'
    },
    {
      id: 'verse_text',
      label: 'Texto do Versículo',
      short: 'Texto',
      color: '#0d9488',
      bg: 'rgba(13, 148, 136, 0.14)',
      desc: 'Conteúdo bíblico do versículo propriamente dito.'
    },
    {
      id: 'section_title',
      label: 'Subtítulo / Perícope',
      short: 'Subtítulo',
      color: '#4f46e5',
      bg: 'rgba(79, 70, 229, 0.14)',
      desc: 'Opcional: título de seção/perícope (ex.: O Sermão do Monte).'
    },
    {
      id: 'footnote',
      label: 'Nota / Referência',
      short: 'Nota',
      color: '#be185d',
      bg: 'rgba(190, 24, 93, 0.13)',
      desc: 'Opcional: nota explicativa curta vinculada ao versículo.'
    },
    {
      id: 'none',
      label: 'Sem marca (Borracha)',
      short: 'Desmarcar',
      color: '#64748b',
      bg: 'transparent',
      desc: 'Remove a marcação — o trecho NÃO entrará no módulo final.'
    }
  ],

  commentary: [
    {
      id: 'intro',
      label: 'Introdução',
      short: 'Intro',
      color: '#7c3aed',
      bg: 'rgba(124, 58, 237, 0.14)',
      desc: 'Introdução geral da obra ou introdução do livro bíblico.'
    },
    {
      id: 'book_name',
      label: 'Nome do Livro',
      short: 'Livro',
      color: '#2563eb',
      bg: 'rgba(37, 99, 235, 0.15)',
      desc: 'Nome do livro bíblico comentado (ex.: Romanos, João).'
    },
    {
      id: 'chapter_num',
      label: 'Nº Capítulo',
      short: 'Cap.',
      color: '#059669',
      bg: 'rgba(5, 150, 105, 0.15)',
      desc: 'Número do capítulo (ex.: Capítulo 3). Sem versículo, vincula ao capítulo todo.'
    },
    {
      id: 'verse_ref',
      label: 'Versículo(s) / Porção',
      short: 'Ref. Vers.',
      color: '#d97706',
      bg: 'rgba(217, 119, 6, 0.16)',
      desc: 'Versículo único ou porção (ex.: v. 16, vv. 1–12, 3:16-18). Opcional.'
    },
    {
      id: 'comment_text',
      label: 'Texto do Comentário',
      short: 'Comentário',
      color: '#0d9488',
      bg: 'rgba(13, 148, 136, 0.14)',
      desc: 'Explicação e comentário daquela porção ou capítulo.'
    },
    {
      id: 'section_title',
      label: 'Subtítulo da Seção',
      short: 'Subtítulo',
      color: '#4f46e5',
      bg: 'rgba(79, 70, 229, 0.14)',
      desc: 'Opcional: subtítulo destacado dentro do comentário.'
    },
    {
      id: 'none',
      label: 'Sem marca (Borracha)',
      short: 'Desmarcar',
      color: '#64748b',
      bg: 'transparent',
      desc: 'Remove a marcação — o trecho NÃO entrará no módulo final.'
    }
  ],

  dictionary: [
    {
      id: 'intro',
      label: 'Introdução',
      short: 'Intro',
      color: '#7c3aed',
      bg: 'rgba(124, 58, 237, 0.14)',
      desc: 'Texto introdutório da obra (entra como verbete "Introdução").'
    },
    {
      id: 'term',
      label: 'Termo / Verbete',
      short: 'Termo',
      color: '#2563eb',
      bg: 'rgba(37, 99, 235, 0.15)',
      desc: 'Palavra ou nome que abre o verbete do dicionário (ex.: Ágape, Aliança).'
    },
    {
      id: 'definition',
      label: 'Explicação / Definição',
      short: 'Explicação',
      color: '#0d9488',
      bg: 'rgba(13, 148, 136, 0.14)',
      desc: 'Corpo de texto com a explicação completa do termo.'
    },
    {
      id: 'see_also',
      label: 'Link para Outro Termo',
      short: 'Link Termo',
      color: '#d97706',
      bg: 'rgba(217, 119, 6, 0.16)',
      desc: 'Remissiva ou referência a outro verbete (ex.: "Veja Graça", "Cf. Aliança").'
    },
    {
      id: 'sub_heading',
      label: 'Subtítulo / Etimologia',
      short: 'Subtítulo',
      color: '#4f46e5',
      bg: 'rgba(79, 70, 229, 0.14)',
      desc: 'Opcional: etimologia ou subtítulo interno dentro do verbete.'
    },
    {
      id: 'none',
      label: 'Sem marca (Borracha)',
      short: 'Desmarcar',
      color: '#64748b',
      bg: 'transparent',
      desc: 'Remove a marcação — o trecho NÃO entrará no módulo final.'
    }
  ]
});

export function getPaletteForKind(kind) {
  return MARKUP_PALETTES[kind] || MARKUP_PALETTES.dictionary;
}

export function getTagMeta(kind, tagId) {
  const pal = getPaletteForKind(kind);
  return pal.find((t) => t.id === tagId) || pal[pal.length - 1];
}

export function getDefaultBodyTagForKind(kind) {
  if (kind === 'bible') return 'verse_text';
  if (kind === 'commentary') return 'comment_text';
  return 'definition';
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function makeSegId(pageNumber, idx) {
  return `p${pageNumber}_s${idx}_${Math.random().toString(36).slice(2, 6)}`;
}

// ============================================================================
// 1. EXTRAÇÃO OFF-LINE ROBUSTA DE PÁGINAS (PDF / EPUB / DOCX / TXT)
// ============================================================================

export async function extractDocumentPagesOffline(filePath, { onProgress = () => {} } = {}) {
  const cleanPath = String(filePath || '').trim();
  if (!cleanPath) throw new Error('Nenhum arquivo selecionado.');

  const extMatch = cleanPath.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';

  if (ext === 'pdf') {
    onProgress({ pct: 5, message: 'Lendo estrutura do PDF off-line...' });
    // Primeira leitura para saber total de páginas
    let firstRes = null;
    try {
      firstRes = await extractPdfTextPages(cleanPath, {
        startPage: 1,
        endPage: 20,
        useOcrFallback: false
      });
    } catch (err) {
      firstRes = null;
    }

    if (firstRes && firstRes.ok && Number(firstRes.totalPages) > 0) {
      const totalPages = Number(firstRes.totalPages);
      const rawPages = [];
      const pushBatch = (pagesArr) => {
        if (!Array.isArray(pagesArr)) return;
        for (const p of pagesArr) {
          if (!p) continue;
          rawPages.push({
            pageNumber: Number(p.pageNumber) || (rawPages.length + 1),
            text: String(p.text || '')
          });
        }
      };

      pushBatch(firstRes.pages);
      const CHUNK = 25;
      for (let start = 21; start <= totalPages; start += CHUNK) {
        const end = Math.min(totalPages, start + CHUNK - 1);
        const pct = Math.min(72, Math.round(5 + (start / totalPages) * 65));
        onProgress({ pct, message: `Extraindo texto do PDF (págs. ${start}–${end} de ${totalPages})...` });
        const chunkRes = await extractPdfTextPages(cleanPath, {
          startPage: start,
          endPage: end,
          useOcrFallback: false
        }).catch(() => null);
        if (chunkRes && chunkRes.ok) {
          pushBatch(chunkRes.pages);
        }
      }

      rawPages.sort((a, b) => a.pageNumber - b.pageNumber);
      return {
        format: 'pdf',
        totalPages: rawPages.length || totalPages,
        pages: rawPages
      };
    }
  }

  // Fallback para PDF ou extração direta de EPUB/DOCX/HTML/MD/TXT
  onProgress({ pct: 25, message: `Extraindo texto de .${(ext || 'doc').toUpperCase()} off-line...` });
  const docRes = await nativeBridge.msbExtractDocument(cleanPath);
  if (!docRes || !docRes.ok) {
    throw new Error((docRes && docRes.error) || 'Não foi possível ler o texto deste arquivo.');
  }
  const list = Array.isArray(docRes.pages) ? docRes.pages : [];
  return {
    format: docRes.format || ext,
    totalPages: list.length,
    pages: list.map((p, idx) => ({
      pageNumber: Number(p.pageNumber) || (idx + 1),
      text: String(p.text || '')
    }))
  };
}

// ============================================================================
// 2. CLASSIFICADOR HEURÍSTICO OFF-LINE (LIMPEZA + PRÉ-MARCAÇÃO POR CORES)
// ============================================================================

function normalizeHeaderKey(line) {
  return String(line || '')
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isStandalonePageNumber(line) {
  const s = String(line || '').trim();
  if (!s || s.length > 24) return false;
  if (/^[-–—•·|\s]*\d{1,4}[-–—•·|\s]*$/.test(s)) return true;
  if (/^(?:p\.?|p[áa]g\.?|p[áa]gina|page)\s*\d{1,4}$/i.test(s)) return true;
  if (/^[-–—\s]*[ivxlcdm]{1,6}[-–—\s]*$/i.test(s) && s.replace(/[^a-z]/gi, '').length <= 5) return true;
  return false;
}

function isCatalogOrFrontNoisePage(pageText, pageIdx, totalPages) {
  const low = String(pageText || '').toLowerCase();
  if (!low.trim()) return true;

  // Ficha catalográfica / direitos autorais
  if (
    /\bisbn\b|copyright|©|todos os direitos reservados|all rights reserved|dados internacionais de cataloga|cataloging-in-publication|cdu\s+\d|cdd\s+\d|impresso no brasil|printed in/i.test(low)
  ) {
    return true;
  }

  // Sumário / Índice (muitas linhas com pontinhos + número no fim)
  const lines = low.split('\n').map((l) => l.trim()).filter(Boolean);
  const tocLineCount = lines.filter((l) => /\.{3,}\s*\d{1,4}$|\s+\d{1,4}$/.test(l) && l.length < 110).length;
  if (lines.length >= 4 && (tocLineCount / lines.length) >= 0.45 && (pageIdx < Math.max(25, totalPages * 0.12) || /sum[áa]rio|contents|[íi]ndice/i.test(low))) {
    return true;
  }

  // Dedicatória / agradecimentos / siglas / colaboradores no início
  if (pageIdx < Math.max(20, totalPages * 0.12)) {
    const firstLine = lines[0] || '';
    if (/^(dedicat[óo]ria|agradecimentos|colaboradores|abreviaturas|abrevia[çc][õo]es|siglas|nota do editor|nota dos editores|sobre o autor|sum[áa]rio|contents|pref[áa]cio do editor)\b/i.test(firstLine)) {
      return true;
    }
    // Capa ou folha de rosto muito curta (<= 4 linhas curtas)
    if (pageIdx < 4 && lines.length <= 5 && low.length < 220 && !/introdu[çc][ãa]o|g[êe]nesis|mateus/i.test(low)) {
      return true;
    }
  }

  // Fim do livro: bibliografia / índice remissivo / notas finais
  if (pageIdx > totalPages * 0.85 && totalPages >= 15) {
    const firstLine = lines[0] || '';
    if (/^(bibliografia|refer[êe]ncias bibliogr[áa]ficas|[íi]ndice remissivo|[íi]ndice de assuntos|[íi]ndice onom[áa]stico|ap[êe]ndice|sobre o autor|colof[ãa]o)\b/i.test(firstLine)) {
      return true;
    }
  }

  return false;
}

function detectRepeatingHeaderFooterKeys(rawPages) {
  const freq = new Map();
  const minRepeat = Math.max(3, Math.floor(rawPages.length * 0.08));
  for (const p of rawPages) {
    const lines = String(p.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const edges = [lines[0], lines[1], lines[lines.length - 1], lines[lines.length - 2]].filter(Boolean);
    const seen = new Set();
    for (const ln of edges) {
      if (ln.length > 90) continue;
      const key = normalizeHeaderKey(ln);
      if (key.length < 3 || seen.has(key)) continue;
      seen.add(key);
      freq.set(key, (freq.get(key) || 0) + 1);
    }
  }
  const repeating = new Set();
  for (const [k, count] of freq.entries()) {
    if (count >= minRepeat) repeating.add(k);
  }
  return repeating;
}

function splitPageLinesToParagraphs(lines) {
  const out = [];
  let buf = '';
  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed) {
      if (buf) {
        out.push(buf);
        buf = '';
      }
      continue;
    }
    if (!buf) {
      buf = trimmed;
      continue;
    }
    // Verifica se a nova linha começa novo bloco estrutural (versículo, capítulo, título, verbete)
    const startsNewBlock =
      /^\d{1,3}\s+[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ“"‘'(]/.test(trimmed) ||
      /^(cap[íi]tulo|salmo|livro|parte|se[çc][ãa]o|introdu[çc][ãa]o|v\.|vv\.)\b/i.test(trimmed) ||
      (trimmed.length <= 55 && trimmed === trimmed.toUpperCase() && /[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ]{3,}/.test(trimmed)) ||
      buf.length <= 60;

    if (startsNewBlock) {
      out.push(buf);
      buf = trimmed;
    } else if (buf.endsWith('-') && !buf.endsWith(' -')) {
      buf = buf.slice(0, -1) + trimmed;
    } else {
      buf = `${buf} ${trimmed}`;
    }
  }
  if (buf) out.push(buf);
  return out;
}

function parseChapterHeading(line) {
  const s = String(line || '').trim();
  const m = s.match(/^(?:cap[íi]tulo|cap\.?|salmo|sl\.?|chapter)\s+(\d{1,3})\b/i);
  if (m) return Number(m[1]);
  if (/^\d{1,3}$/.test(s)) {
    const n = Number(s);
    if (n >= 1 && n <= 150) return n;
  }
  return 0;
}

function parseCommentaryVerseRef(line) {
  const s = String(line || '').trim();
  if (!s || s.length > 90) return null;

  // Ex.: "3:16-18", "3.16–18", "v. 16", "vv. 1-12", "Versículos 1 a 8", "1–12", "16."
  const mFull = s.match(/^(?:cap\.?\s*)?(\d{1,3})\s*[:.,]\s*(\d{1,3})(?:\s*[-–—a]\s*(\d{1,3}))?\b/i);
  if (mFull) {
    return {
      chapter: Number(mFull[1]),
      fromVerse: Number(mFull[2]),
      toVerse: mFull[3] ? Number(mFull[3]) : Number(mFull[2]),
      matchLen: mFull[0].length
    };
  }
  const mV = s.match(/^(?:vv?\.?|vers[íi]culos?|vers\.?)\s*(\d{1,3})(?:\s*[-–—a]\s*(\d{1,3}))?\b/i);
  if (mV) {
    return {
      chapter: 0,
      fromVerse: Number(mV[1]),
      toVerse: mV[2] ? Number(mV[2]) : Number(mV[1]),
      matchLen: mV[0].length
    };
  }
  const mRange = s.match(/^(\d{1,3})\s*[-–—]\s*(\d{1,3})(?:\s*[.:)\]]|\s|$)/);
  if (mRange) {
    const a = Number(mRange[1]);
    const b = Number(mRange[2]);
    if (a >= 1 && a <= 176 && b >= a && b <= 176) {
      return { chapter: 0, fromVerse: a, toVerse: b, matchLen: mRange[0].length };
    }
  }
  return null;
}

function splitBibleParagraphToSegments(text, pageNumber, startIdx) {
  const segs = [];
  let idx = startIdx;
  const s = String(text || '').trim();
  if (!s) return segs;

  // Detecta múltiplos versículos na mesma linha: ex. "1 No princípio... 2 A terra era..."
  const re = /(?:^|\s)(\d{1,3})\s+(?=[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ“"‘'(«])/g;
  const matches = [];
  let m;
  while ((m = re.exec(s)) !== null) {
    const num = Number(m[1]);
    if (num >= 1 && num <= 176) {
      const numStart = m.index + (m[0].startsWith(' ') ? 1 : 0);
      matches.push({ num, numStr: m[1], numStart, textStart: re.lastIndex });
    }
  }

  if (!matches.length) {
    segs.push({ id: makeSegId(pageNumber, idx++), text: s, tag: 'verse_text' });
    return segs;
  }

  if (matches[0].numStart > 0) {
    const lead = s.slice(0, matches[0].numStart).trim();
    if (lead) segs.push({ id: makeSegId(pageNumber, idx++), text: lead, tag: 'verse_text' });
  }

  for (let i = 0; i < matches.length; i += 1) {
    const cur = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].numStart : s.length;
    segs.push({ id: makeSegId(pageNumber, idx++), text: cur.numStr, tag: 'verse_num' });
    const vText = s.slice(cur.textStart, nextStart).trim();
    if (vText) {
      segs.push({ id: makeSegId(pageNumber, idx++), text: vText, tag: 'verse_text' });
    }
  }
  return segs;
}

function isLikelyDictionaryTermLine(line) {
  const s = String(line || '').trim();
  if (!s || s.length < 2 || s.length > 56) return false;
  if (/^\d+$/.test(s)) return false;
  if (/[?!;]$/.test(s)) return false;
  // Todo em caixa alta (ex.: ÁGAPE, ALIANÇA)
  if (s === s.toUpperCase() && /[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ]{2,}/.test(s) && s.split(/\s+/).length <= 5) {
    return true;
  }
  // Curto sem ponto final, 1-3 palavras capitalizadas
  const words = s.split(/\s+/);
  if (words.length <= 3 && !s.endsWith('.') && /^[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ]/.test(s) && s.length <= 36) {
    return true;
  }
  return false;
}

function classifySinglePageOffline(rawText, pageNumber, pageIdx, totalPages, kind, repeatingKeys, ctxState) {
  const rawLines = String(rawText || '').split(/\r?\n/);
  const noisePage = isCatalogOrFrontNoisePage(rawText, pageIdx, totalPages);

  // Filtra apenas linhas vazias mas mantém cada linha visível como segmento (ruído fica tag='none')
  const cleanedLines = [];
  const edgeNoiseSet = new Set();

  const nonEmptyIndices = [];
  rawLines.forEach((ln, idx) => {
    if (ln.trim()) nonEmptyIndices.push(idx);
  });

  const firstIdx = nonEmptyIndices[0] ?? -1;
  const secondIdx = nonEmptyIndices[1] ?? -1;
  const lastIdx = nonEmptyIndices[nonEmptyIndices.length - 1] ?? -1;
  const penultIdx = nonEmptyIndices[nonEmptyIndices.length - 2] ?? -1;

  for (let i = 0; i < rawLines.length; i += 1) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) {
      cleanedLines.push('');
      continue;
    }
    const isEdge = i === firstIdx || i === secondIdx || i === lastIdx || i === penultIdx;
    const isNumPage = isEdge && isStandalonePageNumber(trimmed);
    const isRep = isEdge && repeatingKeys.has(normalizeHeaderKey(trimmed));
    // Rodapé numérico solto nas últimas 3 linhas
    const isFoot = i >= rawLines.length - 3 && /^\d{1,3}\s+(?:cf\.|ver|veja|ibidem|op\.\s*cit\.|nota)/i.test(trimmed);

    if (isNumPage || isRep || isFoot) {
      edgeNoiseSet.add(trimmed);
      cleanedLines.push(`__NOISE__${trimmed}`);
    } else {
      cleanedLines.push(trimmed);
    }
  }

  const blocks = splitPageLinesToParagraphs(cleanedLines);
  const segments = [];
  let segSeq = 0;

  for (const blk of blocks) {
    if (blk.startsWith('__NOISE__')) {
      segments.push({
        id: makeSegId(pageNumber, segSeq++),
        text: blk.slice('__NOISE__'.length),
        tag: 'none'
      });
      continue;
    }

    if (noisePage) {
      segments.push({
        id: makeSegId(pageNumber, segSeq++),
        text: blk,
        tag: 'none'
      });
      continue;
    }

    // Detecta cabeçalho de Introdução
    if (/^(introdu[çc][ãa]o|introdu[çc][ãa]o geral|apresenta[çc][ãa]o|pref[áa]cio)\b/i.test(blk) && blk.length <= 60) {
      ctxState.inIntro = true;
      segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'intro' });
      continue;
    }

    if (kind === 'bible') {
      const bookId = blk.length <= 45 ? resolveBookIdFlexible(blk, 0) : 0;
      if (bookId > 0 && blk.split(/\s+/).length <= 5) {
        ctxState.inIntro = false;
        ctxState.startedContent = true;
        ctxState.curBook = bookId;
        segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'book_name' });
        continue;
      }
      const chNum = parseChapterHeading(blk);
      if (chNum > 0 && blk.length <= 30 && ctxState.curBook > 0) {
        ctxState.inIntro = false;
        ctxState.startedContent = true;
        segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'chapter_num' });
        continue;
      }
      if (ctxState.inIntro && !ctxState.startedContent) {
        segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'intro' });
        continue;
      }
      if (ctxState.startedContent) {
        if (blk.length <= 75 && !/^\d/.test(blk) && !/[.;?!]$/.test(blk)) {
          segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'section_title' });
        } else {
          const vSegs = splitBibleParagraphToSegments(blk, pageNumber, segSeq);
          segSeq += vSegs.length;
          segments.push(...vSegs);
        }
      } else {
        segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'none' });
      }
      continue;
    }

    if (kind === 'commentary') {
      const bookId = blk.length <= 48 ? resolveBookIdFlexible(blk, 0) : 0;
      if (bookId > 0 && blk.split(/\s+/).length <= 5) {
        ctxState.inIntro = false;
        ctxState.startedContent = true;
        ctxState.curBook = bookId;
        segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'book_name' });
        continue;
      }
      const chNum = parseChapterHeading(blk);
      if (chNum > 0 && blk.length <= 36) {
        ctxState.inIntro = false;
        ctxState.startedContent = true;
        segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'chapter_num' });
        continue;
      }
      const vRef = parseCommentaryVerseRef(blk);
      if (vRef) {
        ctxState.inIntro = false;
        ctxState.startedContent = true;
        const refPart = blk.slice(0, vRef.matchLen).trim();
        const restPart = blk.slice(vRef.matchLen).replace(/^[\s.:–—-]+/, '').trim();
        segments.push({ id: makeSegId(pageNumber, segSeq++), text: refPart, tag: 'verse_ref' });
        if (restPart) {
          segments.push({ id: makeSegId(pageNumber, segSeq++), text: restPart, tag: 'comment_text' });
        }
        continue;
      }
      if (ctxState.inIntro && !ctxState.startedContent) {
        segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'intro' });
        continue;
      }
      if (ctxState.startedContent) {
        if (blk.length <= 68 && !/[.;?!]$/.test(blk)) {
          segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'section_title' });
        } else {
          segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'comment_text' });
        }
      } else {
        segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'none' });
      }
      continue;
    }

    // Dicionário
    if (ctxState.inIntro && !ctxState.startedContent && !isLikelyDictionaryTermLine(blk)) {
      segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'intro' });
      continue;
    }

    // Padrão "TERMO — explicação" ou "TERMO. Explicação" na mesma linha
    const inlineTermMatch = blk.match(/^([A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][A-ZÁÀÂÃÉÊÍÓÔÕÚÇ0-9\s,'()-]{1,42}?)\s*(?:—|–|:|\.\s+)(.+)$/);
    if (inlineTermMatch && inlineTermMatch[1].trim().split(/\s+/).length <= 5) {
      ctxState.inIntro = false;
      ctxState.startedContent = true;
      const termTxt = inlineTermMatch[1].trim();
      const bodyTxt = inlineTermMatch[2].trim();
      segments.push({ id: makeSegId(pageNumber, segSeq++), text: termTxt, tag: 'term' });
      if (/^(?:veja|ver|cf\.?|v\.|vide|veja tamb[ée]m)\s+/i.test(bodyTxt) && bodyTxt.length <= 80) {
        segments.push({ id: makeSegId(pageNumber, segSeq++), text: bodyTxt, tag: 'see_also' });
      } else {
        segments.push({ id: makeSegId(pageNumber, segSeq++), text: bodyTxt, tag: 'definition' });
      }
      continue;
    }

    if (isLikelyDictionaryTermLine(blk)) {
      ctxState.inIntro = false;
      ctxState.startedContent = true;
      segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'term' });
      continue;
    }

    if (ctxState.startedContent) {
      if (/^(?:veja|ver|cf\.?|v\.|vide|veja tamb[ée]m)\s+/i.test(blk) && blk.length <= 95) {
        segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'see_also' });
      } else {
        segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'definition' });
      }
    } else {
      segments.push({ id: makeSegId(pageNumber, segSeq++), text: blk, tag: 'none' });
    }
  }

  return {
    pageNumber,
    segments
  };
}

export function autoMarkPagesOffline(rawPages, kind = 'dictionary', { onProgress = () => {} } = {}) {
  const list = Array.isArray(rawPages) ? rawPages : [];
  const total = list.length;
  const repeatingKeys = detectRepeatingHeaderFooterKeys(list);
  const ctxState = { inIntro: false, startedContent: false, curBook: 0 };
  const markedPages = [];

  for (let i = 0; i < total; i += 1) {
    const p = list[i];
    const pNum = Number(p && p.pageNumber) || (i + 1);
    const rawText = typeof p.text === 'string'
      ? p.text
      : (Array.isArray(p.segments) ? p.segments.map((s) => s.text).join('\n') : '');
    markedPages.push(classifySinglePageOffline(rawText, pNum, i, total, kind, repeatingKeys, ctxState));
    if (i % 40 === 0 || i === total - 1) {
      onProgress({
        pct: Math.min(99, Math.round(72 + ((i + 1) / Math.max(1, total)) * 27)),
        message: `Aplicando pré-marcação off-line (pág. ${i + 1} de ${total})...`
      });
    }
  }

  return markedPages;
}

export function countMarkedSegments(pages) {
  let total = 0;
  const byTag = {};
  for (const p of (pages || [])) {
    for (const s of (p.segments || [])) {
      const t = s.tag || 'none';
      byTag[t] = (byTag[t] || 0) + 1;
      if (t !== 'none') total += 1;
    }
  }
  return { total, byTag };
}

// ============================================================================
// 3. COMPILADOR DETERMINÍSTICO BASEADO EXCLUSIVAMENTE NAS MARCAÇÕES
// ============================================================================

function extractFirstInt(str) {
  const m = String(str || '').match(/\d{1,3}/);
  return m ? Number(m[0]) : 0;
}

function cleanSeeAlsoTarget(raw) {
  return String(raw || '')
    .replace(/^(?:veja\s+tamb[ée]m|veja|ver|vide|cf\.?|v\.?)\s*[:,-]?\s*/i, '')
    .replace(/[.;]+$/, '')
    .trim();
}

export function compileMarkedPagesToEntries(pages, kind = 'dictionary') {
  const allSegs = [];
  for (const p of (pages || [])) {
    for (const s of (p.segments || [])) {
      if (!s || !s.tag || s.tag === 'none') continue;
      const txt = String(s.text || '').trim();
      if (!txt) continue;
      allSegs.push({ pageNumber: p.pageNumber, tag: s.tag, text: txt });
    }
  }

  const warnings = [];
  const entries = [];
  let introParts = [];
  let crossLinksCount = 0;

  if (kind === 'bible') {
    let curBook = 0;
    let curChap = 0;
    let curVerse = 0;
    let pendingTitle = '';
    const verseMap = new Map(); // key "b:c:v" -> { book, chapter, verse, textParts, notes }

    const appendVerse = (b, c, v, txt, isNote = false) => {
      if (b <= 0 || c <= 0 || v <= 0) return;
      const key = `${b}:${c}:${v}`;
      if (!verseMap.has(key)) {
        verseMap.set(key, { book: b, chapter: c, verse: v, parts: [], notes: [] });
      }
      const rec = verseMap.get(key);
      if (isNote) rec.notes.push(txt);
      else rec.parts.push(txt);
    };

    for (const seg of allSegs) {
      if (seg.tag === 'intro') {
        introParts.push(`<p>${escapeHtml(seg.text)}</p>`);
      } else if (seg.tag === 'book_name') {
        const bId = resolveBookIdFlexible(seg.text, 0);
        if (bId > 0) {
          curBook = bId;
          curChap = 0;
          curVerse = 0;
        } else {
          warnings.push(`Pág. ${seg.pageNumber}: livro não reconhecido ("${seg.text}").`);
        }
      } else if (seg.tag === 'chapter_num') {
        const cNum = extractFirstInt(seg.text);
        if (cNum > 0) {
          curChap = cNum;
          curVerse = 0;
        }
      } else if (seg.tag === 'section_title') {
        pendingTitle = pendingTitle ? `${pendingTitle} — ${seg.text}` : seg.text;
      } else if (seg.tag === 'verse_num') {
        const vNum = extractFirstInt(seg.text);
        if (vNum > 0) curVerse = vNum;
      } else if (seg.tag === 'verse_text') {
        if (curBook <= 0) {
          warnings.push(`Pág. ${seg.pageNumber}: texto de versículo sem "Nome do Livro" marcado antes.`);
          continue;
        }
        if (curChap <= 0) curChap = 1;
        if (curVerse <= 0) curVerse = 1;
        const prefix = pendingTitle ? `<TS>${escapeHtml(pendingTitle)}<Ts>` : '';
        pendingTitle = '';
        appendVerse(curBook, curChap, curVerse, prefix + seg.text, false);
      } else if (seg.tag === 'footnote') {
        if (curBook > 0 && curChap > 0 && curVerse > 0) {
          appendVerse(curBook, curChap, curVerse, seg.text, true);
        }
      }
    }

    for (const rec of verseMap.values()) {
      let body = rec.parts.join(' ').replace(/\s+/g, ' ').trim();
      if (rec.notes.length) {
        body += ` <RF>${rec.notes.map((n) => escapeHtml(n)).join(' | ')}<Rf>`;
      }
      if (body) {
        entries.push({
          book: rec.book,
          chapter: rec.chapter,
          verse: rec.verse,
          text: body
        });
      }
    }
    entries.sort((a, b) => (a.book - b.book) || (a.chapter - b.chapter) || (a.verse - b.verse));

    return {
      entries,
      introHtml: introParts.join('\n'),
      crossLinksCount: 0,
      warnings
    };
  }

  if (kind === 'commentary') {
    let curBook = 0;
    let curChap = 0;
    let curFrom = 0;
    let curTo = 0;
    let curBody = [];

    const flushComment = () => {
      if (!curBody.length) return;
      if (curBook > 0 && curChap > 0) {
        entries.push({
          book: curBook,
          chapter: curChap,
          fromVerse: curFrom,
          toVerse: curTo,
          text: curBody.join('\n')
        });
      } else if (curBook > 0 && curChap === 0) {
        // Introdução do livro bíblico
        entries.push({
          book: curBook,
          chapter: 0,
          fromVerse: 0,
          toVerse: 0,
          text: curBody.join('\n')
        });
      }
      curBody = [];
    };

    for (const seg of allSegs) {
      if (seg.tag === 'intro') {
        if (curBook > 0 && curChap === 0) {
          curBody.push(`<p>${escapeHtml(seg.text)}</p>`);
        } else {
          introParts.push(`<p>${escapeHtml(seg.text)}</p>`);
        }
      } else if (seg.tag === 'book_name') {
        flushComment();
        const bId = resolveBookIdFlexible(seg.text, 0);
        if (bId > 0) {
          curBook = bId;
          curChap = 0;
          curFrom = 0;
          curTo = 0;
        } else {
          warnings.push(`Pág. ${seg.pageNumber}: livro não reconhecido ("${seg.text}").`);
        }
      } else if (seg.tag === 'chapter_num') {
        flushComment();
        const cNum = extractFirstInt(seg.text);
        if (cNum > 0) {
          curChap = cNum;
          curFrom = 0; // Sem número de versículo -> comentário do capítulo inteiro!
          curTo = 0;
        }
      } else if (seg.tag === 'verse_ref') {
        flushComment();
        const parsed = parseCommentaryVerseRef(seg.text);
        if (parsed) {
          if (parsed.chapter > 0) curChap = parsed.chapter;
          curFrom = parsed.fromVerse;
          curTo = parsed.toVerse;
        } else {
          const nums = String(seg.text).match(/\d{1,3}/g) || [];
          if (nums.length >= 2) {
            curFrom = Number(nums[0]);
            curTo = Number(nums[1]);
          } else if (nums.length === 1) {
            curFrom = Number(nums[0]);
            curTo = Number(nums[0]);
          }
        }
      } else if (seg.tag === 'section_title') {
        curBody.push(`<h4>${escapeHtml(seg.text)}</h4>`);
      } else if (seg.tag === 'comment_text') {
        if (curBook <= 0) {
          warnings.push(`Pág. ${seg.pageNumber}: comentário sem "Nome do Livro" marcado antes.`);
          continue;
        }
        if (curChap <= 0) curChap = 1;
        curBody.push(`<p>${escapeHtml(seg.text)}</p>`);
      }
    }
    flushComment();

    if (introParts.length) {
      entries.unshift({
        book: 0,
        chapter: 0,
        fromVerse: 0,
        toVerse: 0,
        text: introParts.join('\n')
      });
    }

    return {
      entries,
      introHtml: introParts.join('\n'),
      crossLinksCount: 0,
      warnings
    };
  }

  // Dicionário
  let curTerm = '';
  let curParts = [];
  let curLinks = [];

  const flushTerm = () => {
    if (!curTerm) return;
    const htmlParts = [...curParts];
    for (const target of curLinks) {
      const cleanT = cleanSeeAlsoTarget(target);
      if (cleanT) {
        crossLinksCount += 1;
        htmlParts.push(`<p><em>Veja:</em> <a href="d ${escapeHtml(cleanT)}">${escapeHtml(cleanT)}</a></p>`);
      }
    }
    if (htmlParts.length) {
      entries.push({
        word: curTerm,
        text: htmlParts.join('\n')
      });
    }
    curTerm = '';
    curParts = [];
    curLinks = [];
  };

  for (const seg of allSegs) {
    if (seg.tag === 'intro') {
      introParts.push(`<p>${escapeHtml(seg.text)}</p>`);
    } else if (seg.tag === 'term') {
      flushTerm();
      curTerm = seg.text.replace(/[.:—–-]+$/, '').trim();
    } else if (seg.tag === 'sub_heading') {
      if (curTerm) curParts.push(`<h4>${escapeHtml(seg.text)}</h4>`);
    } else if (seg.tag === 'definition') {
      if (!curTerm) {
        warnings.push(`Pág. ${seg.pageNumber}: explicação sem "Termo" marcado antes.`);
        continue;
      }
      curParts.push(`<p>${escapeHtml(seg.text)}</p>`);
    } else if (seg.tag === 'see_also') {
      if (!curTerm) {
        warnings.push(`Pág. ${seg.pageNumber}: link para outro termo sem "Termo" marcado antes.`);
        continue;
      }
      // Suporta múltiplos alvos separados por ponto e vírgula ou vírgula
      const targetRaw = cleanSeeAlsoTarget(seg.text);
      if (targetRaw) curLinks.push(targetRaw);
    }
  }
  flushTerm();

  if (introParts.length) {
    entries.unshift({
      word: 'Introdução',
      text: introParts.join('\n')
    });
  }

  return {
    entries,
    introHtml: introParts.join('\n'),
    crossLinksCount,
    warnings
  };
}

// FIM mysword-markup-engine.js
