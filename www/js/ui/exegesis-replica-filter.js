/**
 * Seletor de Módulos Filtrável por Etiquetas + Editor de Texto Isolado da Réplica (Exegese v3).
 * - Filtra Bíblias, Comentários e Dicionários pelas etiquetas já anotadas (Idioma, Perfil,
 *   Escopo, Idiomas Originais, Catalogação e Recursos Embutidos como Transliteração).
 * - Seleciona módulos e grava edições EXCLUSIVAMENTE para a réplica dentro da Exegese,
 *   nunca alterando o estado global (`store`) das telas padrão nem os arquivos originais.
 */

import { store } from '../core/store.js';
import {
  CONTENT_LANGUAGES,
  ORIGINAL_LANGUAGES,
  BIBLE_PROFILES,
  BIBLE_SCOPES,
  BIBLE_FEATURES,
  COMMENTARY_PROFILES,
  COMMENTARY_FEATURES,
  DICT_PROFILES,
  DICT_KEYS,
  getModuleProfile,
  buildOrderedModuleTagLabels
} from '../core/module-capabilities.js';
import {
  getReplicaTextEdit,
  saveReplicaTextEdit,
  deleteReplicaTextEdit
} from '../formats/exegesis-annotations-store.js';

const BIBLE_CODE_FEATS = BIBLE_FEATURES.filter((f) => f.group === 'code');
const BIBLE_EMBED_FEATS = BIBLE_FEATURES.filter((f) => f.group === 'embed');
const CMT_EMBED_FEATS = COMMENTARY_FEATURES.filter((f) => f.group === 'embed');
const DICT_CODE_KEYS = DICT_KEYS.filter((k) => k.group === 'code');
const DICT_EMBED_KEYS = DICT_KEYS.filter((k) => k.group === 'feat');

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normSearch(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function getReplicaModuleLabel(mod, fallback = 'Selecionar') {
  if (!mod) return fallback;
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  return sortBy === 'title'
    ? (mod.title || mod.abbr || mod.fileName || fallback)
    : (mod.abbr || mod.title || mod.fileName || fallback);
}

let activePickerClose = null;

/**
 * Abre o seletor modal de Bíblia, Comentário ou Dicionário exclusivo da Exegese,
 * com filtro em tempo real por busca e pelas etiquetas anotadas no Catálogo.
 */
export function openExegesisModulePicker({
  kind = 'bible',
  currentPath = '',
  onSelect = () => {},
  onOpenCatalog = null
} = {}) {
  if (typeof activePickerClose === 'function') {
    try { activePickerClose(); } catch (err) { /* noop */ }
    activePickerClose = null;
  }

  const safeKind = kind === 'commentary' || kind === 'dictionary' ? kind : 'bible';
  const rawList = safeKind === 'bible'
    ? store.getBibles()
    : (safeKind === 'commentary' ? store.getCommentaries() : store.getDictionaries());

  const titleMap = {
    bible: 'Escolher Bíblia (Réplica Exegese)',
    commentary: 'Escolher Comentário (Réplica Exegese)',
    dictionary: 'Escolher Dicionário (Réplica Exegese)'
  };

  let query = '';
  let showTagFilters = false;
  const selLangs = new Set();
  const selProfiles = new Set();
  const selScopes = new Set();
  const selOrigs = new Set();
  const selFeats = new Set();

  const backdrop = document.createElement('div');
  backdrop.className = 'exg-note-backdrop';
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', titleMap[safeKind]);
  document.body.appendChild(backdrop);

  function close() {
    window.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    if (activePickerClose === close) activePickerClose = null;
  }

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') close();
  };
  window.addEventListener('keydown', onKeyDown);
  activePickerClose = close;

  function activeFiltersCount() {
    return selLangs.size + selProfiles.size + selScopes.size + selOrigs.size + selFeats.size;
  }

  function getFiltered() {
    const q = normSearch(query);
    return rawList
      .map((mod) => ({ mod, prof: getModuleProfile(mod) }))
      .filter(({ mod, prof }) => {
        if (!prof) return false;
        if (selLangs.size > 0 && !selLangs.has(prof.language || '')) return false;
        if (selProfiles.size > 0 && !selProfiles.has(prof.profile || '')) return false;

        if (safeKind === 'dictionary') {
          const keys = Array.isArray(prof.keys) ? prof.keys : [];
          for (const o of selOrigs) if (!keys.includes(o)) return false;
          for (const f of selFeats) if (!keys.includes(f)) return false;
        } else {
          if (selScopes.size > 0 && !selScopes.has(prof.scope || '')) return false;
          const feats = Array.isArray(prof.features) ? prof.features : [];
          for (const o of selOrigs) if (!feats.includes(o)) return false;
          for (const f of selFeats) if (!feats.includes(f)) return false;
        }

        if (q) {
          const hay = normSearch(`${mod.abbr || ''} ${mod.title || ''} ${mod.fileName || ''}`);
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }

  function buildTagRow(label, groupKey, items, setObj) {
    return `
      <div class="exg-pk-grp">
        <div class="exg-editor-sec-lbl" style="margin-bottom:4px;">${escapeHtml(label)}</div>
        <div class="exg-chk-list">
          ${items.map((it) => {
            const on = setObj.has(it.id);
            return `
              <button type="button" class="vs-chip-btn${on ? ' is-active' : ''}" data-pk-grp="${groupKey}" data-pk-val="${escapeHtml(it.id)}">
                ${on ? '&#10003; ' : ''}${escapeHtml(it.label)}
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function buildFilterPanelHtml() {
    if (!showTagFilters) return '';
    if (safeKind === 'dictionary') {
      return `
        <div class="exg-pk-filters">
          ${buildTagRow('Idioma', 'lang', CONTENT_LANGUAGES, selLangs)}
          ${buildTagRow('Perfil', 'profile', DICT_PROFILES, selProfiles)}
          ${buildTagRow('Idioma do Lema', 'orig', ORIGINAL_LANGUAGES, selOrigs)}
          ${buildTagRow('Catalogação & Recursos', 'feat', [...DICT_CODE_KEYS, ...DICT_EMBED_KEYS], selFeats)}
        </div>
      `;
    }
    if (safeKind === 'commentary') {
      return `
        <div class="exg-pk-filters">
          ${buildTagRow('Idioma', 'lang', CONTENT_LANGUAGES, selLangs)}
          ${buildTagRow('Perfil', 'profile', COMMENTARY_PROFILES, selProfiles)}
          ${buildTagRow('Escopo', 'scope', BIBLE_SCOPES, selScopes)}
          ${buildTagRow('Idiomas Originais', 'orig', ORIGINAL_LANGUAGES, selOrigs)}
          ${buildTagRow('Recursos Embutidos', 'feat', CMT_EMBED_FEATS, selFeats)}
        </div>
      `;
    }
    return `
      <div class="exg-pk-filters">
        ${buildTagRow('Idioma', 'lang', CONTENT_LANGUAGES, selLangs)}
        ${buildTagRow('Perfil', 'profile', BIBLE_PROFILES, selProfiles)}
        ${buildTagRow('Escopo', 'scope', BIBLE_SCOPES, selScopes)}
        ${buildTagRow('Idioma Original', 'orig', ORIGINAL_LANGUAGES, selOrigs)}
        ${buildTagRow('Recursos & Catalogação (incl. Transliteração)', 'feat', [...BIBLE_CODE_FEATS, ...BIBLE_EMBED_FEATS], selFeats)}
      </div>
    `;
  }

  function buildListItemsHtml(filtered) {
    if (!filtered.length) {
      return '<div class="exg-empty-box">Nenhum módulo encontrado com esses filtros.</div>';
    }
    return filtered.slice(0, 120).map(({ mod, prof }) => {
      const isCur = currentPath && mod.path === currentPath;
      const tags = buildOrderedModuleTagLabels(prof).slice(0, 6);
      return `
        <button type="button" class="exg-pk-item${isCur ? ' is-active' : ''}" data-pk-choose="${escapeHtml(mod.path)}">
          <div class="exg-pk-item-head">
            <strong>${escapeHtml(getReplicaModuleLabel(mod))}</strong>
            ${isCur ? '<span class="exg-cap-tag">Em uso</span>' : ''}
          </div>
          ${mod.title && mod.abbr && mod.title !== mod.abbr ? `<div class="exg-mod-sub">${escapeHtml(mod.title)}</div>` : ''}
          <div class="exg-tags-wrap" style="margin-top:4px;">
            ${tags.map((t) => `<span class="exg-cap-tag">${escapeHtml(t)}</span>`).join('')}
          </div>
        </button>
      `;
    }).join('');
  }

  function updateListOnly() {
    const filtered = getFiltered();
    const listEl = backdrop.querySelector('#exg-pk-list');
    const countEl = backdrop.querySelector('#exg-pk-count');
    if (countEl) countEl.textContent = `${filtered.length} de ${rawList.length}`;
    if (listEl) listEl.innerHTML = buildListItemsHtml(filtered);
  }

  function render() {
    const filtered = getFiltered();
    const fCnt = activeFiltersCount();

    backdrop.innerHTML = `
      <div class="exg-note-sheet">
        <div class="exg-note-head">
          <div>
            <h3 class="exg-note-title">${escapeHtml(titleMap[safeKind])}</h3>
            <div class="exg-mod-sub">A escolha altera somente esta réplica da Exegese (<span id="exg-pk-count">${filtered.length} de ${rawList.length}</span>)</div>
          </div>
          <button type="button" class="vs-chip-btn" id="exg-pk-close">&times;</button>
        </div>

        <div class="exg-note-body" style="gap:10px;">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <input type="search" class="exg-inp" id="exg-pk-search" value="${escapeHtml(query)}" placeholder="Buscar por nome, sigla ou arquivo..." style="flex:1 1 180px;" autocomplete="off" />
            <button type="button" class="vs-chip-btn${showTagFilters || fCnt > 0 ? ' is-active' : ''}" id="exg-pk-flt-btn">
              Etiquetas${fCnt > 0 ? ` (${fCnt})` : ''}
            </button>
            ${fCnt > 0 ? '<button type="button" class="vs-chip-btn" id="exg-pk-flt-clear">Limpar</button>' : ''}
          </div>

          ${buildFilterPanelHtml()}

          <div class="exg-pk-list" id="exg-pk-list">
            ${buildListItemsHtml(filtered)}
          </div>
        </div>

        <div class="exg-note-foot">
          ${typeof onOpenCatalog === 'function'
            ? '<button type="button" class="vs-chip-btn" id="exg-pk-open-cat">Gerenciar etiquetas no Catálogo</button>'
            : '<span></span>'}
          <button type="button" class="vs-chip-btn" id="exg-pk-cancel">Fechar</button>
        </div>
      </div>
    `;

    backdrop.onclick = (ev) => {
      if (ev.target === backdrop) close();
    };
    backdrop.querySelector('#exg-pk-close')?.addEventListener('click', close);
    backdrop.querySelector('#exg-pk-cancel')?.addEventListener('click', close);
    backdrop.querySelector('#exg-pk-open-cat')?.addEventListener('click', () => {
      close();
      if (typeof onOpenCatalog === 'function') {
        const catTab = safeKind === 'bible' ? 'bibles' : (safeKind === 'commentary' ? 'commentaries' : 'dictionaries');
        onOpenCatalog(catTab);
      }
    });

    backdrop.querySelector('#exg-pk-flt-btn')?.addEventListener('click', () => {
      showTagFilters = !showTagFilters;
      render();
    });

    backdrop.querySelector('#exg-pk-flt-clear')?.addEventListener('click', () => {
      selLangs.clear();
      selProfiles.clear();
      selScopes.clear();
      selOrigs.clear();
      selFeats.clear();
      render();
    });

    backdrop.querySelector('#exg-pk-search')?.addEventListener('input', (ev) => {
      query = ev.target.value || '';
      updateListOnly();
    });

    backdrop.querySelectorAll('[data-pk-grp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const g = btn.getAttribute('data-pk-grp');
        const v = btn.getAttribute('data-pk-val') || '';
        const target = g === 'lang' ? selLangs
          : (g === 'profile' ? selProfiles
            : (g === 'scope' ? selScopes
              : (g === 'orig' ? selOrigs : selFeats)));
        if (target.has(v)) target.delete(v);
        else target.add(v);
        render();
      });
    });

    backdrop.querySelector('#exg-pk-list')?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-pk-choose]');
      if (!btn) return;
      const chosenPath = btn.getAttribute('data-pk-choose') || '';
      if (!chosenPath) return;
      close();
      onSelect(chosenPath);
    });
  }

  render();
}

