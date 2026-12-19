/**
 * Fontes novas 1–9 (18/12/2026) — consulta somente leitura aos módulos
 * .ebapp já instalados no tablet. Nenhum dado embutido: cada função lê
 * do módulo registrado via queryModule e, sem o módulo, o erro honesto
 * em pt-BR de ebapp.js sobe para a tela mostrar com "Tentar de novo".
 */
import { nativeBridge } from '../bridge/native-bridge.js';
import { findEbAppPath, loadEbAppJson } from './ebapp.js';
import { CANON_BOOKS } from '../core/canon.js';

async function query(id, sql, params = []) {
  const path = await findEbAppPath(id);
  const res = await nativeBridge.queryModule(path, sql, params.map((p) => String(p)));
  return res && Array.isArray(res.rows) ? res.rows : [];
}

export function livroNomePt(bookId) {
  const b = CANON_BOOKS.find((x) => x.id === Number(bookId));
  return b ? b.name : '';
}

const USFM = ['GEN','EXO','LEV','NUM','DEU','JOS','JDG','RUT','1SA','2SA','1KI','2KI','1CH','2CH','EZR','NEH','EST','JOB','PSA','PRO','ECC','SNG','ISA','JER','LAM','EZK','DAN','HOS','JOL','AMO','OBA','JON','MIC','NAM','HAB','ZEP','HAG','ZEC','MAL','MAT','MRK','LUK','JHN','ACT','ROM','1CO','2CO','GAL','EPH','PHP','COL','1TH','2TH','1TI','2TI','TIT','PHM','HEB','JAS','1PE','2PE','1JN','2JN','3JN','JUD','REV'];
export function usfmDoLivro(bookId) { return USFM[Number(bookId) - 1] || ''; }

/* 1 — UBS Open License */
export async function ubsHottpDoVersiculo(book, chapter, verse) {
  return query('ubs-open-license',
    'SELECT id, referencia_pt, observacao_pt, sugestao_pt, alternativas_json FROM UbsHottp WHERE livro_num = CAST(? AS INTEGER) AND capitulo = CAST(? AS INTEGER) AND versiculo = CAST(? AS INTEGER)',
    [book, chapter, verse]);
}
export async function ubsDicionarioPorStrong(strong) {
  const code = String(strong || '').toUpperCase().replace(/^([GH])0*/, '$1');
  if (!code) return [];
  const padded = code.replace(/^([GH])(\d+)$/, (m, l, n) => l + n.padStart(4, '0'));
  return query('ubs-open-license',
    "SELECT lingua, lema, strongs, dados_json FROM UbsDicionario WHERE strongs LIKE ? OR strongs LIKE ? LIMIT 4",
    [`%"${padded}"%`, `%"${code}"%`]);
}
export async function ubsTematicoBusca(colecao, termo, limit = 30, offset = 0) {
  const like = `%${String(termo || '').trim()}%`;
  return query('ubs-open-license',
    'SELECT colecao, chave, titulo_pt, dados_json FROM UbsTematico WHERE colecao = ? AND (titulo_pt LIKE ? OR titulo_en LIKE ?) ORDER BY chave LIMIT CAST(? AS INTEGER) OFFSET CAST(? AS INTEGER)',
    [colecao, like, like, limit, offset]);
}

/**
 * Verbetes temáticos UBS que citam um capítulo (N25 Realia do
 * Capítulo): o código de referência gravado em dados_json começa por
 * livro(3)+capítulo(3); o LIKE traz candidatos e quem chama confere
 * livro/capítulo exatos ao ler as referências (falso positivo fora).
 */
export async function ubsTematicoDoCapitulo(book, chapter) {
  const prefixo = String(Number(book) || 0).padStart(3, '0')
    + String(Number(chapter) || 0).padStart(3, '0');
  if (!Number(book) || !Number(chapter)) return [];
  return query('ubs-open-license',
    'SELECT colecao, chave, titulo_pt, titulo_en, dados_json FROM UbsTematico WHERE dados_json LIKE ? ORDER BY colecao, chave',
    [`%${prefixo}%`]);
}

