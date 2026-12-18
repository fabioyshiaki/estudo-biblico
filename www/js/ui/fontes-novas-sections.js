/**
 * Seções da Exegese das fontes novas 1–9 (18/12/2026): UBS Open
 * License (dicionário semântico da palavra selecionada + HOTTP),
 * CNTR (manuscritos gregos até 400 d.C.), Versões Orientais e
 * morfologia da Septuaginta de Rahlfs (lxx-morph).
 *
 * Mesmo padrão da retórica/renderizações: estado por seção,
 * carregando, erro pt-BR com "Tentar de novo" (módulo ausente mostra
 * o aviso de download de ebapp.js), sem popup e sem menu novo.
 * Nenhum dado embutido: tudo vem dos módulos .ebapp instalados no
 * tablet, via fontes-novas-service.js. Sem tradução em tempo de
 * execução e sem botão "Mostrar mais": lista completa com contagem
 * (CNTR tem no máximo 11 testemunhas por versículo no módulo).
 *
 * Padrão ARC: referências e nomes de livros seguem a ARC. O
 * português da UBS é o português oficial da UBS, não
 * necessariamente a ARC — declarado na tela. Nas Versões Orientais,
 * Peshitta, Sedra e Samaritano são CC BY-NC (não comercial) —
 * declarado por fonte e no rodapé.
 */
import {
  ubsHottpDoVersiculo,
  ubsDicionarioPorStrong,
  cntrDoVersiculo,
  orientaisDoVersiculo,
  lxxVersiculo
} from '../formats/fontes-novas-service.js';

// Fonte (pílula) de cada seção: rótulo próprio, nunca Clear-Bible.
export const FONTES_NOVAS_SOURCES = Object.freeze({
  ubs_open_license: {
    label: 'UBS Open License',
    tag: 'CC BY-SA 4.0',
    tip: 'UBS Open License — dicionários semânticos e HOTTP (United Bible Societies), CC BY-SA 4.0, módulo UBSOpenLicense.ebapp; português oficial da UBS, não necessariamente a ARC',
    subtitle: 'United Bible Societies • português oficial da UBS (não necessariamente a ARC) • CC BY-SA 4.0'
  },
  cntr_manuscritos: {
    label: 'CNTR',
    tag: 'CC BY-SA 4.0',
    tip: 'Manuscritos gregos antigos transcritos pelo Center for New Testament Restoration (CNTR), CC BY-SA 4.0, módulo CNTRManuscritos.ebapp; imagens do site não incluídas (sem licença CC)',
    subtitle: 'Manuscritos e citações gregas até 400 d.C. • CNTR, CC BY-SA 4.0'
  },
  versoes_orientais: {
    label: 'Versões Orientais',
    tag: 'NC declarado',
    tip: 'Versões orientais no original (Peshitta, copta, Pentateuco Samaritano, MAM/Alepo), módulo VersoesOrientais.ebapp; Peshitta, Sedra e Samaritano são CC BY-NC (não comercial)',
    subtitle: 'Textos no original das versões orientais • licença por fonte (NC declarado)'
  },
  lxx_morfologia: {
    label: 'LXX Rahlfs (morfologia)',
    tag: 'CC BY 4.0',
    tip: 'Morfologia palavra a palavra da Septuaginta de Rahlfs (lxx-morph), CC BY 4.0, módulo LXXMorfologia.ebapp; fonte diferente da Septuaginta CenterBLC de Fontes Originais/recensões',
    subtitle: 'Septuaginta de Rahlfs, morfologia palavra a palavra • lxx-morph, CC BY 4.0'
  }
});

// Seção -> aplicação da Exegese + fonte. A LXX de Rahlfs fica em
// Variantes e Versões (morfologia + versificação TM↔LXX), sem
// duplicar o interlinear/recensões da Septuaginta CenterBLC, que é
// outra fonte e continua em Fontes Originais/recensões.
export const FONTES_NOVAS_SECTIONS = Object.freeze({
  'ubs-dicionario': { functionId: 'palavra', sourceId: 'ubs_open_license' },
  'ubs-hottp': { functionId: 'variantes', sourceId: 'ubs_open_license' },
  cntr: { functionId: 'variantes', sourceId: 'cntr_manuscritos' },
  orientais: { functionId: 'variantes', sourceId: 'versoes_orientais' },
  'lxx-morfologia': { functionId: 'variantes', sourceId: 'lxx_morfologia' }
});

