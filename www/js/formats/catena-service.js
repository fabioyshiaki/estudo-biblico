/**
 * Catena Patrística (módulo CatenaPatristica.ebapp) — citações históricas por
 * versículo, texto-fonte em INGLÊS (traduções em domínio público da base
 * HistoricalChristianFaith/Commentaries-Database; não é o original
 * grego/latim). Trechos protegidos/fair use ficaram fora do módulo e estão
 * listados em CatenaExcluidas/manifesto — sem recorte silencioso.
 * Tradução pt-BR sob demanda, por citação, com identificação precisa
 * (autor, obra, ano, versículo, limites, licença) e cache no aparelho;
 * citação bíblica dentro do texto segue o texto exato da ARC.
 */
import { decompressTextCapped } from '../core/capped-decompress.js';
import { nativeBridge } from '../bridge/native-bridge.js';
import { findEbAppPath, ebappMissingMessage } from './ebapp.js';
import { hasGeminiApiKey } from '../ai/gemini-config.js';
import { resolveGeminiRoute } from '../ai/gemini-router.js';
import { callGeminiGenerateContent } from '../ai/gemini-client.js';
import { initMaculaPtCache, getCachedMaculaPt, saveMaculaPtEntries } from './macula-pt-cache.js';
import { comparePtText, sqlPtFoldedSource } from '../core/text-order.js';

export const CATENA_PAGE_SIZE = 10;

async function query(sql, params = []) {
  const path = await findEbAppPath('catena-patristica');
  const res = await nativeBridge.queryModule(path, sql, params.map(String));
  return res && Array.isArray(res.rows) ? res.rows : [];
}

export async function getCatenaManifesto() {
  const rows = await query('SELECT dados FROM EbDados WHERE chave = ? ORDER BY parte ASC', ['manifesto']);
  if (!rows.length) return null;
  try { return JSON.parse(rows.map((r) => String(r.dados || '')).join('')); } catch { return null; }
}