// ============================================================================
// EDITOR DE TEXTO ISOLADO NA RÉPLICA DA EXEGESE (NUNCA ALTERA ORIGINAIS)
// ============================================================================

let activeTextEditClose = null;

export async function openExegesisReplicaTextEditor({
  targetKey = '',
  resourceKind = 'bible',
  modulePath = '',
  label = '',
  originalPlainText = '',
  onSaved = () => {},
  onToast = () => {}
} = {}) {
  if (!targetKey) return;
  if (typeof activeTextEditClose === 'function') {
    try { activeTextEditClose(); } catch (err) { /* noop */ }
    activeTextEditClose = null;
  }

  const existing = await getReplicaTextEdit(targetKey).catch(() => null);
  const initialValue = existing && existing.customText ? existing.customText : String(originalPlainText || '');

  const backdrop = document.createElement('div');
  backdrop.className = 'exg-note-backdrop';
  backdrop.setAttribute('data-bref-skip', '1');
  backdrop.setAttribute('data-ai-no-translate', '1');
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Editar texto na réplica da Exegese');

  backdrop.innerHTML = `
    <div class="exg-note-sheet">
      <div class="exg-note-head">
        <div>
          <h3 class="exg-note-title">Editar na Réplica — ${escapeHtml(label || 'Trecho')}</h3>
          <div class="exg-mod-sub">Alteração 100% isolada dentro da Exegese. O módulo original permanece intacto.</div>
        </div>
        <button type="button" class="vs-chip-btn" id="exg-te-close">&times;</button>
      </div>

      <div class="exg-note-body">
        <textarea class="exg-textarea" id="exg-te-area" rows="11" placeholder="Edite, traduza, glose ou reorganize este texto livremente dentro da Exegese...">${escapeHtml(initialValue)}</textarea>
      </div>

      <div class="exg-note-foot">
        ${existing
          ? '<button type="button" class="vs-chip-btn exg-btn-danger" id="exg-te-restore">Restaurar original</button>'
          : '<span></span>'}
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn" id="exg-te-cancel">Cancelar</button>
          <button type="button" class="vs-chip-btn is-active" id="exg-te-save">Salvar na Exegese</button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  function close() {
    window.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    if (activeTextEditClose === close) activeTextEditClose = null;
  }

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') close();
  };
  window.addEventListener('keydown', onKeyDown);
  activeTextEditClose = close;

  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) close();
  });
  backdrop.querySelector('#exg-te-close')?.addEventListener('click', close);
  backdrop.querySelector('#exg-te-cancel')?.addEventListener('click', close);

  backdrop.querySelector('#exg-te-restore')?.addEventListener('click', async () => {
    await deleteReplicaTextEdit(targetKey);
    close();
    onSaved(null);
    onToast('Texto original restaurado na réplica da Exegese.');
  });

  backdrop.querySelector('#exg-te-save')?.addEventListener('click', async () => {
    const val = String(backdrop.querySelector('#exg-te-area')?.value || '').trim();
    if (!val) {
      await deleteReplicaTextEdit(targetKey);
      close();
      onSaved(null);
      onToast('Texto original restaurado.');
      return;
    }
    const saved = await saveReplicaTextEdit({
      targetKey,
      resourceKind,
      modulePath,
      label,
      customText: val
    });
    close();
    onSaved(saved);
    onToast('Edição salva somente dentro da Exegese.');
  });
}

// FIM exegesis-replica-filter.js
