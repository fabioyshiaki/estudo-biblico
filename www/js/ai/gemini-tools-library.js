/**
 * 14ª ferramenta atômica da IA: `consultar_biblioteca_local`.
 * Consulta o catálogo enriquecido da Biblioteca v6 (FTS5/FTS4, tags, escopo bíblico,
 * idioma, nível de profundidade, tradição/perspectiva e capítulos do sumário) para
 * recomendar livros exatos que o usuário já possui no aparelho.
 */

import {
  searchEnrichedLibraryBooks,
  getBookToc,
  getBookEnrichment
} from '../formats/library-study-service.js';
import { queryLibraryBooks } from '../formats/library-service.js';

export const LIBRARY_TOOL_DECLARATION = Object.freeze({
  name: 'consultar_biblioteca_local',
  description: 'Pesquisa nos livros PDF e EPUB da Biblioteca local do usuário (usando índice FTS, tags, resumo executivo, idioma, nível de profundidade, tradição teológica, escopo bíblico e sumário completo) para indicar obras exatas e capítulos/páginas que o usuário já possui no aparelho.',
  parameters: {
    type: 'OBJECT',
    properties: {
      consulta: {
        type: 'STRING',
        description: 'Tema, assunto, autor, título ou conceito desejado (ex.: "sacerdócio de Melquisedeque", "hermenêutica", "C. S. Lewis", "justificação").'
      },
      escopo_biblico: {
        type: 'STRING',
        description: 'Opcional: livro ou passagem bíblica (ex.: "Hebreus", "Hb 7", "Romanos", "Salmos").'
      },
      idioma: {
        type: 'STRING',
        description: 'Opcional: idioma desejado (ex.: "PT", "EN", "ES").'
      },
      nivel: {
        type: 'STRING',
        description: 'Opcional: nível de profundidade (ex.: "Devocional", "Introdutório", "Intermediário", "Acadêmico", "Referência").'
      },
      tradicao: {
        type: 'STRING',
        description: 'Opcional: tradição ou abordagem (ex.: "Reformada", "Arminiana", "Pentecostal", "Patrística", "Histórico-Crítica").'
      },
      tag: {
        type: 'STRING',
        description: 'Opcional: etiqueta temática específica.'
      },
      livro_id_detalhe: {
        type: 'INTEGER',
        description: 'Opcional: se informado, retorna a ficha enriquecida completa e o sumário (capítulos/páginas) desse livro específico.'
      },
      limite: {
        type: 'INTEGER',
        description: 'Máximo de livros retornados (padrão 10, máximo 20).'
      }
    }
  }
});

export async function execConsultarBibliotecaLocal(args = {}) {
  const detailId = Number(args.livro_id_detalhe) || 0;
  if (detailId > 0) {
    const [enr, toc] = await Promise.all([
      getBookEnrichment(detailId),
      getBookToc(detailId)
    ]);
    return {
      livro_id: detailId,
      enriquecimento: enr || {},
      sumario_total: (toc && toc.count) || 0,
      sumario_amostra: ((toc && toc.items) || []).slice(0, 60).map((it) => ({
        nivel: it.level,
        titulo: it.title,
        pagina: it.pageNumber || 0,
        capitulo: it.chapterIndex >= 0 ? it.chapterIndex + 1 : 0,
        resumo: it.chapterSummary || ''
      }))
    };
  }

  const limit = Math.max(1, Math.min(20, Number(args.limite) || 10));
  const res = await searchEnrichedLibraryBooks({
    query: args.consulta || '',
    bibleScope: args.escopo_biblico || '',
    language: args.idioma || '',
    depthLevel: args.nivel || '',
    perspective: args.tradicao || '',
    tag: args.tag || '',
    onlyEnriched: false,
    limit
  });

  if (res && res.ok && Array.isArray(res.items) && res.items.length > 0) {
    return {
      modo_busca: res.ftsMode,
      total_encontrado: res.items.length,
      livros: res.items.map((b) => ({
        id: b.id,
        titulo: b.title,
        autor: b.author || '',
        formato: (b.format || '').toUpperCase(),
        genero: b.bookGenre || '',
        assunto: b.subject || '',
        editora: b.publisher || '',
        ano: b.pubYear || 0,
        pessoal: b.categoryPath || '',
        idioma: b.language || '',
        nivel: b.depthLevel || '',
        tradicao: b.perspective || '',
        escopo_biblico: b.bibleScope || '',
        tags: b.tags || '',
        resumo: b.aiSummary ? String(b.aiSummary).slice(0, 500) : '',
        capitulos_relevantes: Array.isArray(b.matchedChapters) ? b.matchedChapters : []
      }))
    };
  }

  // Fallback para consulta simples caso o banco ainda esteja em ambiente sem v6
  try {
    const fallback = await queryLibraryBooks({
      tab: 'all',
      query: String(args.consulta || args.escopo_biblico || args.tag || '').trim(),
      limit,
      offset: 0
    });
    const items = Array.isArray(fallback && fallback.items) ? fallback.items : [];
    return {
      modo_busca: 'fallback_catalogo',
      total_encontrado: items.length,
      livros: items.map((b) => ({
        id: b.id,
        titulo: b.title,
        autor: b.author || '',
        formato: (b.format || '').toUpperCase(),
        genero: b.bookGenre || '',
        assunto: b.subject || '',
        editora: b.publisher || '',
        ano: b.pubYear || 0,
        pessoal: b.categoryPath || ''
      }))
    };
  } catch (err) {
    return {
      aviso: 'A Biblioteca local não está disponível ou ainda não possui livros catalogados neste aparelho.'
    };
  }
}

// FIM gemini-tools-library.js
