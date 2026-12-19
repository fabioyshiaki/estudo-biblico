/**
 * Estúdio Visual → Casa e Cotidiano (Item 44 do plano das 24
 * ferramentas, 19/12/2026).
 *
 * Pílulas: Casa rural de quatro cômodos / Casa urbana com pátio /
 * Residência rica com peristilo. Planta SVG clicável; elemento
 * reconstruído tracejado com legenda. Cômodo/objeto com ficha e
 * passagem na versão escolhida; objeto só com foto real CC0 que
 * carregue no app (sob demanda ao tocar, erro declarado) — sem foto
 * real, objeto fora/declarado, nunca foto inventada. Telhado
 * Mc 2:4 × telhas Lc 5:19 e lamparina/dracma Lc 15:8 clicáveis.
 * Selos Fato/Inferência; sem popup; rolagem preservada; "Fim da
 * lista"; degradação honesta sem o CasaCotidiano.ebapp.
 */
import { loadHouseData } from '../formats/house-service.js';
import {
  getSelectedComparisonBiblePath, renderComparisonBibleSelectHtml,
  bindComparisonBibleSelect, readVersePlainText
} from './comparison-version-picker.js';
import {
  ensureEvidenceUiStyles, escapeEvidenceHtml as esc,
  renderEvidenceBadge, renderCollapsibleGroup, renderStatusBox,
  renderSourceLicenseFooter, renderPassagePill, bindPassagePills,
  renderEndOfList, captureEvScroll, restoreEvScroll
} from './evidence-ui.js';

const SCOPE_KEY = 'casa-cotidiano';

