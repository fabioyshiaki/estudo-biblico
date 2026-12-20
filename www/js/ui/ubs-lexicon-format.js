/**
 * Formatador puro dos verbetes do dicionário semântico UBS
 * (UBSOpenLicense.ebapp), lote EE-1 (19/12/2026).
 *
 * Extraído de fontes-novas-sections.js (onde o formato já era
 * validado em produção na seção ubs-dicionario do Texto Original)
 * para ser reutilizado também em Conectivos e Biografia da Palavra,
 * que antes despejavam o JSON cru do verbete na tela.
 *
 * Sem estado e sem efeitos colaterais: recebe a linha retornada por
 * ubsDicionarioPorStrong ({ lema, lingua, strongs, dados_json }) e a
 * função de escape da tela, devolve HTML editorial em pt-BR.
 * O português é o português oficial da UBS, não necessariamente a
 * ARC (declarado no rodapé de cada tela). Nunca devolve JSON cru:
 * verbete vazio/inválido ou sem sentido em português vira texto
 * honesto em pt-BR.
 */

import { limparCodigosReferenciaUbs } from '../core/canon.js';

const MUTED = 'color:var(--text-muted);';
const SMALL_MUTED = 'color:var(--text-muted);font-size:12px;';
const ROW = 'padding:7px 0;border-bottom:1px solid var(--border, rgba(31,35,40,0.10));';

// Parse tolerante: objeto/array já parseado passa direto; texto
// inválido ou vazio devolve null, sem nunca lançar exceção.
export function parseUbsJsonSafe(text) {
  if (!text) return null;
  if (typeof text === 'object') return text;
  try { return JSON.parse(text); } catch (err) { return null; }
}

// Limpa a marcação interna dos verbetes UBS sem despejar código:
// {L:palavra<...>} vira a palavra; {S:códigos} (referências
// codificadas) e {N:nnn} (nota) saem; {D:93.405} vira o domínio.
export function limparMarcacaoUbs(text) {
  return limparCodigosReferenciaUbs(String(text || ''))
    .replace(/\{L:([^<}]+)(?:<[^}]*>)?\}/g, '$1')
    .replace(/\{D:([^}]+)\}/g, '(domínio $1)')
    .replace(/\{[A-Z]:[^}]*\}/g, '')
    .replace(/\s*\|\s*/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

// Só os códigos {...}, para campos curtos (glosas, domínios,
// expressões, palavras relacionadas): o texto normal fica idêntico
// ao de antes e nenhum código cru chega à tela.
function limparCodigosUbs(text) {
  return limparCodigosReferenciaUbs(String(text || ''))
    .replace(/\{L:([^<}]+)(?:<[^}]*>)?\}/g, '$1')
    .replace(/\{D:([^}]+)\}/g, '(domínio $1)')
    .replace(/\{[A-Z]:[^}]*\}/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function classeGramaticalPt(pos) {
  return String(pos || '')
    .replace(/\bnoun\b/g, 'substantivo').replace(/\bverb\b/g, 'verbo')
    .replace(/\badj\.?\b/g, 'adjetivo').replace(/\badv\.?\b/g, 'advérbio')
    .replace(/\bprep\.?\b/g, 'preposição').replace(/\bpron\.?\b/g, 'pronome')
    .replace(/\bpart\.?\b/g, 'partícula').replace(/\bsubst\./g, 'substantivo')
    .replace(/\bf\./g, 'feminino').replace(/\bm\./g, 'masculino')
    .replace(/\bf\b/g, 'feminino').replace(/\bm\b/g, 'masculino');
}

