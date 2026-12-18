/**
 * Ponto 14 (Fabio, 18/12/2026): Alignments Clear-Bible e consulta
 * unfoldingWord. RÓTULOS OBRIGATÓRIOS: alinhamento é SBLGNT → Almeida
 * 1911 (JFA11, domínio público, só NT, transfer do espanhol) — NÃO é
 * a ARC moderna; ULT/UST/ULB são texto de CONSULTA unfoldingWord
 * (CC BY-SA 4.0), nunca citação padrão — a ARC é o padrão. Não existe
 * ULT/UST em pt-BR: ULB pt-BR v6.9 completa; ULT/UST em inglês no
 * original, declarado. OCP Pseudepígrafos ficou bloqueado aguardando
 * autorização expressa do Fabio para processar os TEI.
 */
import { nativeBridge } from '../bridge/native-bridge.js';
import { findEbAppPath } from './ebapp.js';

async function query(id, sql, params = []) {
  const path = await findEbAppPath(id);
  const res = await nativeBridge.queryModule(path, sql, params.map(String));
  return res && Array.isArray(res.rows) ? res.rows : [];
}

export function getAlinhamentosDoVersiculo(book, chapter, verse) {
  return query('alinhamentos-jfa11',
    'SELECT idx, greek, lemma, strong, morph, portugues FROM Alinhamentos WHERE book=? AND chapter=? AND verse=? ORDER BY idx ASC',
    [book, chapter, verse]);
}

export function getConsultaDoVersiculo(book, chapter, verse) {
  return query('consulta-ult-ust',
    'SELECT texto, faixa, conteudo FROM Consulta WHERE book=? AND chapter=? AND verse=? ORDER BY texto ASC',
    [book, chapter, verse]);
}