export function renderHouseTab(container, opts = {}) {
  if (!container) return () => {};
  ensureEvidenceUiStyles();
  const state = {
    data: undefined, error: '',
    houseId: 'urbana-patio', roomId: 'patio',
    selectedKind: 'comodo', selectedId: 'patio',
    showPhotoFor: '',
    verseTexts: new Map(),
    comparisonPath: getSelectedComparisonBiblePath(SCOPE_KEY)
  };
  let destroyed = false;

  async function load() {
    state.data = undefined; state.error = '';
    render();
    try {
      state.data = await loadHouseData();
    } catch (err) {
      state.error = err && err.message ? err.message : String(err);
      state.data = null;
    }
    if (!destroyed) render();
  }

  function house() {
    return (state.data.casas || []).find((h) => h.id === state.houseId)
      || (state.data.casas || [])[0];
  }

  function verseTextFor(book, chapter, verse) {
    if (!state.comparisonPath) return null;
    const key = `${state.comparisonPath}|${book}|${chapter}|${verse}`;
    if (state.verseTexts.has(key)) return state.verseTexts.get(key);
    state.verseTexts.set(key, null);
    readVersePlainText(state.comparisonPath, book, chapter, verse)
      .then((text) => { state.verseTexts.set(key, text || ''); })
      .catch(() => { state.verseTexts.set(key, ''); })
      .finally(() => { if (!destroyed) render(); });
    return null;
  }

  function passagesHtml(passagens) {
    return (passagens || []).map(([b, c, v]) => {
      const text = verseTextFor(b, c, v);
      return `<div class="ev-verse">${renderPassagePill(b, c, v)}
        ${text === null ? '<span class="ev-muted">carregando…</span>' : text ? esc(text) : '<span class="ev-muted">(sem texto nesta versão)</span>'}</div>`;
    }).join('');
  }

  // Rótulo proporcional ao cômodo (correção 19/12/2026: fonte fixa
  // vazava/sobrepunha): quebra o nome em linhas e reduz a fonte até
  // caber na largura/altura do retângulo, sem sair da planta. O
  // font-size vai também inline com !important porque a regra global
  // de legibilidade (#vs-body svg text, 13.8px !important em
  // editorial-overlays.css) vencia o atributo e, num viewBox 100x70,
  // 13.8 unidades viram rótulo gigante no tablet — era por isso que a
  // correção anterior não aparecia no aparelho.
  function roomLabelHtml(room) {
    const words = String(room.nome || '').split(/\s+/).filter(Boolean);
    for (let font = 3.0; font >= 1.7; font -= 0.15) {
      const maxChars = Math.max(4, Math.floor((room.w - 2.5) / (font * 0.56)));
      const lines = [];
      let line = '';
      for (const word of words) {
        if (line && (line.length + 1 + word.length) > maxChars) {
          lines.push(line); line = word;
        } else {
          line = line ? `${line} ${word}` : word;
        }
      }
      if (line) lines.push(line);
      const widest = Math.max(...lines.map((l) => l.length));
      if (widest * font * 0.56 <= room.w - 2
          && lines.length * font * 1.22 <= room.h - 1.5) {
        const cy = room.y + room.h / 2;
        const startY = cy - ((lines.length - 1) * font * 1.22) / 2;
        return `<text x="${room.x + room.w / 2}" y="${startY.toFixed(2)}" text-anchor="middle"
            dominant-baseline="middle" font-size="${font.toFixed(2)}" fill="var(--text-main)"
            style="pointer-events:none;font-size:${font.toFixed(2)}px !important;">${lines.map((l, i) =>
              `<tspan x="${room.x + room.w / 2}" dy="${i === 0 ? 0 : (font * 1.22).toFixed(2)}">${esc(l)}</tspan>`).join('')}</text>`;
      }
    }
    return '';
  }

  function planSvgHtml(current) {
    const rooms = current.comodos.map((room) => {
      const selected = state.selectedKind === 'comodo' && state.selectedId === room.id;
      return `
        <g data-house-room="${esc(room.id)}" style="cursor:pointer;">
          <rect x="${room.x}" y="${room.y}" width="${room.w}" height="${room.h}" rx="1.5"
            fill="${selected ? 'var(--accent)' : 'var(--bg-subtle)'}"
            fill-opacity="${selected ? '0.25' : '1'}"
            stroke="${selected ? 'var(--accent)' : 'var(--border)'}"
            stroke-width="${selected ? '1.2' : '0.7'}"
            ${room.reconstruido ? 'stroke-dasharray="2.5 1.8"' : ''}></rect>
          ${roomLabelHtml(room)}
        </g>`;
    }).join('');
    return `
      <svg viewBox="0 0 100 70" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Planta esquemática: ${esc(current.nome)}"
        style="width:100%;height:auto;display:block;background:var(--surface);border:1px solid var(--border);border-radius:12px;">
        ${rooms}
      </svg>
      <p class="ev-muted" style="margin:6px 0 0;">Planta esquemática (não é uma casa escavada específica).
        Contorno <strong>tracejado</strong> = elemento reconstruído a partir de fundações.
        Toque num cômodo para a ficha.</p>`;
  }

  function detailHtml() {
    const current = house();
    let item = null; let badge = 'Inferência'; let photo = null;
    if (state.selectedKind === 'comodo') {
      item = current.comodos.find((r) => r.id === state.selectedId);
    } else if (state.selectedKind === 'objeto') {
      item = (state.data.objetos || []).find((o) => o.id === state.selectedId);
      badge = 'Fato'; photo = item && item.foto;
    } else {
      item = (state.data.estruturas || []).find((e) => e.id === state.selectedId);
    }
    if (!item) return '';
    const photoBlock = state.selectedKind === 'objeto'
      ? (state.showPhotoFor === item.id
        ? `<img src="${esc(photo.imagemPequenaUrl || photo.imagemUrl)}"
             alt="Foto real: ${esc(photo.tituloOriginal)}"
             style="max-width:100%;max-height:300px;border-radius:12px;display:block;margin-top:8px;"
             onerror="this.outerHTML='<p class=&quot;ev-muted&quot;>A foto real não carregou neste aparelho (rede/museu). Objeto mantido só com a ficha, sem substituta inventada.</p>'">
           <p class="ev-muted" style="margin:6px 0 0;">Foto real: ${esc(photo.tituloOriginal)}
             ${photo.cultura ? `· ${esc(photo.cultura)}` : ''}
             ${photo.periodo ? `· ${esc(photo.periodo)}` : ''}
             · ${esc(photo.museu)} · licença ${esc(photo.licenca)}</p>`
        : `<button type="button" class="ev-btn" data-house-photo="${esc(item.id)}" style="margin-top:8px;">
             Ver foto real (museu, ${esc(photo.licenca)})</button>`)
      : (state.selectedKind === 'estrutura'
        ? '<p class="ev-muted" style="margin:8px 0 0;">Sem foto real desta estrutura — ficha declarada, nenhuma imagem inventada.</p>'
        : '');
    return `
      <section class="ev-card" style="margin:10px 0 6px;">
        <div class="ev-card-head">
          <span class="ev-title">${esc(item.nome)}</span>
          <span>${renderEvidenceBadge(badge)}${item.reconstruido ? ' ' + renderEvidenceBadge('Inferência') : ''}</span>
        </div>
        <p class="ev-muted" style="margin:0;">${esc(item.ficha)}</p>
        ${photoBlock}
        ${passagesHtml(item.passagens)}
      </section>`;
  }

  function bodyHtml() {
    if (state.data === undefined) {
      return renderStatusBox({ kind: 'loading', title: 'Carregando a casa antiga…', message: 'Lendo o módulo CasaCotidiano instalado.' });
    }
    if (!state.data) {
      return renderStatusBox({ kind: 'error', title: 'Módulo não instalado', message: state.error, copyableDetail: state.error })
        + '<button type="button" class="ev-btn" data-house-retry>Tentar de novo</button>';
    }
    const current = house();
    const objetos = state.data.objetos || [];
    const estruturas = state.data.estruturas || [];
    const semFoto = state.data.objetosSemFotoReal || [];
    return `
      <section class="ev-card">
        <div class="ev-card-head">
          <span class="ev-title">${esc(current.nome)}</span>
          <span>${renderEvidenceBadge('Inferência')}</span>
        </div>
        <p class="ev-muted" style="margin:0;">${esc(current.periodo)}. ${esc(current.descricao)}</p>
        <div style="margin-top:10px;">${planSvgHtml(current)}</div>
      </section>
      ${detailHtml()}
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">Objetos do cotidiano (foto real)</span>
          <span>${renderEvidenceBadge('Fato')}</span></div>
        <div class="ev-row" role="group" aria-label="Objetos">
          ${objetos.map((o) => `
            <button type="button" class="ev-chip${state.selectedKind === 'objeto' && state.selectedId === o.id ? ' is-active' : ''}"
              data-house-object="${esc(o.id)}">${esc(o.nome)}</button>`).join('')}
        </div>
        ${semFoto.length ? `<p class="ev-muted" style="margin:8px 0 0;">Fora da lista por falta de foto real CC0: ${esc(semFoto.join(', '))}.</p>` : ''}
      </section>
      <section class="ev-card">
        <div class="ev-card-head"><span class="ev-title">Estruturas (sem foto, declarado)</span>
          <span>${renderEvidenceBadge('Inferência')}</span></div>
        <div class="ev-row" role="group" aria-label="Estruturas">
          ${estruturas.map((e) => `
            <button type="button" class="ev-chip${state.selectedKind === 'estrutura' && state.selectedId === e.id ? ' is-active' : ''}"
              data-house-structure="${esc(e.id)}">${esc(e.nome)}</button>`).join('')}
        </div>
      </section>
      <div data-accordion-group="casa" style="display:flex;flex-direction:column;gap:9px;">
        ${renderCollapsibleGroup({
          title: 'Telhado de barro × telhas: Mc 2:4 e Lc 5:19',
          summary: 'dois relatos, duas coberturas',
          bodyHtml: `<p class="ev-muted" style="margin:0;">Marcos descreve abrir o telhado e
            cavar (cobertura de vigas, galhos e barro socado, comum na Galileia);
            Lucas fala em descer "por entre as telhas" (telha de barro cozido, comum
            em cidade de influência grega/romana). Não é contradição de cenário:
            são os dois tipos de cobertura que existiam lado a lado.</p>
            ${passagesHtml([[41, 2, 4], [42, 5, 19]])}`
        })}
      </div>
      ${renderEndOfList()}
      ${renderSourceLicenseFooter([
        { label: 'Fotos dos objetos', license: 'CC0-1.0, museu indicado na legenda de cada foto' },
        { label: 'Plantas', license: 'esquemas gerais dos tipos escavados; reconstruído tracejado' },
        { label: 'Texto das passagens', license: 'versão de comparação escolhida por você' }
      ])}`;
  }

  function controlsHtml() {
    const casas = (state.data && state.data.casas) || [
      { id: 'rural-4-comodos', nome: 'Casa rural de quatro cômodos' },
      { id: 'urbana-patio', nome: 'Casa urbana com pátio' },
      { id: 'peristilo', nome: 'Residência rica com peristilo' }
    ];
    return `
      <div class="ev-row" role="group" aria-label="Tipo de casa">
        ${casas.map((h) => `
          <button type="button" class="ev-chip${state.houseId === h.id ? ' is-active' : ''}"
            data-house-type="${esc(h.id)}">${esc(h.nome)}</button>`).join('')}
      </div>
      <div style="margin-top:10px;">
        ${renderComparisonBibleSelectHtml(SCOPE_KEY, { label: 'Versão das passagens' })}
      </div>`;
  }

  function render() {
    if (destroyed) return;
    const prevScrollTop = captureEvScroll(container);
    container.innerHTML = `<div class="ev-wrap" style="padding:12px;overflow-y:auto;max-height:100%;box-sizing:border-box;">
              ${opts.docked ? '' : controlsHtml()}
        <p class="ev-intro">Como era a casa e os objetos do dia a dia — planta clicável, reconstruído tracejado, objeto só com foto real de museu.</p>
        <details class="ev-about"><summary>Sobre esta tela ▾</summary><p class="ev-muted" style="margin-top:6px;">Como era a casa e os objetos do dia a dia —
          planta clicável, reconstruído tracejado, objeto só com foto real de museu.
          ${renderEvidenceBadge('Fato')} ${renderEvidenceBadge('Inferência')}</p></details>
      
      ${bodyHtml()}
    </div>`;
    restoreEvScroll(container, prevScrollTop);
    if (!opts.docked) bindControls(container);
    bindBody(container);
    if (typeof opts.syncTopControls === 'function') opts.syncTopControls();
  }

  function bindControls(root) {
    root.querySelectorAll('[data-house-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.houseId = btn.getAttribute('data-house-type');
        const current = state.data ? house() : null;
        state.selectedKind = 'comodo';
        state.selectedId = current && current.comodos[0] ? current.comodos[0].id : 'patio';
        render();
      });
    });
    bindComparisonBibleSelect(root, SCOPE_KEY, (path) => {
      state.comparisonPath = path;
      state.verseTexts.clear();
      render();
    });
  }

  function bindBody(root) {
    bindPassagePills(root, (ref) => {
      if (typeof opts.onNavigateVerse === 'function') opts.onNavigateVerse(ref);
    });
    root.querySelectorAll('[data-house-room]').forEach((el) => {
      el.addEventListener('click', () => {
        state.selectedKind = 'comodo';
        state.selectedId = el.getAttribute('data-house-room');
        render();
      });
    });
    root.querySelectorAll('[data-house-object]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedKind = 'objeto';
        state.selectedId = btn.getAttribute('data-house-object');
        render();
      });
    });
    root.querySelectorAll('[data-house-structure]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedKind = 'estrutura';
        state.selectedId = btn.getAttribute('data-house-structure');
        render();
      });
    });
    root.querySelectorAll('[data-house-photo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.showPhotoFor = btn.getAttribute('data-house-photo');
        render();
      });
    });
    const retry = root.querySelector('[data-house-retry]');
    if (retry) retry.addEventListener('click', load);
  }

  if (opts.docked && typeof opts.registerTopControls === 'function') {
    opts.registerTopControls({
      getLabel: () => 'Casa e Cotidiano',
      hasDot: () => false,
      buildHtml: () => `<section class="vs-card">${controlsHtml()}</section>`,
      bind: (slot) => bindControls(slot),
      onRefresh: () => load()
    });
  }
  render();
  load();
  return () => { destroyed = true; };
}
