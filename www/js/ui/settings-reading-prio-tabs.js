/**
 * Abas "Leitura", "Prioridades" e "Dados & Offline" de Configurações.
 * Extraídas de sources-modal.js para manter módulos enxutos e seguros para manutenção.
 * Inclui o painel de Backup Incremental no Google Drive (Fase 5 — OAuth 2.0 drive.file).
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
  getGoogleDriveStatus,
  connectGoogleDrive,
  disconnectGoogleDrive,
  runGoogleDriveBackup,
  runGoogleDriveRestore,
  getAppFoldersBackupPreview
} from '../formats/google-drive-backup-service.js';
import { openLocalBackupDialog } from './library-dialogs.js';
import { createDataPackagesSection } from './settings-data-packages-section.js';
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

function formatDateBr(ts) {
  const n = Number(ts) || 0;
  if (!n) return '';
  try {
    return new Date(n).toLocaleString('pt-BR');
  } catch (err) {
    return '';
  }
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

  let driveStatus = null;
  let driveStatusLoaded = false;
  let driveBusy = false;
  let driveBusyLabel = '';
  let driveError = '';
  let showDriveCreds = false;
  let appFoldersPreview = null;
  let appFoldersPreviewLoaded = false;

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  async function ensureAppFoldersPreview(force = false) {
    if (appFoldersPreviewLoaded && !force) return appFoldersPreview;
    appFoldersPreviewLoaded = true;
    try {
      appFoldersPreview = await getAppFoldersBackupPreview();
    } catch (err) {
      appFoldersPreview = null;
    }
    if (isModalOpen() && isTabActive('data') && !driveBusy) renderDataTab();
    return appFoldersPreview;
  }

  function appFoldersPreviewText() {
    if (!appFoldersPreview) return 'Contando arquivos das pastas do aplicativo...';
    const roots = (appFoldersPreview.roots || [])
      .map((r) => `${r.id}: ${Number(r.fileCount || 0).toLocaleString('pt-BR')} arquivo(s), ${formatBytes(r.totalBytes)}`)
      .join(' · ');
    const excluded = Number(appFoldersPreview.excludedSecretCount || 0);
    const unreadable = Number(appFoldersPreview.unreadableCount || 0);
    return `${Number(appFoldersPreview.fileCount || 0).toLocaleString('pt-BR')} arquivo(s), ${formatBytes(appFoldersPreview.totalBytes)} (${roots}).`
      + (excluded ? ` ${excluded} arquivo(s) com nome de segredo/chave ficam fora.` : '')
      + (unreadable ? ` ${unreadable} item(ns) ilegível(is) não entram.` : '');
  }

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

  async function ensureDriveStatusLoaded(force = false) {
    if (driveStatusLoaded && !force) return;
    driveStatusLoaded = true;
    try {
      const res = await getGoogleDriveStatus();
      if (!isModalOpen()) return;
      driveStatus = res || null;
      if (isTabActive('data')) {
        renderDataTab();
      }
    } catch (err) {
      driveStatus = { supported: false, connected: false };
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
        <div class="row-title" style="margin-bottom:8px;">Tema de leitura</div>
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
          <span>Tamanho da fonte</span>
          <div class="cfg-font-stepper">
            <button type="button" class="secondary-btn" id="btn-font-dec" style="min-width:38px;">A-</button>
            <span class="cfg-font-val">${prefs.fontSize}px</span>
            <button type="button" class="secondary-btn" id="btn-font-inc" style="min-width:38px;">A+</button>
          </div>
        </div>
        <div class="setting-row">
          <span>Família da fonte</span>
          <div class="cfg-segmented">
            <button type="button" class="cfg-seg-btn${prefs.fontFamily === 'serif' ? ' is-active' : ''}" data-set-font="serif">Serifa</button>
            <button type="button" class="cfg-seg-btn${prefs.fontFamily === 'sans' ? ' is-active' : ''}" data-set-font="sans">Sem serifa</button>
          </div>
        </div>
        <div class="setting-row">
          <span>Espaçamento entre linhas</span>
          <div class="cfg-segmented">
            ${lineHeights.map((lh) => `
              <button type="button" class="cfg-seg-btn${isLhSelected(lh.val) ? ' is-active' : ''}" data-set-lh="${lh.val}">
                ${lh.label}
              </button>
            `).join('')}
          </div>
        </div>
        <div class="setting-row">
          <label for="chk-justify" style="cursor:pointer;">Texto justificado</label>
          <input type="checkbox" class="cfg-switch" id="chk-justify" ${prefs.justifyText ? 'checked' : ''} />
        </div>
      </div>

      <div class="settings-card">
        <div class="section-label" style="margin-bottom:8px;">Informações nas palavras (empilhadas abaixo)</div>
        <div class="cfg-grid-2">
          <div class="cfg-switch-row">
            <label for="chk-strongs">Códigos Strong</label>
            <input type="checkbox" class="cfg-switch" id="chk-strongs" ${prefs.showStrongs ? 'checked' : ''} />
          </div>
          <div class="cfg-switch-row">
            <label for="chk-morph">Morfologia</label>
            <input type="checkbox" class="cfg-switch" id="chk-morph" ${prefs.showMorph ? 'checked' : ''} />
          </div>
          <div class="cfg-switch-row">
            <label for="chk-lemma">Lema / Raiz</label>
            <input type="checkbox" class="cfg-switch" id="chk-lemma" ${showLemma ? 'checked' : ''} />
          </div>
          <div class="cfg-switch-row">
            <label for="chk-translit">Transliteração / Fonética</label>
            <input type="checkbox" class="cfg-switch" id="chk-translit" ${showTranslit ? 'checked' : ''} />
          </div>
          <div class="cfg-switch-row">
            <label for="chk-gloss">Tradução / Glosa</label>
            <input type="checkbox" class="cfg-switch" id="chk-gloss" ${showGloss ? 'checked' : ''} />
          </div>
          <div class="cfg-switch-row">
            <label for="chk-lex-codes">Códigos léxicos (LN, BDB, TWOT, GK)</label>
            <input type="checkbox" class="cfg-switch" id="chk-lex-codes" ${showLexCodes ? 'checked' : ''} />
          </div>
          <div class="cfg-switch-row">
            <label for="chk-footnotes">Notas de rodapé</label>
            <input type="checkbox" class="cfg-switch" id="chk-footnotes" ${showFootnotes ? 'checked' : ''} />
          </div>
        </div>
      </div>

      <div class="settings-card">
        <div class="section-label">Estudo e exibição do texto</div>
        <div class="setting-row">
          <span>Organizar módulos por</span>
          <div class="cfg-segmented">
            <button type="button" class="cfg-seg-btn${sortBy === 'abbr' ? ' is-active' : ''}" data-set-bible-sort="abbr">Abreviação</button>
            <button type="button" class="cfg-seg-btn${sortBy === 'title' ? ' is-active' : ''}" data-set-bible-sort="title">Descrição</button>
          </div>
        </div>
        <div class="setting-row">
          <label for="chk-book-intro" style="cursor:pointer;">Exibir Ficha Introdutória do Livro no cap. 1</label>
          <input type="checkbox" class="cfg-switch" id="chk-book-intro" ${showBookIntro ? 'checked' : ''} />
        </div>
        <div class="setting-row">
          <label for="chk-verse-badges" style="cursor:pointer;">Etiquetas no final do versículo (Referências, Locais, Personagens, Eventos)</label>
          <input type="checkbox" class="cfg-switch" id="chk-verse-badges" ${showVerseBadges ? 'checked' : ''} />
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
  // ABA 5: DADOS & OFFLINE (Google Drive, Cache Offline, Históricos, Memória)
  // ==========================================================================
  function renderGoogleDriveCardHtml() {
    if (!driveStatus) {
      return `
        <div class="settings-card">
          <div class="row-title">Backup na Nuvem (Google Drive)</div>
          <p class="row-sub" style="margin:6px 0 0;">Verificando status do Google Drive...</p>
        </div>
      `;
    }

    if (!driveStatus.supported) {
      return `
        <div class="settings-card">
          <div class="row-title">Backup na Nuvem (Google Drive)</div>
          <p class="row-sub" style="margin:6px 0 0;">
            Disponível apenas no aplicativo Android instalado.
          </p>
        </div>
      `;
    }

    const connected = Boolean(driveStatus.connected);
    const lastBkpStr = formatDateBr(driveStatus.lastBackupAt);
    const lastResStr = formatDateBr(driveStatus.lastRestoreAt);
    const needCredForm = !connected || showDriveCreds;

    return `
      <div class="settings-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <div class="row-title">Backup na Nuvem (Google Drive)</div>
          <span style="font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:6px;border:1px solid var(--border);background:${connected ? 'rgba(21,128,61,0.14)' : 'var(--bg-app)'};color:${connected ? '#15803d' : 'var(--text-muted)'};">
            ${connected ? 'Conectado' : 'Não conectado'}
          </span>
        </div>

        <p class="row-sub" style="margin:5px 0 8px;">
          Salva incrementalmente (envia só o que mudou) na pasta <strong>EstudoBiblicoDigital/</strong> usando escopo mínimo <code>drive.file</code>: Biblioteca v6 (.eblib), Cadernos, Traduções PT-BR, Preferências e <strong>todos os arquivos de EstudoBiblico/ e Documents/EstudoBiblico/</strong> (módulos, bancos, backups, PDFs gerados e dados salvos), com manifesto e conferência de cada arquivo. Ficam fora a biblioteca do cartão (ex.: gospel/), a pasta mysword/ e <strong>chaves de API, que nunca são enviadas</strong>.
        </p>
        <div class="browser-path" style="margin:0 0 9px;">
          <strong>Pastas do aplicativo:</strong> ${escapeHtml(appFoldersPreviewText())}
        </div>

        <div class="browser-actions" style="margin:0 0 9px;">
          <button type="button" class="secondary-btn" id="cfg-local-library-backup" ${driveBusy ? 'disabled' : ''}>
            Backup local da Biblioteca (.eblib)
          </button>
        </div>

        ${lastBkpStr || lastResStr ? `
          <div class="browser-path" style="margin:0 0 9px;">
            ${lastBkpStr ? `<div><strong>Último backup:</strong> ${escapeHtml(lastBkpStr)}${driveStatus.lastBackupSummary ? ` (${escapeHtml(driveStatus.lastBackupSummary)})` : ''}</div>` : ''}
            ${lastResStr ? `<div><strong>Última restauração:</strong> ${escapeHtml(lastResStr)}</div>` : ''}
          </div>
        ` : ''}

        ${driveBusy ? `
          <div class="browser-path" data-drive-busy-label style="margin:0 0 9px;color:var(--accent);font-weight:600;">
            ${escapeHtml(driveBusyLabel || 'Sincronizando com o Google Drive...')}
          </div>
        ` : ''}

        ${driveError ? `
          <div class="browser-path" style="margin:0 0 9px;border-color:#b91c1c;color:#b91c1c;font-weight:600;">
            ${escapeHtml(driveError)}
          </div>
        ` : ''}

        ${connected ? `
          <div class="browser-actions" style="margin:0 0 8px;flex-wrap:wrap;">
            <button type="button" class="primary-btn" id="cfg-gd-backup-inc" ${driveBusy ? 'disabled' : ''}>
              Fazer Backup Agora
            </button>
            <button type="button" class="secondary-btn" id="cfg-gd-backup-full" ${driveBusy ? 'disabled' : ''}>
              Forçar Completo
            </button>
            <button type="button" class="secondary-btn" id="cfg-gd-restore" ${driveBusy ? 'disabled' : ''}>
              Restaurar do Drive
            </button>
            <button type="button" class="secondary-btn" id="cfg-gd-toggle-creds" ${driveBusy ? 'disabled' : ''}>
              ${showDriveCreds ? 'Ocultar Client ID' : 'Trocar Client ID'}
            </button>
            <button type="button" class="danger-btn" id="cfg-gd-disconnect" ${driveBusy ? 'disabled' : ''}>
              Desconectar
            </button>
          </div>
        ` : ''}

        ${needCredForm ? `
          <form id="cfg-gd-login-form" style="display:flex;flex-direction:column;gap:8px;margin-top:6px;">
            <label style="display:flex;flex-direction:column;gap:4px;">
              <span class="section-label" style="margin:0;">
                Client ID OAuth 2.0 (App para computador)${driveStatus.clientIdSaved ? ` — salvo: ${escapeHtml(driveStatus.clientIdHint)}` : ''}
              </span>
              <input
                type="text"
                class="map-select"
                id="cfg-gd-client-id"
                placeholder="${driveStatus.clientIdSaved ? 'Deixe vazio para reutilizar o Client ID salvo' : 'xxxxxxxxxxxx.apps.googleusercontent.com'}"
                autocomplete="off"
              />
            </label>
            <label style="display:flex;flex-direction:column;gap:4px;">
              <span class="section-label" style="margin:0;">Client Secret (opcional se o Google exigir no seu projeto)</span>
              <input
                type="password"
                class="map-select"
                id="cfg-gd-client-secret"
                placeholder="GOCSPX-... (opcional)"
                autocomplete="off"
              />
            </label>
            <div class="browser-actions" style="margin:0;">
              <button type="submit" class="primary-btn" ${driveBusy ? 'disabled' : ''}>
                ${connected ? 'Reconectar Google Drive' : 'Conectar Google Drive'}
              </button>
            </div>
          </form>
        ` : ''}
      </div>
    `;
  }

  function renderDataTab() {
    ensureOfflineStatusLoaded(false);
    ensureDriveStatusLoaded(false);
    ensureAppFoldersPreview(false);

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
      ${renderGoogleDriveCardHtml()}

      <div class="settings-card">
        <div class="row-title">Armazenamento offline (Mapas e Fotos Aéreas)</div>
        <p class="row-sub" style="margin: 4px 0 6px;">
          Reúne pacotes geográficos baixados e pranchas das Fotos Aéreas de 1917–1925 salvas localmente.
        </p>
        ${offlineCardHtml}
      </div>

      <div data-data-packages-section></div>

      <div class="cfg-grid-2">
        <div class="settings-card" style="margin-bottom:0;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div class="row-title">Históricos da Pesquisa Unificada</div>
            <p class="row-sub" style="margin: 4px 0 10px;font-variant-numeric:tabular-nums;">
              Termos recentes salvos para sugestão rápida: <strong>${histBible.toLocaleString('pt-BR')}</strong> em Bíblias • <strong>${histCmt.toLocaleString('pt-BR')}</strong> em Comentários • <strong>${histDict.toLocaleString('pt-BR')}</strong> em Dicionários.
            </p>
          </div>
          <div class="browser-actions" style="margin:0;">
            <button type="button" class="danger-btn" id="cfg-clear-search-hist" ${totalHist > 0 ? '' : 'disabled'}>
              Limpar históricos (${totalHist.toLocaleString('pt-BR')})
            </button>
          </div>
        </div>

        <div class="settings-card" style="margin-bottom:0;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div class="row-title">Memória de telas e rolagem</div>
            <p class="row-sub" style="margin: 4px 0 10px;">
              Restaura a memória das telas abertas (Exegese, Mapas, Fotos, Linha do Tempo, Personagens, Estúdio Visual, Pesquisa e IA) sem apagar fontes, favoritos nem chaves.
            </p>
          </div>
          <div class="browser-actions" style="margin:0;">
            <button type="button" class="secondary-btn" id="cfg-reset-workspace">Restaurar memória</button>
          </div>
        </div>
      </div>
    `;

    const dataPackagesHost = modal.body.querySelector('[data-data-packages-section]');
    if (dataPackagesHost) {
      createDataPackagesSection({
        onToast: (msg) => eventBus.emit(EVENTS.TOAST, msg)
      }).mount(dataPackagesHost);
    }

    // --- Eventos Google Drive ---
    modal.body.querySelector('#cfg-gd-toggle-creds')?.addEventListener('click', () => {
      showDriveCreds = !showDriveCreds;
      renderDataTab();
    });

    modal.body.querySelector('#cfg-gd-login-form')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (driveBusy) return;
      const clientId = (modal.body.querySelector('#cfg-gd-client-id')?.value || '').trim();
      const clientSecret = (modal.body.querySelector('#cfg-gd-client-secret')?.value || '').trim();
      driveBusy = true;
      driveError = '';
      driveBusyLabel = 'Abrindo navegador para autorizar sua conta Google...';
      renderDataTab();
      try {
        await connectGoogleDrive({ clientId, clientSecret });
        showDriveCreds = false;
        eventBus.emit(EVENTS.TOAST, 'Google Drive conectado com sucesso!');
        await ensureDriveStatusLoaded(true);
      } catch (err) {
        driveError = (err && err.message) || 'Falha ao conectar com o Google Drive.';
      } finally {
        driveBusy = false;
        driveBusyLabel = '';
        if (isModalOpen() && isTabActive('data')) renderDataTab();
      }
    });

    const handleDriveBackup = async (forceFull) => {
      if (driveBusy) return;
      const preview = await ensureAppFoldersPreview(true);
      const previewLine = preview
        ? `${Number(preview.fileCount || 0).toLocaleString('pt-BR')} arquivo(s) das pastas do aplicativo, ${formatBytes(preview.totalBytes)}, além de Biblioteca, Cadernos, Traduções e Preferências.`
        : 'Não foi possível contar antes os arquivos das pastas do aplicativo.';
      if (!window.confirm(`Fazer backup no Google Drive?\n\n${previewLine}\n\nFicam fora a biblioteca do cartão (ex.: gospel/), a pasta mysword/ e chaves de API.`)) return;
      driveBusy = true;
      driveError = '';
      driveBusyLabel = forceFull
        ? 'Enviando backup completo para EstudoBiblicoDigital/...'
        : 'Verificando alterações (SHA-256) e enviando backup incremental...';
      renderDataTab();
      let lastPercent = -1;
      try {
        const res = await runGoogleDriveBackup({
          forceFull,
          onProgress: (ev) => {
            const percent = Number(ev && ev.percent) || 0;
            if (percent === lastPercent) return;
            lastPercent = percent;
            driveBusyLabel = `Pastas do aplicativo: ${percent}% — ${Number(ev.current || 0).toLocaleString('pt-BR')} de ${Number(ev.total || 0).toLocaleString('pt-BR')} arquivo(s) conferido(s).`;
            const labelEl = modal.body.querySelector('[data-drive-busy-label]');
            if (labelEl) labelEl.textContent = driveBusyLabel;
          }
        });
        eventBus.emit(EVENTS.TOAST, `Backup no Google Drive concluído: ${(res && res.summary) || 'OK'}.`);
        await ensureDriveStatusLoaded(true);
      } catch (err) {
        driveError = (err && err.message) || 'Erro ao enviar backup para o Google Drive.';
      } finally {
        driveBusy = false;
        driveBusyLabel = '';
        if (isModalOpen() && isTabActive('data')) renderDataTab();
      }
    };

    modal.body.querySelector('#cfg-gd-backup-inc')?.addEventListener('click', () => handleDriveBackup(false));
    modal.body.querySelector('#cfg-gd-backup-full')?.addEventListener('click', () => handleDriveBackup(true));

    modal.body.querySelector('#cfg-gd-restore')?.addEventListener('click', async () => {
      if (driveBusy) return;
      if (!window.confirm('Restaurar o backup salvo no Google Drive (Biblioteca, Cadernos, Traduções, Preferências e todos os arquivos das pastas do aplicativo, substituindo os de mesmo caminho)? Backup antigo, sem manifesto das pastas, restaura só os itens antigos.')) {
        return;
      }
      driveBusy = true;
      driveError = '';
      driveBusyLabel = 'Baixando e validando backup do Google Drive...';
      renderDataTab();
      try {
        let lastRestorePercent = -1;
        const res = await runGoogleDriveRestore({
          onProgress: (ev) => {
            const percent = Number(ev && ev.percent) || 0;
            if (percent === lastRestorePercent) return;
            lastRestorePercent = percent;
            driveBusyLabel = `Restaurando pastas do aplicativo: ${percent}% — ${Number(ev.current || 0).toLocaleString('pt-BR')} de ${Number(ev.total || 0).toLocaleString('pt-BR')} arquivo(s).`;
            const labelEl = modal.body.querySelector('[data-drive-busy-label]');
            if (labelEl) labelEl.textContent = driveBusyLabel;
          }
        });
        await ensureDriveStatusLoaded(true);
        const parts = [];
        if (res.libraryRestored) parts.push('Biblioteca');
        if (res.notebooksCount > 0) parts.push(`${res.notebooksCount} caderno(s)`);
        if (res.translationsCount > 0) parts.push(`${res.translationsCount} tradução(ões)`);
        if (res.prefsCount > 0) parts.push('Preferências');
        if (res.appFiles && res.appFiles.manifestFound) {
          parts.push(`${Number(res.appFiles.restoredCount || 0).toLocaleString('pt-BR')} arquivo(s) das pastas conferido(s) por SHA-256`);
        }
        const msg = parts.length
          ? `Restaurado do Google Drive: ${parts.join(', ')}.`
          : 'Backup restaurado do Google Drive.';
        eventBus.emit(EVENTS.TOAST, msg);
        if (res.prefsCount > 0 && window.confirm('Preferências e dados restaurados! Deseja recarregar o aplicativo agora para aplicar tudo?')) {
          window.location.reload();
        }
      } catch (err) {
        driveError = (err && err.message) || 'Erro ao restaurar backup do Google Drive.';
      } finally {
        driveBusy = false;
        driveBusyLabel = '';
        if (isModalOpen() && isTabActive('data')) renderDataTab();
      }
    });

    modal.body.querySelector('#cfg-gd-disconnect')?.addEventListener('click', async () => {
      if (driveBusy) return;
      if (!window.confirm('Desconectar a conta Google Drive deste aplicativo? Os arquivos já salvos na nuvem não serão apagados.')) {
        return;
      }
      try {
        await disconnectGoogleDrive();
        driveError = '';
        eventBus.emit(EVENTS.TOAST, 'Google Drive desconectado.');
        await ensureDriveStatusLoaded(true);
      } catch (err) {
        driveError = (err && err.message) || 'Erro ao desconectar.';
      }
      if (isModalOpen() && isTabActive('data')) renderDataTab();
    });

    modal.body.querySelector('#cfg-local-library-backup')?.addEventListener('click', () => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      openLocalBackupDialog({
        dialogHostEl: host,
        onClose: () => host.remove(),
        onToast: (msg) => eventBus.emit(EVENTS.TOAST, msg),
        onRestored: async () => { host.remove(); }
      });
    });

    // --- Eventos Offline / Históricos / Memória ---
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