const MUTED = 'color:var(--text-muted);';
const SMALL_MUTED = 'color:var(--text-muted);font-size:12px;';
const ROW = 'padding:7px 0;border-bottom:1px solid var(--border, rgba(31,35,40,0.10));';

function parseJson(text) {
  if (!text) return null;
  if (typeof text === 'object') return text;
  try { return JSON.parse(text); } catch (err) { return null; }
}

// Limpa a marcação interna dos verbetes UBS sem despejar código:
// {L:palavra<...>} vira a palavra; {S:códigos} (referências
// codificadas) e {N:nnn} (nota) saem; {D:93.405} vira o domínio.
function limparMarcacaoUbs(text) {
  return String(text || '')
    .replace(/\{L:([^<}]+)(?:<[^}]*>)?\}/g, '$1')
    .replace(/\{D:([^}]+)\}/g, '(domínio $1)')
    .replace(/\{[A-Z]:[^}]*\}/g, '')
    .replace(/\s*\|\s*/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

// Rótulos pt-BR dos códigos da LXX (glossário do próprio módulo
// LXXMorfologia.ebapp, chave "glossario"). Só rótulo de interface;
// o dado continua no módulo.
const LXX_POS_PT = {
  noun: 'substantivo', 'proper noun': 'nome próprio', article: 'artigo',
  verb: 'verbo', participle: 'particípio', adjective: 'adjetivo',
  pronoun: 'pronome', preposition: 'preposição', conjunction: 'conjunção',
  particle: 'partícula', adverb: 'advérbio', numeral: 'numeral',
  interjection: 'interjeição', 'adverb/verb': 'advérbio/verbo'
};
const LXX_PARSING_PT = {
  sg: 'singular', pl: 'plural', masc: 'masculino', fem: 'feminino',
  neut: 'neutro', nom: 'nominativo', gen: 'genitivo', dat: 'dativo',
  acc: 'acusativo', voc: 'vocativo', '1st': '1ª pessoa', '2nd': '2ª pessoa',
  '3rd': '3ª pessoa', pres: 'presente', imperf: 'imperfeito', fut: 'futuro',
  aor: 'aoristo', perf: 'perfeito', plup: 'mais-que-perfeito',
  futperf: 'futuro perfeito', ind: 'indicativo', subj: 'subjuntivo',
  opt: 'optativo', imperat: 'imperativo', inf: 'infinitivo',
  ptc: 'particípio', act: 'voz ativa', mid: 'voz média', pass: 'voz passiva',
  comp: 'comparativo', superl: 'superlativo'
};
const LXX_CONFIANCA_PT = { high: 'alta', medium: 'média', low: 'baixa' };
const LXX_PROCEDENCIA_PT = {
  morpheus: 'analisador Morpheus (Perseus), análise única',
  context_resolved: 'resolvido pelo contexto',
  augmented: 'completado por paradigma/dicionário',
  first_candidate: 'primeiro candidato do analisador',
  post_processed: 'pós-processado por regra',
  explicitly_specified: 'especificado explicitamente'
};
const LXX_METODO_PAR_PT = {
  identity: 'mesma referência no TM e na LXX',
  tvtms: 'tabela de versificação TVTMS',
  block: 'correspondência por bloco',
  hand: 'ajuste manual da fonte',
  unpaired: 'sem correspondente no TM'
};

function lxxParsingPt(parsing) {
  return String(parsing || '').trim().split(/\s+/).filter(Boolean)
    .map((parte) => parte.split('/')
      .map((codigo) => LXX_PARSING_PT[codigo] || codigo).join('/'))
    .join(' · ');
}

export function createFontesNovasSections({ escapeHtml, formatReference, onUpdate }) {
  const estados = new Map();

  function estadoDe(sectionId) {
    if (!estados.has(sectionId)) {
      estados.set(sectionId, { chave: '', loading: false, dados: null, error: null });
    }
    return estados.get(sectionId);
  }

  // Carrega uma vez por chave (passagem/palavra). Com erro, só o
  // botão "Tentar de novo" recarrega (sem laço a cada renderização).
  function garantir(sectionId, chave, loader) {
    const estado = estadoDe(sectionId);
    if (estado.chave === chave && (estado.loading || estado.dados || estado.error)) return estado;
    estado.chave = chave;
    estado.loading = true;
    estado.dados = null;
    estado.error = null;
    loader()
      .then((dados) => {
        if (estado.chave !== chave) return;
        estado.loading = false;
        estado.dados = dados;
        onUpdate();
      })
      .catch((err) => {
        if (estado.chave !== chave) return;
        estado.loading = false;
        estado.error = err;
        onUpdate();
      });
    return estado;
  }

  function retry(sectionId) {
    const estado = estadoDe(sectionId);
    estado.chave = '';
    estado.loading = false;
    estado.dados = null;
    estado.error = null;
  }

  function erroHtml(sectionId, estado, rotuloModulo) {
    const msg = (estado.error && estado.error.message)
      || `Não foi possível ler ${rotuloModulo} instalado no tablet.`;
    return `<div style="${MUTED}">${escapeHtml(msg)}</div>
      <div><button type="button" class="mac-btn" data-fn-retry="${escapeHtml(sectionId)}">Tentar de novo</button></div>`;
  }

  function cartao(sectionId, titulo, inner) {
    return `
      <section class="mac-card" data-mac-section="${escapeHtml(sectionId)}">
        <div class="mac-card-title">${escapeHtml(titulo)}</div>
        ${inner}
      </section>
    `;
  }

  /* 1a — UBS: dicionário semântico da palavra selecionada */
  function buildUbsDicionario(ctx) {
    const tok = ctx.token || null;
    const strong = tok ? String(tok.strong || tok.strongExt || '').trim() : '';
    const titulo = `Dicionário semântico UBS — ${formatReference(ctx.book, ctx.chapter, ctx.verse)}`;
    if (!strong) {
      return cartao('ubs-dicionario', titulo,
        `<div style="${MUTED}">${tok
          ? 'Selecione uma palavra com código Strong no Interlinear para ver o verbete do dicionário semântico da UBS (grego do NT e hebraico do AT).'
          : 'Sem a base do Texto Original (macula_bible.db) não há palavra selecionada com código Strong para consultar o dicionário semântico da UBS.'}</div>`);
    }
    const estado = garantir('ubs-dicionario', `strong:${strong.toUpperCase()}`,
      () => ubsDicionarioPorStrong(strong));
    let inner = '';
    if (estado.error) {
      inner = erroHtml('ubs-dicionario', estado, 'o módulo UBSOpenLicense.ebapp');
    } else if (estado.loading || !estado.dados) {
      inner = `<div style="${MUTED}">Consultando o dicionário semântico da UBS (módulo no tablet)…</div>`;
    } else if (!estado.dados.length) {
      inner = `<div style="${MUTED}">Nenhum verbete da UBS para ${escapeHtml(strong)}${tok && tok.lemma ? ` (${escapeHtml(tok.lemma)})` : ''} neste módulo.</div>`;
    } else {
      inner = estado.dados.map((row) => ubsVerbeteHtml(row)).join('');
    }
    return cartao('ubs-dicionario', titulo, `
      <div style="${MUTED}font-size:12.4px;margin-bottom:6px;">
        Palavra selecionada: <strong>${escapeHtml(tok.surface || tok.lemma || '')}</strong>
        ${tok.lemma && tok.surface !== tok.lemma ? `· lema ${escapeHtml(tok.lemma)}` : ''}
        · ${escapeHtml(strong.toUpperCase())}
      </div>
      ${inner}
      <div style="${SMALL_MUTED}margin-top:10px;">
        Fonte: dicionários semânticos da United Bible Societies (UBS Open License, CC BY-SA 4.0),
        módulo UBSOpenLicense.ebapp. O português é o <strong>português oficial da UBS, não
        necessariamente a ARC</strong>; as referências seguem o padrão ARC e nenhuma citação
        bíblica é reproduzida aqui. Sem tradução em tempo de execução.
      </div>`);
  }

  function ubsVerbeteHtml(row) {
    const dados = parseJson(row.dados_json) || {};
    const lema = row.lema || dados.Lemma || '';
    const lingua = row.lingua === 'grego' ? 'grego' : (row.lingua === 'hebraico' ? 'hebraico' : row.lingua || '');
    const strongs = parseJson(row.strongs);
    const codigos = Array.isArray(strongs) ? strongs.join(', ') : String(row.strongs || '');
    const notas = (dados.Notes || [])
      .filter((n) => n && n.Content && (!n.LanguageCode || n.LanguageCode === 'pt'))
      .map((n) => `<div style="font-size:12.4px;margin-top:4px;">${escapeHtml(limparMarcacaoUbs(n.Content))}</div>`)
      .join('');
    const posPt = (pos) => String(pos || '')
      .replace(/\bnoun\b/g, 'substantivo').replace(/\bverb\b/g, 'verbo')
      .replace(/\badj\.?\b/g, 'adjetivo').replace(/\badv\.?\b/g, 'advérbio')
      .replace(/\bprep\.?\b/g, 'preposição').replace(/\bpron\.?\b/g, 'pronome')
      .replace(/\bpart\.?\b/g, 'partícula').replace(/\bsubst\./g, 'substantivo')
      .replace(/\bf\./g, 'feminino').replace(/\bm\./g, 'masculino')
      .replace(/\bf\b/g, 'feminino').replace(/\bm\b/g, 'masculino');
    const formas = (dados.BaseForms || []).map((bf) => {
      const pos = (bf.PartsOfSpeech || []).filter(Boolean).map(posPt).join(', ');
      const relacionados = (bf.RelatedLemmas || [])
        .map((r) => r && r.Word).filter(Boolean).join(', ');
      const sentidos = (bf.LEXMeanings || []).map((m, idx) => ubsSentidoHtml(m, idx)).join('');
      return `
        ${pos ? `<div style="${SMALL_MUTED}margin-top:6px;">Classe: ${escapeHtml(pos)}</div>` : ''}
        ${sentidos || `<div style="${MUTED}">Nenhum sentido registrado neste verbete.</div>`}
        ${relacionados ? `<div style="${SMALL_MUTED}margin-top:4px;">Palavras relacionadas: ${escapeHtml(relacionados)}</div>` : ''}`;
    }).join('');
    return `
      <div style="${ROW}">
        <div><strong style="font-size:15px;">${escapeHtml(lema)}</strong>
          <span style="${SMALL_MUTED}">${escapeHtml(lingua)}${codigos ? ` · ${escapeHtml(codigos)}` : ''}</span></div>
        ${formas}
        ${notas ? `<div style="${SMALL_MUTED}margin-top:8px;">Notas do verbete:</div>${notas}` : ''}
      </div>`;
  }

  function ubsSentidoHtml(meaning, idx) {
    const dominios = [...(meaning.LEXDomains || []), ...(meaning.LEXSubDomains || [])]
      .map((d) => d && d.Domain).filter(Boolean);
    const codigo = meaning.LEXEntryCode ? `domínio ${meaning.LEXEntryCode}` : '';
    const cabecalho = [codigo, ...dominios].filter(Boolean).join(' · ');
    const sentidosPt = (meaning.LEXSenses || [])
      .filter((s) => s && (!s.LanguageCode || s.LanguageCode === 'pt'));
    const corpo = sentidosPt.map((s) => {
      const glosas = (s.Glosses || []).filter(Boolean);
      const definicao = limparMarcacaoUbs(s.DefinitionLong || s.DefinitionShort || '');
      const comentario = limparMarcacaoUbs(s.Comments || '');
      return `
        ${glosas.length ? `<div><strong>${escapeHtml(glosas.join('; '))}</strong></div>` : ''}
        ${definicao ? `<div style="font-size:12.6px;">${escapeHtml(definicao)}</div>` : ''}
        ${comentario ? `<div style="font-size:12.4px;${MUTED}margin-top:3px;">${escapeHtml(comentario)}</div>` : ''}`;
    }).join('');
    const colocacoes = (meaning.LEXCollocations || []).filter(Boolean);
    const refs = meaning.LEXReferencesPt || [];
    const refsUnicas = [...new Set(refs)];
    return `
      <div style="margin-top:8px;">
        <div style="${SMALL_MUTED}">${idx + 1}.${cabecalho ? ` ${escapeHtml(cabecalho)}` : ''}</div>
        ${corpo || `<div style="${MUTED}">Sentido sem definição em português neste módulo.</div>`}
        ${colocacoes.length ? `<div style="${SMALL_MUTED}margin-top:3px;">Expressões: ${escapeHtml(colocacoes.join(' · '))}</div>` : ''}
        ${refs.length ? `<div style="${SMALL_MUTED}margin-top:3px;">${refs.length} ocorrência(s) em ${refsUnicas.length} referência(s): ${escapeHtml(refsUnicas.join(', '))}</div>` : ''}
      </div>`;
  }

  /* 1b — UBS: HOTTP (crítica textual do AT) */
  function buildUbsHottp(ctx) {
    const titulo = `HOTTP — crítica textual (UBS) — ${formatReference(ctx.book, ctx.chapter, ctx.verse)}`;
    const estado = garantir('ubs-hottp', `${ctx.book}:${ctx.chapter}:${ctx.verse}`,
      () => ubsHottpDoVersiculo(ctx.book, ctx.chapter, ctx.verse));
    let inner = '';
    if (estado.error) {
      inner = erroHtml('ubs-hottp', estado, 'o módulo UBSOpenLicense.ebapp');
    } else if (estado.loading || !estado.dados) {
      inner = `<div style="${MUTED}">Consultando o HOTTP (módulo no tablet)…</div>`;
    } else if (!estado.dados.length) {
      inner = `<div style="${MUTED}">Nenhuma observação do HOTTP registrada para este versículo.</div>`;
    } else {
      inner = estado.dados.map((row) => {
        const alternativas = parseJson(row.alternativas_json) || [];
        const altHtml = alternativas.map((alt) => {
          const versoes = (alt.versoes || [])
            .map((v) => `${v.versao}: “${v.texto}”`).join(' · ');
          const meta = [
            alt.classificacao ? `classificação da fonte: ${alt.classificacao}` : '',
            (alt.fatores || []).length ? `fatores da fonte: ${alt.fatores.join(', ')}` : ''
          ].filter(Boolean).join(' · ');
          return `
            <div style="margin-top:6px;">
              <div><strong dir="auto">${escapeHtml(alt.fonte || '')}</strong>
                ${meta ? `<span style="${SMALL_MUTED}">${escapeHtml(meta)}</span>` : ''}</div>
              ${alt.literal_pt ? `<div style="font-size:12.6px;">Literal (português da UBS): ${escapeHtml(alt.literal_pt)}</div>` : ''}
              ${versoes ? `<div style="${SMALL_MUTED}">Versões citadas pela fonte: ${escapeHtml(versoes)}</div>` : ''}
            </div>`;
        }).join('');
        return `
          <div style="${ROW}">
            <div><strong>${escapeHtml(row.referencia_pt || formatReference(ctx.book, ctx.chapter, ctx.verse))}</strong></div>
            ${row.observacao_pt
              ? `<div style="font-size:12.6px;margin-top:3px;">${escapeHtml(row.observacao_pt)}</div>`
              : `<div style="${SMALL_MUTED}margin-top:3px;">Observação detalhada sem tradução neste registro do módulo; abaixo ficam a sugestão e as leituras alternativas.</div>`}
            ${row.sugestao_pt ? `<div style="font-size:12.6px;margin-top:3px;"><strong>Sugestão de tradução (HOTTP):</strong> ${escapeHtml(row.sugestao_pt)}</div>` : ''}
            ${altHtml}
          </div>`;
      }).join('');
    }
    return cartao('ubs-hottp', titulo, `
      <div style="${MUTED}font-size:12.4px;margin-bottom:6px;">
        Hebrew Old Testament Text Project (HOTTP): observações de crítica textual e de tradução
        do Antigo Testamento, com as leituras alternativas e as versões que as seguem.
      </div>
      ${inner}
      <div style="${SMALL_MUTED}margin-top:10px;">
        Fonte: UBS Open License (CC BY-SA 4.0), módulo UBSOpenLicense.ebapp. A sugestão é
        <strong>tradução de trabalho em português da UBS, não é a ARC</strong>; citação bíblica,
        sempre pela ARC. Sem tradução em tempo de execução.
      </div>`);
  }

  /* 2 — CNTR: manuscritos gregos até 400 d.C. (só NT) */
  function buildCntr(ctx) {
    const titulo = `Manuscritos antigos (CNTR) — ${formatReference(ctx.book, ctx.chapter, ctx.verse)}`;
    const estado = garantir('cntr', `${ctx.book}:${ctx.chapter}:${ctx.verse}`,
      () => cntrDoVersiculo(ctx.book, ctx.chapter, ctx.verse));
    let inner = '';
    if (estado.error) {
      inner = erroHtml('cntr', estado, 'o módulo CNTRManuscritos.ebapp');
    } else if (estado.loading || !estado.dados) {
      inner = `<div style="${MUTED}">Consultando as testemunhas do CNTR (módulo no tablet)…</div>`;
    } else if (!estado.dados.length) {
      inner = `<div style="${MUTED}">Nenhuma testemunha do CNTR (até 400 d.C.) cobre este versículo.</div>`;
    } else {
      const rows = estado.dados;
      let classeAtual = null;
      const partes = [`<div style="${MUTED}font-size:12.4px;margin-bottom:4px;">${rows.length} testemunha(s) neste versículo, lista completa:</div>`];
      for (const row of rows) {
        if (row.classe_pt && row.classe_pt !== classeAtual) {
          classeAtual = row.classe_pt;
          partes.push(`<div style="${SMALL_MUTED}margin-top:10px;font-weight:600;">${escapeHtml(classeAtual)}</div>`);
        }
        const marcas = [
          Number(row.danificados) ? `${row.danificados} palavra(s) danificada(s)` : '',
          Number(row.ausentes) ? `${row.ausentes} ausente(s)` : '',
          Number(row.supridos) ? `${row.supridos} suprida(s)` : '',
          Number(row.correcoes) ? `${row.correcoes} correção(ões)` : ''
        ].filter(Boolean).join(' · ');
        partes.push(`
          <div style="${ROW}">
            <div><strong>${escapeHtml(row.nome_pt || row.sigla || row.testemunha || '')}</strong>
              ${row.tipo_pt ? `<span style="${SMALL_MUTED}">${escapeHtml(row.tipo_pt)}</span>` : ''}</div>
            <div lang="el" style="font-size:14px;margin-top:2px;">${escapeHtml(row.limpo || '')}</div>
            ${marcas ? `<div style="${SMALL_MUTED}">${escapeHtml(marcas)}</div>` : ''}
            ${row.mes ? `<details style="margin-top:3px;"><summary style="${SMALL_MUTED}cursor:pointer;">Transcrição com as marcações da fonte (MES)</summary><div lang="el" style="font-size:12.6px;${MUTED}margin-top:3px;">${escapeHtml(row.mes)}</div></details>` : ''}
          </div>`);
      }
      inner = partes.join('');
    }
    return cartao('cntr', titulo, `
      <div style="${MUTED}font-size:12.4px;margin-bottom:6px;">
        Transcrições dos manuscritos e citações gregas mais antigos do Novo Testamento
        (até 400 d.C.). O texto limpo vem como transcrito: sem acentos e com os nomina
        sacra abreviados (ex.: θν, θσ).
      </div>
      ${inner}
      <div style="${SMALL_MUTED}margin-top:10px;">
        Fonte: Center for New Testament Restoration (CNTR), transcrições CC BY-SA 4.0,
        módulo CNTRManuscritos.ebapp. Imagens dos manuscritos não estão no módulo
        (o site não as licencia em CC). Referência no padrão ARC.
      </div>`);
  }

  /* 7 — Versões orientais no original */
  function buildOrientais(ctx) {
    const titulo = `Versões Orientais — ${formatReference(ctx.book, ctx.chapter, ctx.verse)}`;
    const estado = garantir('orientais', `${ctx.book}:${ctx.chapter}:${ctx.verse}`,
      () => orientaisDoVersiculo(ctx.book, ctx.chapter, ctx.verse));
    let inner = '';
    if (estado.error) {
      inner = erroHtml('orientais', estado, 'o módulo VersoesOrientais.ebapp');
    } else if (estado.loading || !estado.dados) {
      inner = `<div style="${MUTED}">Consultando as versões orientais (módulo no tablet)…</div>`;
    } else if (!estado.dados.length) {
      inner = `<div style="${MUTED}">Nenhuma versão oriental deste módulo tem texto neste versículo.</div>`;
    } else {
      inner = estado.dados.map((row) => `
        <div style="${ROW}">
          <div><strong>${escapeHtml(row.nome_pt || row.fonte || '')}</strong>
            ${Number(row.nao_comercial) ? `<span style="${SMALL_MUTED}font-weight:600;">uso não comercial (NC)</span>` : ''}</div>
          <div dir="auto" style="font-size:15px;margin-top:3px;">${escapeHtml(row.texto || '')}</div>
          ${row.licenca ? `<div style="${SMALL_MUTED}margin-top:3px;">Licença: ${escapeHtml(row.licenca)}</div>` : ''}
        </div>`).join('');
    }
    return cartao('orientais', titulo, `
      <div style="${MUTED}font-size:12.4px;margin-bottom:6px;">
        O versículo no original de cada versão oriental do módulo (siríaco, copta, hebraico
        samaritano e tradição de Alepo), para comparar com o texto hebraico/grego.
      </div>
      ${inner}
      <div style="${SMALL_MUTED}margin-top:10px;">
        Fonte: módulo VersoesOrientais.ebapp, licença por fonte acima.
        <strong>Peshitta, Sedra (léxico siríaco do mesmo módulo) e Pentateuco Samaritano são
        CC BY-NC: uso não comercial.</strong> Textos nas línguas das versões, não é tradução
        nem citação da ARC; referência e nomes de livros no padrão ARC.
      </div>`);
  }

  /* 8 — LXX: morfologia de Rahlfs + versificação TM↔LXX */
  function buildLxx(ctx) {
    const titulo = `Septuaginta de Rahlfs — morfologia — ${formatReference(ctx.book, ctx.chapter, ctx.verse)}`;
    const estado = garantir('lxx-morfologia', `${ctx.book}:${ctx.chapter}:${ctx.verse}`,
      () => lxxVersiculo(ctx.book, ctx.chapter, ctx.verse));
    let inner = '';
    if (estado.error) {
      inner = erroHtml('lxx-morfologia', estado, 'o módulo LXXMorfologia.ebapp');
    } else if (estado.loading || !estado.dados) {
      inner = `<div style="${MUTED}">Consultando a morfologia da Septuaginta de Rahlfs (módulo no tablet)…</div>`;
    } else {
      const dados = estado.dados;
      const item = dados.item;
      const par = dados.parMt;
      const refLxx = `${ctx.chapter}:${ctx.verse}`;
      let versificacao = '';
      if (Array.isArray(par)) {
        const refsTm = Array.isArray(par[3]) ? par[3] : [];
        const metodo = LXX_METODO_PAR_PT[par[4]] || par[4] || '';
        if (refsTm.length && refsTm.join(',') === refLxx) {
          versificacao = `Versificação: LXX ${refLxx} = TM/ARC ${refLxx} (${metodo}).`;
        } else if (refsTm.length) {
          versificacao = `Atenção à numeração: esta seção mostra o versículo ${refLxx} na numeração da LXX (Rahlfs), que corresponde a ${refsTm.join(', ')} no TM/ARC (${metodo}).`;
        } else {
          versificacao = `Versificação: LXX ${refLxx} não tem correspondente no TM${par[5] ? ` (${par[5]})` : ''} (${metodo}).`;
        }
      }
      if (!item || !(item.tokens || []).length) {
        inner = `<div style="${MUTED}">Nenhum versículo ${escapeHtml(refLxx)} na Septuaginta de Rahlfs deste módulo para ${escapeHtml(dados.nomePt || 'este livro')}.</div>
          ${versificacao ? `<div style="${SMALL_MUTED}margin-top:4px;">${escapeHtml(versificacao)}</div>` : ''}`;
      } else {
        const texto = item.tokens.map((t) => t[0]).join(' ');
        const linhas = item.tokens.map((t) => {
          const [forma, lema, parsing, pos, procedencia, confianca] = t;
          const analise = [LXX_POS_PT[pos] || pos, lxxParsingPt(parsing)].filter(Boolean).join(' · ');
          const meta = [
            confianca ? `confiança ${LXX_CONFIANCA_PT[confianca] || confianca}` : '',
            procedencia ? (LXX_PROCEDENCIA_PT[procedencia] || procedencia) : ''
          ].filter(Boolean).join(' · ');
          return `
            <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:10px;${ROW}">
              <div style="min-width:0;"><strong lang="el" style="font-size:14.5px;">${escapeHtml(forma || '')}</strong>
                ${lema && lema !== forma ? `<div style="${SMALL_MUTED}">lema <span lang="el">${escapeHtml(lema)}</span></div>` : ''}</div>
              <div style="min-width:0;font-size:12.6px;">${escapeHtml(analise)}
                ${meta ? `<div style="${SMALL_MUTED}">${escapeHtml(meta)}</div>` : ''}</div>
            </div>`;
        }).join('');
        inner = `
          <div lang="el" style="font-size:15.5px;margin-bottom:4px;">${escapeHtml(texto)}</div>
          <div style="${SMALL_MUTED}margin-bottom:4px;">${item.tokens.length} palavra(s) analisada(s)${dados.nomePt ? ` · ${escapeHtml(dados.nomePt)}` : ''}${item.ref_original ? ` · referência da fonte: ${escapeHtml(item.ref_original)}` : ''}</div>
          ${versificacao ? `<div style="${SMALL_MUTED}margin-bottom:4px;">${escapeHtml(versificacao)}</div>` : ''}
          ${linhas}`;
      }
    }
    return cartao('lxx-morfologia', titulo, `
      <div style="${MUTED}font-size:12.4px;margin-bottom:6px;">
        Análise morfológica palavra a palavra da Septuaginta de Rahlfs (1935), com a
        correspondência de versificação entre o Texto Massorético (TM) e a LXX. É fonte
        diferente da Septuaginta CenterBLC (interlinear em Fontes Originais e recensões
        nesta aplicação): aqui o foco é a morfologia de Rahlfs, sem repetir aquele painel.
      </div>
      ${inner}
      <div style="${SMALL_MUTED}margin-top:10px;">
        Fonte: lxx-morph, morfologia da Septuaginta de Rahlfs, CC BY 4.0, módulo
        LXXMorfologia.ebapp. Grego no original; nomes de livros e referência no padrão ARC.
      </div>`);
  }

  const builders = {
    'ubs-dicionario': buildUbsDicionario,
    'ubs-hottp': buildUbsHottp,
    cntr: buildCntr,
    orientais: buildOrientais,
    'lxx-morfologia': buildLxx
  };

  return {
    build(sectionId, ctx) {
      const builder = builders[sectionId];
      return builder ? builder(ctx) : '';
    },
    retry
  };
}
