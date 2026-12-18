/**
 * Renderizações em português por lexema (módulo RenderizacoesPT.ebapp)
 * — ponto 12, item 1 (Fabio, 18/12/2026). Fonte: bcv-commons/
 * lexeme-alignments, partição portuguesa (CC0 1.0), 9 edições em
 * português agrupadas, ancorado no lexema MACULA (WLC/Nestle 1904).
 * RÓTULO OBRIGATÓRIO: "traduções em português" — a ARC NÃO está
 * confirmada entre as edições agrupadas; nunca rotular como ARC.
 * Agregado por tipo, sem posição no versículo. Contagens somadas
 * entre edições e separadas por método (eflomal/gloss/spanext/
 * gapfill): o mesmo versículo conta em cada edição, não é contagem
 * de ocorrências bíblicas.
 */
import { nativeBridge } from '../bridge/native-bridge.js';
import { findEbAppPath } from './ebapp.js';

export const RENDER_PT_SOURCE_ID = 'renderizacoes_pt';

async function query(sql, params = []) {
  const path = await findEbAppPath('renderizacoes-pt');
  const res = await nativeBridge.queryModule(path, sql, params.map(String));
  return res && Array.isArray(res.rows) ? res.rows : [];
}

export async function getRenderizacoesManifesto() {
  const rows = await query('SELECT dados FROM EbDados WHERE chave = ? ORDER BY parte ASC', ['manifesto']);
  if (!rows.length) return null;
  try { return JSON.parse(rows.map((r) => String(r.dados || '')).join('')); } catch { return null; }
}

const COLS = 'lexeme, strong, surface, eflomal, gloss, spanext, gapfill, edicoes, hi_conf';

/** Como traduções em português renderizam este Strong (top 30). */
export async function getRenderizacoesDoStrong(strong) {
  const s = String(strong || '').trim().toUpperCase();
  if (!/^[GH]\d{1,5}$/.test(s)) return [];
  const padded = s[0] + s.slice(1).padStart(4, '0');
  return query(
    `SELECT ${COLS} FROM Renderizacoes WHERE strong = ?
     ORDER BY (eflomal + gloss) DESC, edicoes DESC LIMIT 30`, [padded]);
}

/** Busca reversa: palavra em português → lexemas/Strong (top 30). */
export async function buscarLexemasPorPortugues(termo) {
  const norm = String(termo || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!norm) return [];
  return query(
    `SELECT ${COLS} FROM Renderizacoes WHERE surface_norm = ?
     ORDER BY (eflomal + gloss) DESC, edicoes DESC LIMIT 30`, [norm]);
}