/* 2 — CNTR manuscritos pré-400 */
export async function cntrDoVersiculo(book, chapter, verse) {
  return query('cntr-manuscritos',
    `SELECT v.testemunha, t.sigla, t.nome_pt, t.classe_pt, t.tipo_pt, v.limpo, v.mes,
            v.danificados, v.ausentes, v.supridos, v.correcoes
     FROM Versiculos v LEFT JOIN Testemunhas t ON t.id = v.testemunha
     WHERE v.livro = CAST(? AS INTEGER) AND v.capitulo = CAST(? AS INTEGER) AND v.versiculo = CAST(? AS INTEGER)
     ORDER BY t.classe, t.sigla`,
    [book, chapter, verse]);
}

/* 7 — Versões orientais */
export async function orientaisDoVersiculo(book, chapter, verse) {
  const nome = livroNomePt(book);
  if (!nome) return [];
  return query('versoes-orientais',
    `SELECT v.fonte, f.nome_pt, f.licenca, f.nao_comercial, v.texto
     FROM versiculos v LEFT JOIN fontes f ON f.id = v.fonte
     WHERE v.livro_pt = ? AND v.capitulo = CAST(? AS INTEGER) AND v.versiculo = CAST(? AS INTEGER)
     ORDER BY v.fonte`,
    [nome, chapter, verse]);
}

/* 8 — LXX morfologia (Rahlfs) */
const LXX_SLUG = {1:'genesis',2:'exodus',3:'leviticus',4:'numbers',5:'deuteronomy',6:'joshua',7:'judges',8:'ruth',9:'1-samuel',10:'2-samuel',11:'1-kings',12:'2-kings',13:'1-chronicles',14:'2-chronicles',15:'2-esdras',16:'2-esdras',17:'esther-greek',18:'job-lxx',19:'psalms-lxx',20:'proverbs',21:'ecclesiastes',22:'song-of-solomon',23:'isaiah',24:'jeremiah-lxx',25:'lamentations',26:'ezekiel',27:'daniel',28:'hosea',29:'joel',30:'amos',31:'obadiah',32:'jonah',33:'micah',34:'nahum',35:'habakkuk',36:'zephaniah',37:'haggai',38:'zechariah',39:'malachi',67:'tobit',68:'judith',69:'wisdom',70:'sirach',71:'baruch',72:'1-maccabees',73:'2-maccabees',74:'1-esdras'};
export function lxxSlugDoLivro(book) { return LXX_SLUG[Number(book)] || ''; }
const lxxCache = new Map();
export async function lxxVersiculo(book, chapter, verse) {
  const slug = lxxSlugDoLivro(book);
  if (!slug) return null;
  if (!lxxCache.has(slug)) lxxCache.set(slug, await loadEbAppJson('lxx-morfologia', `livro:${slug}`));
  const dados = lxxCache.get(slug);
  const ref = `${chapter}:${verse}`;
  const item = (dados.versiculos || []).find((x) => x.ref === ref) || null;
  let parMt = null;
  try {
    if (!lxxCache.has('pares')) lxxCache.set('pares', await loadEbAppJson('lxx-morfologia', 'pares_mt_lxx'));
    const pares = lxxCache.get('pares').pares || [];
    parMt = pares.find((p) => p[0] === slug && p[1] === ref) || null;
  } catch (err) { parMt = null; }
  return { slug, nomePt: dados.nome_pt_arc || '', item, parMt };
}

/* 6 — unfoldingWord notas/perguntas/termos */
export async function uwNotasDoVersiculo(book, chapter, verse, limit = 60, offset = 0) {
  const code = usfmDoLivro(book);
  if (!code) return { total: 0, items: [] };
  const count = await query('unfoldingword-notas',
    'SELECT COUNT(*) AS total FROM Notas WHERE livro = ? AND chapter = CAST(? AS INTEGER) AND verse = CAST(? AS INTEGER)',
    [code, chapter, verse]);
  const items = await query('unfoldingword-notas',
    `SELECT recurso, titulo, corpo, idioma, fonte FROM Notas
     WHERE livro = ? AND chapter = CAST(? AS INTEGER) AND verse = CAST(? AS INTEGER)
     ORDER BY CASE idioma WHEN 'pt-BR' THEN 0 ELSE 1 END, recurso, ordem
     LIMIT CAST(? AS INTEGER) OFFSET CAST(? AS INTEGER)`,
    [code, chapter, verse, limit, offset]);
  return { total: Number(count[0]?.total || 0), items };
}

