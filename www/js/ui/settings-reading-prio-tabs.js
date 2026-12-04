/**
 * Abas "Leitura", "Prioridades" e "Dados & Offline" de Configurações.
 * Extraídas de sources-modal.js para manter módulos enxutos e seguros para manutenção.
 */

import { store } from '../core/store.js';
import { eventBus, EVENTS } from '../core/events.js';
import {
  setActiveWorkspace,
  setWorkspaceScroll,
  patchWorkspaceState,
  flushWorkspaceState
} from '../core/workspace-state.js';
import {
  ROUTING_CATEGORIES,
  getAllRoutingPreferences,
  setRoutingPreference,
  doesDictionaryMatchRoutingCategory,
  getModuleProfile,
  getLanguageMeta,
  getDictProfileMeta
} from '../core/module-capabilities.js';
import {
  getOfflinePackagesStatus,
  clearAllOfflineGeoData
} from '../formats/geo-layers-service.js';
import {
  loadUnifiedHistory,
  clearUnifiedHistory
} from './unified-search-config.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getDictSelectLabel(mod) {
  if (!mod) return '';
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  const base = sortBy === 'title'
    ? (mod.title || mod.abbr || mod.fileName || '')
    : (mod.abbr || mod.title || mod.fileName || '');
  const prof = getModuleProfile(mod);
  const metaBits = [];
  if (prof && prof.language) metaBits.push(getLanguageMeta(prof.language).shortLabel);
  if (prof && prof.profile) metaBits.push(getDictProfileMeta(prof.profile).label);
  return metaBits.length ? `${base} (${metaBits.join(' • ')})` : base;
}