function sentidoHtml(meaning, idx, escapeHtml) {
  const dominios = [...(meaning.LEXDomains || []), ...(meaning.LEXSubDomains || [])]
    .map((d) => d && limparCodigosUbs(d.Domain)).filter(Boolean);
  const codigo = meaning.LEXEntryCode ? `domínio ${meaning.LEXEntryCode}` : '';
  const cabecalho = [codigo, ...dominios].filter(Boolean).join(' · ');
  const sentidosPt = (meaning.LEXSenses || [])
    .filter((s) => s && (!s.LanguageCode || s.LanguageCode === 'pt'));
  const corpo = sentidosPt.map((s) => {
    const glosas = (s.Glosses || []).map(limparCodigosUbs).filter(Boolean);
    const definicao = limparMarcacaoUbs(s.DefinitionLong || s.DefinitionShort || '');
    const comentario = limparMarcacaoUbs(s.Comments || '');
    return `
        ${glosas.length ? `<div><strong>${escapeHtml(glosas.join('; '))}</strong></div>` : ''}
        ${definicao ? `<div style="font-size:12.6px;">${escapeHtml(definicao)}</div>` : ''}
        ${comentario ? `<div style="font-size:12.4px;${MUTED}margin-top:3px;">${escapeHtml(comentario)}</div>` : ''}`;
  }).join('');
  const colocacoes = (meaning.LEXCollocations || [])
    .map(limparCodigosUbs).filter(Boolean);
  const refs = meaning.LEXReferencesPt || [];
  const refsUnicas = [...new Set(refs)];
  return `
      <div style="margin-top:8px;">
        <div style="${SMALL_MUTED}">${idx + 1}.${cabecalho ? ` ${escapeHtml(cabecalho)}` : ''}</div>
        ${corpo || `<div style="${MUTED}">Sentido sem definição em português neste módulo.</div>`}
        ${colocacoes.length ? `<div style="${SMALL_MUTED}margin-top:3px;">Expressões: ${escapeHtml(colocacoes.join(' · '))}</div>` : ''}
        ${refs.length ? `<div style="${SMALL_MUTED}margin-top:3px;">${refs.length} ${Number(refs.length)===1?'ocorrência':'ocorrências'} em ${refsUnicas.length} ${Number(refsUnicas.length)===1?'referência':'referências'}: ${escapeHtml(refsUnicas.join(', '))}</div>` : ''}
      </div>`;
}

/**
 * HTML de um verbete UBS.
 * compact: versão para os grupos recolhíveis de Conectivos e
 * Biografia da Palavra (sem a linha divisória da seção do Texto
 * Original, tipografia compatível com .ev-card/.ev-muted).
 * maxSenses > 0 limita quantos sentidos (blocos numerados) entram;
 * 0 (padrão) mostra todos, sem "Mostrar mais".
 */
export function formatUbsVerbeteHtml(row, escapeHtml, { compact = false, maxSenses = 0 } = {}) {
  const esc = typeof escapeHtml === 'function'
    ? escapeHtml
    : (text) => String(text ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const linha = row || {};
  const dados = parseUbsJsonSafe(linha.dados_json) || {};
  const lema = linha.lema || dados.Lemma || '';
  const lingua = linha.lingua === 'grego' ? 'grego'
    : (linha.lingua === 'hebraico' ? 'hebraico' : linha.lingua || '');
  const strongs = parseUbsJsonSafe(linha.strongs);
  const codigos = Array.isArray(strongs) ? strongs.join(', ') : String(linha.strongs || '');
  const notas = (dados.Notes || [])
    .filter((n) => n && n.Content && (!n.LanguageCode || n.LanguageCode === 'pt'))
    .map((n) => `<div style="font-size:12.4px;margin-top:4px;">${esc(limparMarcacaoUbs(n.Content))}</div>`)
    .join('');
  const limite = Number(maxSenses) > 0 ? Number(maxSenses) : 0;
  let sentidosMostrados = 0;
  const formas = (dados.BaseForms || []).map((bf) => {
    const pos = (bf.PartsOfSpeech || []).filter(Boolean).map(classeGramaticalPt).join(', ');
    const relacionados = (bf.RelatedLemmas || [])
      .map((r) => r && limparCodigosUbs(r.Word)).filter(Boolean).join(', ');
    const significados = bf.LEXMeanings || [];
    const visiveis = limite
      ? significados.slice(0, Math.max(0, limite - sentidosMostrados))
      : significados;
    sentidosMostrados += visiveis.length;
    const sentidos = visiveis
      .map((m, idx) => sentidoHtml(m, idx, esc)).join('');
    return `
        ${pos ? `<div style="${SMALL_MUTED}margin-top:6px;">Classe: ${esc(pos)}</div>` : ''}
        ${sentidos || (significados.length && limite
          ? ''
          : `<div style="${MUTED}">Nenhum sentido registrado neste verbete.</div>`)}
        ${relacionados ? `<div style="${SMALL_MUTED}margin-top:4px;">Palavras relacionadas: ${esc(relacionados)}</div>` : ''}`;
  }).join('');
  // Verbete vazio/inválido (sem formas nem sentidos): texto honesto
  // em pt-BR, nunca o JSON cru.
  const corpo = formas.trim()
    ? formas
    : `<div style="${MUTED}">Sentido sem definição em português neste módulo.</div>`;
  const abertura = compact
    ? '<div class="ev-ubs-verbete">'
    : `<div style="${ROW}">`;
  return `
      ${abertura}
        <div><strong style="font-size:${compact ? '14.5px' : '15px'};">${esc(lema)}</strong>
          <span style="${SMALL_MUTED}">${esc(lingua)}${codigos ? ` · ${esc(codigos)}` : ''}</span></div>
        ${corpo}
        ${notas ? `<div style="${SMALL_MUTED}margin-top:8px;">Notas do verbete:</div>${notas}` : ''}
      </div>`;
}