/* 5 — Epigrafia */
export async function epigrafiaBusca(termo, limit = 30, offset = 0) {
  const t = String(termo || '').trim();
  const like = `%${t}%`;
  const where = t ? 'WHERE local_antigo LIKE ? OR local_moderno LIKE ? OR texto LIKE ? OR regiao_pt LIKE ?' : '';
  const params = t ? [like, like, like, like] : [];
  const count = await query('epigrafia-antiga', `SELECT COUNT(*) AS total FROM Inscricoes ${where}`, params);
  const items = await query('epigrafia-antiga',
    `SELECT fonte, id, local_antigo, local_moderno, regiao_pt, pais_pt, data_rotulo_pt,
            lingua_pt, genero_pt, objeto_pt, texto, traducao_original_en, licenca, url, imagem_url, lat, lon
     FROM Inscricoes ${where} ORDER BY fonte, id LIMIT CAST(? AS INTEGER) OFFSET CAST(? AS INTEGER)`,
    [...params, limit, offset]);
  return { total: Number(count[0]?.total || 0), items };
}
export async function epigrafiaDoLugar(nome, limit = 10) {
  const like = `%${String(nome || '').trim()}%`;
  if (!String(nome || '').trim()) return [];
  return query('epigrafia-antiga',
    `SELECT fonte, id, local_antigo, local_moderno, data_rotulo_pt, lingua_pt, texto, licenca, url
     FROM Inscricoes WHERE local_antigo LIKE ? OR local_moderno LIKE ? LIMIT CAST(? AS INTEGER)`,
    [like, like, limit]);
}

/* 4 — Moedas, fotos históricas e museus */
export async function moedasBusca(termo, limit = 30, offset = 0) {
  const like = `%${String(termo || '').trim()}%`;
  const count = await query('moedas-fotos-museus',
    'SELECT COUNT(*) AS total FROM Moedas WHERE rotulo_pt LIKE ? OR autoridade_pt LIKE ? OR casa_moeda_pt LIKE ? OR denominacao_pt LIKE ?',
    [like, like, like, like]);
  const items = await query('moedas-fotos-museus',
    `SELECT id, rotulo_pt, autoridade_pt, casa_moeda_pt, denominacao_pt, material_pt,
            ano_inicio, ano_fim, licenca_metadados, url_canoa, exemplares_total, exemplares_com_imagem_livre
     FROM Moedas WHERE rotulo_pt LIKE ? OR autoridade_pt LIKE ? OR casa_moeda_pt LIKE ? OR denominacao_pt LIKE ?
     ORDER BY ano_inicio LIMIT CAST(? AS INTEGER) OFFSET CAST(? AS INTEGER)`,
    [like, like, like, like, limit, offset]);
  return { total: Number(count[0]?.total || 0), items };
}
export async function moedaExemplares(moedaId, limit = 6) {
  return query('moedas-fotos-museus',
    `SELECT colecao, licenca_colecao, imagem_liberada, anverso_url, reverso_url, peso_g, diametro_mm, identificador
     FROM ExemplaresMoedas WHERE moeda_id = CAST(? AS INTEGER) ORDER BY imagem_liberada DESC LIMIT CAST(? AS INTEGER)`,
    [moedaId, limit]);
}
export async function fotosHistoricasBusca(termo, limit = 30, offset = 0) {
  const like = `%${String(termo || '').trim()}%`;
  const count = await query('moedas-fotos-museus',
    'SELECT COUNT(*) AS total FROM FotosHistoricas WHERE titulo LIKE ? OR lugar_busca LIKE ? OR lugar_pt LIKE ?',
    [like, like, like]);
  const items = await query('moedas-fotos-museus',
    `SELECT id, titulo, lugar_pt, data, criador, imagem_url, miniatura_url, item_url, direitos
     FROM FotosHistoricas WHERE titulo LIKE ? OR lugar_busca LIKE ? OR lugar_pt LIKE ?
     ORDER BY data LIMIT CAST(? AS INTEGER) OFFSET CAST(? AS INTEGER)`,
    [like, like, like, limit, offset]);
  return { total: Number(count[0]?.total || 0), items };
}
export async function objetosMuseusBusca(termo, limit = 30, offset = 0) {
  const like = `%${String(termo || '').trim()}%`;
  const count = await query('moedas-fotos-museus',
    'SELECT COUNT(*) AS total FROM ObjetosMuseus WHERE titulo LIKE ? OR cultura_pt LIKE ? OR procedencia_lugar LIKE ?',
    [like, like, like]);
  const items = await query('moedas-fotos-museus',
    `SELECT id, museu, titulo, cultura_pt, periodo, data_texto, meio_pt, credito, imagem_url, imagem_pequena_url, item_url, licenca
     FROM ObjetosMuseus WHERE titulo LIKE ? OR cultura_pt LIKE ? OR procedencia_lugar LIKE ?
     ORDER BY ano_inicio LIMIT CAST(? AS INTEGER) OFFSET CAST(? AS INTEGER)`,
    [like, like, like, limit, offset]);
  return { total: Number(count[0]?.total || 0), items };
}