async function gunzipBase64(b64) {
  const bin = atob(String(b64 || ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Este aparelho não conseguiu descompactar a citação da catena.');
  }
  return decompressTextCapped(bytes, 'gzip', 8 * 1024 * 1024, 'A citação da catena');
}

/** Página de citações ligadas ao versículo (intervalo que contém o versículo). */
export async function getCatenaPage(book, chapter, verse, offset = 0) {
  const where = `l.livro = CAST(? AS INTEGER) AND l.cap <= CAST(? AS INTEGER) AND l.cap_fim >= CAST(? AS INTEGER)
    AND NOT (l.cap = CAST(? AS INTEGER) AND l.vers_ini > CAST(? AS INTEGER))
    AND NOT (l.cap_fim = CAST(? AS INTEGER) AND l.vers_fim < CAST(? AS INTEGER))`;
  const params = [book, chapter, chapter, chapter, verse, chapter, verse];
  const countRows = await query(
    `SELECT COUNT(DISTINCT l.citacao_id) AS total FROM CatenaLigacoes l WHERE ${where}`, params);
  const total = Number(countRows[0]?.total || 0);
  const pageInner = `SELECT c.id, a.nome AS autor, a.categoria, c.ano, o.titulo AS obra, c.url,
            c.texto_gz, c.licenca_codigo, MIN(l.ref_original) AS ref_original,
            MIN(l.cap) AS cap, MIN(l.vers_ini) AS vers_ini, MAX(l.cap_fim) AS cap_fim, MAX(l.vers_fim) AS vers_fim
     FROM CatenaLigacoes l
     JOIN CatenaCitacoes c ON c.id = l.citacao_id
     JOIN CatenaAutores a ON a.id = c.autor_id
     JOIN CatenaObras o ON o.id = c.obra_id
     WHERE ${where}
     GROUP BY c.id`;
  const rows = await query(
    `SELECT id, autor, categoria, ano, obra, url, texto_gz, licenca_codigo,
            ref_original, cap, vers_ini, cap_fim, vers_fim
     FROM ${sqlPtFoldedSource({ tableSql: `(${pageInner})`, textColumnSql: 'autor' })}
     ORDER BY COALESCE(ano, 9999) ASC, __pt_sort ASC, autor COLLATE NOCASE ASC
     LIMIT CAST(? AS INTEGER) OFFSET CAST(? AS INTEGER)`,
    [...params, CATENA_PAGE_SIZE, offset]);
  const licRows = await query("SELECT chave, valor FROM CatenaMeta WHERE chave LIKE 'licenca_%'");
  const licencas = {};
  licRows.forEach((r) => { licencas[String(r.chave).replace('licenca_', '')] = String(r.valor || ''); });
  const items = [];
  for (const r of rows) {
    items.push({
      id: String(r.id), autor: String(r.autor || ''), categoria: String(r.categoria || ''),
      ano: r.ano === null || r.ano === undefined ? null : Number(r.ano),
      obra: String(r.obra || ''), url: String(r.url || ''),
      textoEn: await gunzipBase64(r.texto_gz),
      licenca: licencas[String(r.licenca_codigo)] || '',
      refOriginal: String(r.ref_original || ''),
      cap: Number(r.cap), versIni: Number(r.vers_ini), capFim: Number(r.cap_fim), versFim: Number(r.vers_fim)
    });
  }
  return { total, items, offset, pageSize: CATENA_PAGE_SIZE };
}

/** Autores distintos ligados ao versículo, na ordem das citações. */
export async function getCatenaAuthors(book, chapter, verse) {
  const where = `l.livro = CAST(? AS INTEGER) AND l.cap <= CAST(? AS INTEGER) AND l.cap_fim >= CAST(? AS INTEGER)
    AND NOT (l.cap = CAST(? AS INTEGER) AND l.vers_ini > CAST(? AS INTEGER))
    AND NOT (l.cap_fim = CAST(? AS INTEGER) AND l.vers_fim < CAST(? AS INTEGER))`;
  const params = [book, chapter, chapter, chapter, verse, chapter, verse];
  const rows = await query(
    `SELECT a.nome AS autor, MIN(COALESCE(c.ano, 9999)) AS ano,
            COUNT(DISTINCT c.id) AS citacoes
     FROM CatenaLigacoes l
     JOIN CatenaCitacoes c ON c.id = l.citacao_id
     JOIN CatenaAutores a ON a.id = c.autor_id
     WHERE ${where}
     GROUP BY a.id
     ORDER BY ano ASC, a.nome ASC`, params);
  return rows.map((r) => ({
    autor: String(r.autor || ''),
    citacoes: Number(r.citacoes || 0),
    ano: Number(r.ano) || 9999
  })).filter((r) => r.autor)
    .sort((a, b) => (a.ano - b.ano) || comparePtText(a.autor, b.autor))
    .map(({ autor, citacoes }) => ({ autor, citacoes }));
}

/** Uma citação pelo id (texto completo, fonte/obra/licença) — Rede da Catena. */
export async function getCatenaCitationById(id) {
  const rows = await query(
    `SELECT c.id, a.nome AS autor, a.categoria, c.ano, o.titulo AS obra, c.url,
            c.texto_gz, c.licenca_codigo
     FROM CatenaCitacoes c
     JOIN CatenaAutores a ON a.id = c.autor_id
     JOIN CatenaObras o ON o.id = c.obra_id
     WHERE c.id = CAST(? AS INTEGER) LIMIT 1`, [id]);
  if (!rows.length) return null;
  const r = rows[0];
  const licRows = await query("SELECT chave, valor FROM CatenaMeta WHERE chave LIKE 'licenca_%'");
  const licencas = {};
  licRows.forEach((row) => { licencas[String(row.chave).replace('licenca_', '')] = String(row.valor || ''); });
  return {
    id: String(r.id), autor: String(r.autor || ''), categoria: String(r.categoria || ''),
    ano: r.ano === null || r.ano === undefined ? null : Number(r.ano),
    obra: String(r.obra || ''), url: String(r.url || ''),
    textoEn: await gunzipBase64(r.texto_gz),
    licenca: licencas[String(r.licenca_codigo)] || ''
  };
}

export function catenaCacheKey(citacao) {
  return `catena:${citacao.id}`;
}

export async function getCachedCatenaTranslation(citacao) {
  await initMaculaPtCache();
  return getCachedMaculaPt('longtext', catenaCacheKey(citacao)) || '';
}

/** Traduz UMA citação (limites exatos) inglês → pt-BR, padrão ARC. */
export async function translateCatenaCitation(citacao, refPt) {
  const cached = await getCachedCatenaTranslation(citacao);
  if (cached) return { textPt: cached, fromCache: true };
  if (!hasGeminiApiKey()) {
    throw new Error('Configure sua chave gratuita em Configurações → Assistente IA para traduzir a catena.');
  }
  const systemInstruction = [
    'Você traduz citações históricas cristãs do inglês para o português do Brasil, com contexto bíblico e teológico.',
    'Regras estritas:',
    '- Traduza SOMENTE o texto da citação delimitado abaixo, inteiro, sem resumir, sem acrescentar introdução nem conclusão.',
    '- Citação bíblica dentro do texto: use o texto exato da Almeida Revista e Corrigida (ARC) na referência citada; nomes, livros e termos teológicos na forma da ARC.',
    '- Preserve nomes de autores/obras e referências; não invente dado que não esteja no texto.',
    '- Responda só com a tradução, em texto simples.'
  ].join('\n');
  const userPrompt = [
    `Identificação da citação: autor ${citacao.autor}; obra ${citacao.obra || 'não informada na fonte'}; ano ${citacao.ano ?? 'não informado na fonte'}; versículo ${refPt}.`,
    '--- INÍCIO DA CITAÇÃO (inglês) ---',
    citacao.textoEn,
    '--- FIM DA CITAÇÃO ---'
  ].join('\n');
  const route = resolveGeminiRoute({
    userText: 'traduzir citacao patristica ingles pt-br padrao ARC',
    hasImages: false, studyMode: 'research', preferredSessionModel: '', excludedModels: []
  });
  const res = await callGeminiGenerateContent({
    modelId: route.modelId, systemInstruction,
    contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
    functionDeclarations: [], enableGoogleSearch: false,
    thinkingLevel: 'LOW', maxOutputTokens: 8192, signal: null
  });
  const textPt = String(res.text || '').trim();
  if (!textPt) throw new Error('A IA não retornou uma tradução válida para esta citação.');
  await saveMaculaPtEntries('longtext', [{ src: catenaCacheKey(citacao), pt: textPt }]);
  return { textPt, fromCache: false };
}

export { ebappMissingMessage };
