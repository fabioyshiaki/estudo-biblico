import { openModalShell, closeModal } from './nav-modal.js';

const CATEGORY_LABELS = {
  chapter: 'Recurso do Capítulo',
  commentary: 'Comentário',
  reference: 'Referências',
  sermon: 'Sermão',
  note: 'Nota'
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function openStudyNotesModal({
  title = 'Recursos de Estudo',
  notes = [],
  initialNoteIdx = -1,
  onNavigateRef = null,
  onLookupDictionary = null
} = {}) {
  const list = Array.isArray(notes) ? notes.filter(Boolean) : [];
  if (!list.length) return;

  let activePos = list.findIndex((n) => Number(n.idx) === Number(initialNoteIdx));
  if (activePos < 0) activePos = 0;

  const modal = openModalShell({ title });
  if (!modal || !modal.body) return;

  const showTabs = list.length > 1;
  const tabsHtml = showTabs
    ? (
      '<div class="sn-tabs-bar" role="tablist" aria-label="Recursos disponíveis">' +
        list.map((note, pos) => (
          `<button type="button" role="tab" class="sn-tab-btn${pos === activePos ? ' is-active' : ''}" ` +
          `data-sn-tab-pos="${pos}" data-sn-cat="${escapeHtml(note.category || 'note')}" ` +
          `aria-selected="${pos === activePos ? 'true' : 'false'}">` +
            `${escapeHtml(note.label || 'Nota')}` +
          '</button>'
        )).join('') +
      '</div>'
    )
    : '';

  modal.body.innerHTML = `
    <div class="sn-modal-wrap">
      ${tabsHtml}
      <div class="sn-pane" id="sn-active-pane"></div>
    </div>
  `;

  const tabsBar = modal.body.querySelector('.sn-tabs-bar');
  const paneEl = modal.body.querySelector('#sn-active-pane');

  function renderActiveNote() {
    const note = list[activePos] || list[0];
    if (!note || !paneEl) return;

    const catKey = note.category || 'note';
    const catLabel = CATEGORY_LABELS[catKey] || 'Nota';
    const bodyHtml = note.html || `<p>${escapeHtml(note.text || '')}</p>`;

    paneEl.innerHTML = `
      <div class="sn-pane-meta">
        <span class="sn-cat-pill sn-cat-pill--${escapeHtml(catKey)}">${escapeHtml(catLabel)}</span>
        <span class="sn-pane-title">${escapeHtml(note.label || '')}</span>
      </div>
      <div class="sn-content">${bodyHtml}</div>
    `;

    if (tabsBar) {
      tabsBar.querySelectorAll('[data-sn-tab-pos]').forEach((btn) => {
        const isCurrent = Number(btn.dataset.snTabPos) === activePos;
        btn.classList.toggle('is-active', isCurrent);
        btn.setAttribute('aria-selected', isCurrent ? 'true' : 'false');
        if (isCurrent && typeof btn.scrollIntoView === 'function') {
          btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }
      });
    }

    modal.body.scrollTop = 0;
  }

  modal.body.addEventListener('click', (ev) => {
    const tabBtn = ev.target.closest('[data-sn-tab-pos]');
    if (tabBtn) {
      const nextPos = Number(tabBtn.dataset.snTabPos);
      if (Number.isFinite(nextPos) && nextPos >= 0 && nextPos < list.length && nextPos !== activePos) {
        activePos = nextPos;
        renderActiveNote();
      }
      return;
    }

    const refBtn = ev.target.closest('.sn-link--ref');
    if (refBtn) {
      ev.stopPropagation();
      const book = Number(refBtn.dataset.snBook);
      const chapter = Number(refBtn.dataset.snChapter);
      const verse = Number(refBtn.dataset.snVerse) || 1;
      if (book >= 1 && book <= 66 && chapter >= 1) {
        closeModal();
        if (typeof onNavigateRef === 'function') {
          onNavigateRef({ book, chapter, verse });
        }
      }
      return;
    }

    const strongBtn = ev.target.closest('.sn-link--strong');
    if (strongBtn) {
      ev.stopPropagation();
      const code = String(strongBtn.dataset.snStrong || '').trim();
      if (code) {
        closeModal();
        if (typeof onLookupDictionary === 'function') {
          onLookupDictionary(code, { moduleHint: 'strong' });
        }
      }
      return;
    }

    const dictBtn = ev.target.closest('.sn-link--dict');
    if (dictBtn) {
      ev.stopPropagation();
      const term = String(dictBtn.dataset.snDictTerm || '').trim();
      const hint = String(dictBtn.dataset.snDictHint || '').trim();
      if (term) {
        closeModal();
        if (typeof onLookupDictionary === 'function') {
          onLookupDictionary(term, { moduleHint: hint });
        }
      }
    }
  });

  renderActiveNote();
}

// FIM study-notes-modal.js