/* 3 — Estradas romanas e lugares antigos */
export async function estradasNaCaixa(minLon, minLat, maxLon, maxLat, limit = 400) {
  return query('estradas-lugares-antigos',
    `SELECT id, nome, tipoPt, certezaPt, comprimentoKm, geometriaJson FROM Estradas
     WHERE maxLon >= CAST(? AS REAL) AND minLon <= CAST(? AS REAL)
       AND maxLat >= CAST(? AS REAL) AND minLat <= CAST(? AS REAL)
     LIMIT CAST(? AS INTEGER)`,
    [minLon, maxLon, minLat, maxLat, limit]);
}
export async function estradasBusca(termo, limit = 30, offset = 0) {
  const like = `%${String(termo || '').trim()}%`;
  const count = await query('estradas-lugares-antigos',
    'SELECT COUNT(*) AS total FROM Estradas WHERE nome LIKE ? OR itinerario LIKE ?', [like, like]);
  const items = await query('estradas-lugares-antigos',
    `SELECT id, nome, tipoPt, certezaPt, comprimentoKm, anoInicio, anoFim, itinerario, minLon, minLat, maxLon, maxLat
     FROM Estradas WHERE nome LIKE ? OR itinerario LIKE ?
     ORDER BY comprimentoKm DESC LIMIT CAST(? AS INTEGER) OFFSET CAST(? AS INTEGER)`,
    [like, like, limit, offset]);
  return { total: Number(count[0]?.total || 0), items };
}
export async function lugaresAntigosBusca(termo, limit = 30, offset = 0) {
  const like = `%${String(termo || '').trim()}%`;
  const count = await query('estradas-lugares-antigos',
    'SELECT COUNT(*) AS total FROM LugaresAntigos WHERE titulo LIKE ? OR lugarBiblicoNome LIKE ?', [like, like]);
  const items = await query('estradas-lugares-antigos',
    `SELECT pleiadesId, titulo, lat, lon, precisaoPt, tiposPt, uri, lugarBiblicoNome
     FROM LugaresAntigos WHERE titulo LIKE ? OR lugarBiblicoNome LIKE ?
     ORDER BY titulo LIMIT CAST(? AS INTEGER) OFFSET CAST(? AS INTEGER)`,
    [like, like, limit, offset]);
  return { total: Number(count[0]?.total || 0), items };
}

/* 9 — Christian Pure */
export async function christianPureConjunto(chave) {
  return loadEbAppJson('christian-pure', chave);
}