export function createReadingPrioDataTabs({
  modal,
  isModalOpen,
  isTabActive,
  switchToTab
}) {
  let offlineStatus = null;
  let offlineStatusLoaded = false;
  let clearingOffline = false;

  async function ensureOfflineStatusLoaded(force = false) {
    if (offlineStatusLoaded && !force) return;
    offlineStatusLoaded = true;
    try {
      const res = await getOfflinePackagesStatus();
      if (!isModalOpen()) return;
      offlineStatus = res || null;
      if (isTabActive('data')) {
        renderDataTab();
      }
    } catch (err) {
      offlineStatus = null;
    }
  }

  // ==========================================================================
  // ABA 1: LEITURA
  // ==========================================================================
  function renderReadingTab() {
    const prefs = store.getPrefs();
    const sortBy = prefs.bibleSortBy === 'title' ? 'title' : 'abbr';
    const curLineHeight = Number(prefs.lineHeight) || 1.72;
    const showLemma = prefs.showLemma !== false;
    const showTranslit = prefs.showTranslit !== false;
    const showGloss = prefs.showGloss !== false;
    const showLexCodes = prefs.showLexCodes !== false;
    const showFootnotes = prefs.showFootnotes !== false;
    const showBookIntro = prefs.showBookIntro !== false;
    const showVerseBadges = prefs.showVerseBadges !== false;

    const themes = [
      { id: 'paper', label: 'Papel' },
      { id: 'light', label: 'Claro' },
      { id: 'sepia', label: 'Sépia' },
      { id: 'dark', label: 'Noturno' }
    ];

    const lineHeights = [
      { val: 1.55, label: 'Compacto' },
      { val: 1.72, label: 'Confortável' },
      { val: 1.95, label: 'Amplo' }
    ];

    const isLhSelected = (v) => Math.abs(curLineHeight - v) < 0.08;

    modal.body.innerHTML = `
      <div class="settings-card">
        <div class="row-title">Tema de leitura</div>
        <div class="theme-grid">
          ${themes.map((t) => `
            <button type="button" class="theme-chip ${prefs.theme === t.id ? 'active' : ''}" data-set-theme="${t.id}">
              ${t.label}
            </button>
          `).join('')}
        </div>
      </div>

      <div class="settings-card">
        <div class="section-label">Tipografia e proporção</div>
        <div class="setting-row">
          <span>Tamanho da fonte (${prefs.fontSize}px)</span>
          <div class="browser-actions" style="margin: 0;">
            <button type="button" class="secondary-btn" id="btn-font-dec">A-</button>
            <button type="button" class="secondary-btn" id="btn-font-inc">A+</button>
          </div>
        </div>
        <div class="setting-row">
          <span>Família da fonte</span>
          <div class="browser-actions" style="margin: 0;">
            <button type="button" class="${prefs.fontFamily === 'serif' ? 'primary-btn' : 'secondary-btn'}" data-set-font="serif">Serifa</button>
            <button type="button" class="${prefs.fontFamily === 'sans' ? 'primary-btn' : 'secondary-btn'}" data-set-font="sans">Sem serifa</button>
          </div>
        </div>
        <div class="setting-row">
          <span>Espaçamento entre linhas</span>
          <div class="browser-actions" style="margin: 0;">
            ${lineHeights.map((lh) => `
              <button type="button" class="${isLhSelected(lh.val) ? 'primary-btn' : 'secondary-btn'}" data-set-lh="${lh.val}">
                ${lh.label}
              </button>
            `).join('')}
          </div>
        </div>
        <div class="setting-row">
          <label for="chk-justify">Texto justificado</label>
          <input type="checkbox" id="chk-justify" ${prefs.justifyText ? 'checked' : ''} />
        </div>
      </div>

      <div class="settings-card">
        <div class="section-label">Informações nas palavras (empilhadas abaixo)</div>
        <div class="setting-row">
          <label for="chk-strongs">Códigos Strong</label>
          <input type="checkbox" id="chk-strongs" ${prefs.showStrongs ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-morph">Morfologia</label>
          <input type="checkbox" id="chk-morph" ${prefs.showMorph ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-lemma">Lema / Raiz</label>
          <input type="checkbox" id="chk-lemma" ${showLemma ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-translit">Transliteração / Fonética</label>
          <input type="checkbox" id="chk-translit" ${showTranslit ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-gloss">Tradução / Glosa</label>
          <input type="checkbox" id="chk-gloss" ${showGloss ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-lex-codes">Outros códigos (LN, BDB, TWOT, GK, Freq.)</label>
          <input type="checkbox" id="chk-lex-codes" ${showLexCodes ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-footnotes">Notas de rodapé</label>
          <input type="checkbox" id="chk-footnotes" ${showFootnotes ? 'checked' : ''} />
        </div>
      </div>

      <div class="settings-card">
        <div class="section-label">Estudo e exibição do texto</div>
        <div class="setting-row">
          <span>Organizar módulos por</span>
          <div class="browser-actions" style="margin: 0;">
            <button type="button" class="${sortBy === 'abbr' ? 'primary-btn' : 'secondary-btn'}" data-set-bible-sort="abbr">Abreviação</button>
            <button type="button" class="${sortBy === 'title' ? 'primary-btn' : 'secondary-btn'}" data-set-bible-sort="title">Descrição</button>
          </div>
        </div>
        <div class="setting-row">
          <label for="chk-book-intro">Exibir Ficha Introdutória do Livro no cap. 1</label>
          <input type="checkbox" id="chk-book-intro" ${showBookIntro ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-verse-badges">Exibir selos no final do versículo (Ref., Mapa, Pessoas, Eventos)</label>
          <input type="checkbox" id="chk-verse-badges" ${showVerseBadges ? 'checked' : ''} />
        </div>
      </div>
    `;

    modal.body.querySelectorAll('[data-set-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.updatePrefs({ theme: btn.dataset.setTheme });
        renderReadingTab();
      });
    });

    modal.body.querySelectorAll('[data-set-bible-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.updatePrefs({ bibleSortBy: btn.dataset.setBibleSort });
        renderReadingTab();
      });
    });

    modal.body.querySelector('#btn-font-dec')?.addEventListener('click', () => {
      store.updatePrefs({ fontSize: Math.max(14, prefs.fontSize - 1) });
      renderReadingTab();
    });

    modal.body.querySelector('#btn-font-inc')?.addEventListener('click', () => {
      store.updatePrefs({ fontSize: Math.min(32, prefs.fontSize + 1) });
      renderReadingTab();
    });

    modal.body.querySelectorAll('[data-set-font]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.updatePrefs({ fontFamily: btn.dataset.setFont });
        renderReadingTab();
      });
    });

    modal.body.querySelectorAll('[data-set-lh]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextLh = Number(btn.dataset.setLh) || 1.72;
        store.updatePrefs({ lineHeight: nextLh });
        renderReadingTab();
      });
    });

    modal.body.querySelector('#chk-justify')?.addEventListener('change', (ev) => {
      store.updatePrefs({ justifyText: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-strongs')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showStrongs: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-morph')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showMorph: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-lemma')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showLemma: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-translit')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showTranslit: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-gloss')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showGloss: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-lex-codes')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showLexCodes: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-footnotes')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showFootnotes: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-book-intro')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showBookIntro: Boolean(ev.target.checked) });
    });

    modal.body.querySelector('#chk-verse-badges')?.addEventListener('change', (ev) => {
      store.updatePrefs({ showVerseBadges: Boolean(ev.target.checked) });
    });
  }

  // ==========================================================================
  // ABA 3: PRIORIDADES (Principal e Secundário por Tipo de Dicionário)
  // ==========================================================================
  function renderPrioritiesTab() {
    const allDicts = store.getDictionaries();
    if (!allDicts.length) {
      modal.body.innerHTML = `
        <div class="settings-card">
          <div class="row-title">Nenhum dicionário instalado</div>
          <p class="row-sub" style="margin: 6px 0 12px;">
            Adicione arquivos .dct.mybible na aba Fontes para definir os dicionários principais e secundários de cada categoria.
          </p>
          <button type="button" class="primary-btn" id="cfg-prio-go-sources">Ir para Fontes</button>
        </div>
      `;
      modal.body.querySelector('#cfg-prio-go-sources')?.addEventListener('click', () => {
        if (typeof switchToTab === 'function') switchToTab('sources');
      });
      return;
    }

    const prefsMap = getAllRoutingPreferences();
    const configuredCount = ROUTING_CATEGORIES.filter((c) => {
      const p = prefsMap[c.id];
      return Boolean(p && (p.primary || p.secondary));
    }).length;

    const buildDictOptions = (catId, selectedPath, excludePath = '') => {
      const compatible = [];
      const others = [];
      for (const mod of allDicts) {
        if (excludePath && mod.path === excludePath) continue;
        if (doesDictionaryMatchRoutingCategory(mod, catId)) compatible.push(mod);
        else others.push(mod);
      }

      const renderOpt = (m) => (
        `<option value="${escapeHtml(m.path)}"${m.path === selectedPath ? ' selected' : ''}>${escapeHtml(getDictSelectLabel(m))}</option>`
      );

      let html = `<option value=""${!selectedPath ? ' selected' : ''}>Automático (qualquer compatível)</option>`;
      if (compatible.length) {
        html += `<optgroup label="Compatíveis (${compatible.length})">${compatible.map(renderOpt).join('')}</optgroup>`;
      }
      if (others.length) {
        html += `<optgroup label="Outros dicionários (${others.length})">${others.map(renderOpt).join('')}</optgroup>`;
      }
      return html;
    };

    const cardsHtml = ROUTING_CATEGORIES.map((cat) => {
      const rec = prefsMap[cat.id] || { primary: '', secondary: '' };
      return `
        <div class="settings-card">
          <div class="row-title">${escapeHtml(cat.label)}</div>
          <p class="row-sub" style="margin: 3px 0 10px;">${escapeHtml(cat.description)}</p>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;">
            <label style="display:flex;flex-direction:column;gap:4px;">
              <span class="section-label" style="margin:0;">Principal</span>
              <select class="map-select" data-prio-primary="${escapeHtml(cat.id)}" aria-label="Dicionário principal para ${escapeHtml(cat.label)}">
                ${buildDictOptions(cat.id, rec.primary, '')}
              </select>
            </label>
            <label style="display:flex;flex-direction:column;gap:4px;">
              <span class="section-label" style="margin:0;">Secundário</span>
              <select class="map-select" data-prio-secondary="${escapeHtml(cat.id)}" aria-label="Dicionário secundário para ${escapeHtml(cat.label)}">
                ${buildDictOptions(cat.id, rec.secondary, rec.primary)}
              </select>
            </label>
          </div>
        </div>
      `;
    }).join('');

    modal.body.innerHTML = `
      <div class="settings-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div class="row-title">Direcionamento ao clicar na Bíblia</div>
          ${configuredCount > 0 ? `<button type="button" class="danger-btn" id="cfg-prio-clear-all">Limpar (${configuredCount})</button>` : ''}
        </div>
        <p class="row-sub" style="margin: 5px 0 0;">
          Ao tocar em uma palavra ou código na Bíblia, o aplicativo consulta primeiro o <strong>Principal</strong>; não encontrando verbete, tenta o <strong>Secundário</strong>; se ainda não houver, busca automaticamente em qualquer outro dicionário compatível.
        </p>
      </div>
      ${cardsHtml}
    `;

    modal.body.querySelector('#cfg-prio-clear-all')?.addEventListener('click', () => {
      for (const cat of ROUTING_CATEGORIES) {
        setRoutingPreference(cat.id, { primary: '', secondary: '' });
      }
      eventBus.emit(EVENTS.TOAST, 'Prioridades de dicionários restauradas para automático.');
      renderPrioritiesTab();
    });

    modal.body.querySelectorAll('[data-prio-primary]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const catId = sel.getAttribute('data-prio-primary');
        if (!catId) return;
        setRoutingPreference(catId, { primary: sel.value || '' });
        renderPrioritiesTab();
      });
    });

    modal.body.querySelectorAll('[data-prio-secondary]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const catId = sel.getAttribute('data-prio-secondary');
        if (!catId) return;
        setRoutingPreference(catId, { secondary: sel.value || '' });
        renderPrioritiesTab();
      });
    });
  }

  // ==========================================================================
  // ABA 5: DADOS & OFFLINE (Cache de Mapas/Fotos, Históricos, Memória)
  // ==========================================================================
  function renderDataTab() {
    ensureOfflineStatusLoaded(false);

    const histBible = loadUnifiedHistory('bible').length;
    const histCmt = loadUnifiedHistory('commentary').length;
    const histDict = loadUnifiedHistory('dictionary').length;
    const totalHist = histBible + histCmt + histDict;

    let offlineCardHtml = '<p class="row-sub" style="margin:6px 0 0;">Verificando armazenamento offline...</p>';
    if (offlineStatus) {
      if (!offlineStatus.supported) {
        offlineCardHtml = '<p class="row-sub" style="margin:6px 0 0;">Armazenamento IndexedDB indisponível neste ambiente.</p>';
      } else {
        const downloadedPkgs = (offlineStatus.packages || []).filter((p) => p.downloaded).length;
        const customCount = (offlineStatus.customGeoLayers || []).length;
        offlineCardHtml = `
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px;">
            <div class="browser-path" style="margin:0;">
              <strong>Total salvo offline:</strong> ${escapeHtml(offlineStatus.formattedTotal || '0 B')}
              • ${downloadedPkgs} pacote(s) GeoJSON
              ${customCount > 0 ? ` • ${customCount} camada(s) importada(s)` : ''}
              ${offlineStatus.cachedMediaCount > 0 ? ` • ${offlineStatus.cachedMediaCount} foto(s) aérea(s) (${escapeHtml(offlineStatus.cachedMediaFormatted)})` : ''}
            </div>
            <div class="browser-actions" style="margin:0;">
              <button type="button" class="secondary-btn" id="cfg-refresh-offline">Atualizar uso</button>
              <button type="button" class="danger-btn" id="cfg-clear-offline" ${offlineStatus.totalBytes > 0 && !clearingOffline ? '' : 'disabled'}>
                ${clearingOffline ? 'Limpando...' : 'Limpar cache offline'}
              </button>
            </div>
          </div>
        `;
      }
    }

    modal.body.innerHTML = `
      <div class="settings-card">
        <div class="row-title">Armazenamento offline (Mapas e Fotos Aéreas)</div>
        <p class="row-sub" style="margin: 4px 0 6px;">
          Reúne pacotes geográficos baixados e pranchas das Fotos Aéreas de 1917–1925 salvas localmente.
        </p>
        ${offlineCardHtml}
      </div>

      <div class="settings-card">
        <div class="row-title">Históricos da Pesquisa Unificada</div>
        <p class="row-sub" style="margin: 4px 0 10px;">
          Termos recentes salvos para sugestão rápida: <strong>${histBible}</strong> em Bíblias • <strong>${histCmt}</strong> em Comentários • <strong>${histDict}</strong> em Dicionários.
        </p>
        <div class="browser-actions" style="margin:0;">
          <button type="button" class="danger-btn" id="cfg-clear-search-hist" ${totalHist > 0 ? '' : 'disabled'}>
            Limpar todos os históricos (${totalHist})
          </button>
        </div>
      </div>

      <div class="settings-card">
        <div class="row-title">Memória de telas e posição de rolagem</div>
        <p class="row-sub" style="margin: 4px 0 10px;">
          Restaura a memória das telas abertas (Exegese, Mapas, Fotos, Linha do Tempo, Personagens, Estúdio Visual, Pesquisa e IA) sem apagar suas fontes, prioridades, favoritos nem chave de API.
        </p>
        <div class="browser-actions" style="margin:0;">
          <button type="button" class="secondary-btn" id="cfg-reset-workspace">Restaurar memória de telas</button>
        </div>
      </div>
    `;

    modal.body.querySelector('#cfg-refresh-offline')?.addEventListener('click', () => {
      ensureOfflineStatusLoaded(true);
    });

    modal.body.querySelector('#cfg-clear-offline')?.addEventListener('click', async () => {
      if (clearingOffline) return;
      clearingOffline = true;
      renderDataTab();
      try {
        await clearAllOfflineGeoData();
        eventBus.emit(EVENTS.TOAST, 'Cache offline de mapas e fotos limpo.');
        await ensureOfflineStatusLoaded(true);
      } catch (err) {
        eventBus.emit(EVENTS.TOAST, (err && err.message) || 'Erro ao limpar cache offline.');
      } finally {
        clearingOffline = false;
        if (isModalOpen() && isTabActive('data')) renderDataTab();
      }
    });

    modal.body.querySelector('#cfg-clear-search-hist')?.addEventListener('click', () => {
      clearUnifiedHistory('bible');
      clearUnifiedHistory('commentary');
      clearUnifiedHistory('dictionary');
      eventBus.emit(EVENTS.TOAST, 'Históricos de pesquisa limpos.');
      renderDataTab();
    });

    modal.body.querySelector('#cfg-reset-workspace')?.addEventListener('click', () => {
      setActiveWorkspace('bible');
      setWorkspaceScroll('bible', 0);
      setWorkspaceScroll('commentary', 0);
      setWorkspaceScroll('dictionary', 0);
      patchWorkspaceState('maps', { lat: null, lng: null, zoom: null, placeName: '', pinScopeMode: 'verse', viewMode: 'geo', overlayCleared: false, overlayRowid: 0 });
      patchWorkspaceState('photos', { tab: 'local', query: '', plateId: '', entryRowid: 0 });
      patchWorkspaceState('timeline', { mode: 'timeline', eventId: 0, era: 'all', query: '', scrollTop: 0 });
      patchWorkspaceState('people', { mode: 'search', personId: 0, groupIndex: -1, groupCategory: 'all', groupQuery: '', searchQuery: '', selectedGroupIdx: -1, filterGender: '', filterProper: 'all', timelineEra: 'all', scrollTop: 0 });
      patchWorkspaceState('visual_studio', { tab: 'words', scrollTop: 0, sub: {} });
      patchWorkspaceState('gemini_ai', { view: 'chat', scrollTop: 0 });
      patchWorkspaceState('search', { query: '', refineQuery: '', selectedGroupVal: '', scrollTop: 0 });
      patchWorkspaceState('exegesis', { catalogTab: 'dictionaries' });
      flushWorkspaceState();
      eventBus.emit(EVENTS.TOAST, 'Memória de telas restaurada.');
    });
  }

  return {
    renderReadingTab,
    renderPrioritiesTab,
    renderDataTab
  };
}

// FIM settings-reading-prio-tabs.js
