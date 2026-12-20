/**
 * Auxiliar modular de Ações sobre Texto Selecionado e Vínculos Contextuais (v1.0).
 * Centraliza:
 * - Envio de trechos selecionados para Notas ou Estudos (reutilizável em Bíblia, Exegese e Popups).
 * - Resolução contextual de nomes de Pessoas e Locais ao tocar numa palavra.
 * - Geração de variantes de nomes bíblicos para consulta em dicionários.
 */

import { openModalShell, closeModal } from './nav-modal.js';
import { formatReference, getChapterMaxVerse } from '../core/canon.js';
import {
  ensureBiblePlacesLoaded,
  findPlaceByName
} from '../formats/map-gazetteer.js';
import { searchPeople } from '../formats/people-service.js';
import {
  getActiveOpenNote,
  appendVerseToExistingNote,
  createNoteWithVerse,
  listAllExegesisNotes,
  getOpenNoteId,
  listStudies,
  createStudy,
  addVerseToStudy
} from '../formats/verse-user-data.js';

const CONTEXT_STOPWORDS = new Set([
  'a', 'o', 'e', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas',
  'um', 'uma', 'uns', 'umas', 'os', 'as', 'ao', 'aos', 'por', 'para', 'com', 'sem',
  'que', 'se', 'ou', 'mas', 'nem', 'como', 'mais', 'muito', 'todo', 'toda', 'todos',
  'este', 'esta', 'esse', 'essa', 'aquele', 'aquela', 'seu', 'sua', 'seus', 'suas',
  'meu', 'minha', 'teu', 'tua', 'ele', 'ela', 'eles', 'elas', 'nos', 'vos',
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'unto', 'into', 'upon',
  'was', 'were', 'are', 'not', 'but', 'his', 'her', 'their', 'him', 'them', 'you',
  'el', 'la', 'los', 'las', 'del', 'con', 'por', 'para', 'una', 'unos', 'unas', 'que',
  'deus', 'god', 'senhor', 'lord', 'espirito', 'spirit', 'santo', 'holy',
  'terra', 'earth', 'land', 'mar', 'sea', 'ceu', 'ceus', 'heaven', 'heavens',
  'luz', 'light', 'dia', 'day', 'noite', 'night', 'agua', 'aguas', 'water', 'waters',
  'homem', 'man', 'mulher', 'woman', 'filho', 'son', 'filha', 'daughter', 'pai', 'mae',
  'casa', 'house', 'cidade', 'city', 'povo', 'people', 'rei', 'king', 'reino', 'kingdom',
  'monte', 'mount', 'vale', 'rio', 'river', 'caminho', 'way', 'porta', 'templo', 'altar',
  'inicio', 'principio', 'beginning', 'criou', 'created', 'disse', 'said', 'era', 'havia'
]);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function stripDiacriticsPreserveCase(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildPersonDictionaryCandidates(term, fallbackTerms = [], originalName = '') {
  const candidates = [];
  const seen = new Set();

  const pushUnique = (val) => {
    const clean = String(val || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(clean);
  };

  const pushWithRomanVariants = (val) => {
    const clean = String(val || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    pushUnique(clean);

    const romanNoDot = /^(.+?)\s+(I|II|III|IV)$/i.exec(clean);
    if (romanNoDot) {
      pushUnique(`${romanNoDot[1]} ${romanNoDot[2].toUpperCase()}.`);
      pushUnique(romanNoDot[1]);
      return;
    }

    const romanWithDot = /^(.+?)\s+(I|II|III|IV)\.$/i.exec(clean);
    if (romanWithDot) {
      pushUnique(`${romanWithDot[1]} ${romanWithDot[2].toUpperCase()}`);
      pushUnique(romanWithDot[1]);
    }
  };

  pushWithRomanVariants(term);
  if (Array.isArray(fallbackTerms)) {
    for (const ft of fallbackTerms) {
      pushWithRomanVariants(ft);
    }
  }

  const asciiPrimary = stripDiacriticsPreserveCase(term);
  if (asciiPrimary && asciiPrimary.toLowerCase() !== String(term || '').trim().toLowerCase()) {
    pushUnique(asciiPrimary);
  }

  pushWithRomanVariants(originalName);
  return candidates.slice(0, 10);
}

export async function resolveWordContextLinks(wordInfo) {
  if (!wordInfo || !wordInfo.word || wordInfo.isRtl) return null;

  const raw = String(wordInfo.cleanWord || wordInfo.word || '').trim();
  if (raw.length < 2 || !/[A-Za-zÀ-ÿ]/.test(raw)) return null;

  const norm = normalizeAscii(raw);
  if (!norm || norm.length < 2 || CONTEXT_STOPWORDS.has(norm)) return null;

  const result = { person: null, place: null };

  const [peopleHits] = await Promise.all([
    searchPeople(raw, 15).catch(() => []),
    ensureBiblePlacesLoaded().catch(() => false)
  ]);

  if (Array.isArray(peopleHits) && peopleHits.length) {
    const exactPerson = peopleHits.find((p) => {
      if (!p || !p.id) return false;
      const origNorm = normalizeAscii(p.originalName);
      if (origNorm === 'god' || origNorm === 'holy spirit') return false;
      if (normalizeAscii(p.name) === norm || origNorm === norm) return true;
      if (Array.isArray(p.alsoCalled)) {
        return p.alsoCalled.some(
          (al) => normalizeAscii(al.name) === norm || normalizeAscii(al.originalName) === norm
        );
      }
      return false;
    });
    if (exactPerson) {
      result.person = exactPerson;
    }
  }

  try {
    const candidatePlace = findPlaceByName(raw);
    if (candidatePlace && candidatePlace.name) {
      const pNameNorm = normalizeAscii(candidatePlace.name);
      const pOrigNorm = normalizeAscii(candidatePlace.originalName || candidatePlace.nameEn || candidatePlace.enName || '');
      const aliasExact = Array.isArray(candidatePlace.aliases) && candidatePlace.aliases.some(
        (al) => normalizeAscii(al) === norm
      );
      if (pNameNorm === norm || pOrigNorm === norm || aliasExact) {
        result.place = candidatePlace;
      }
    }
  } catch (err) {
    // Ignora falha na busca de localidade
  }

  return (result.person || result.place) ? result : null;
}

export async function sendSelectedTextToNote(selectedText, {
  ctx = {},
  onNotesChanged = () => {},
  showToast = () => {}
} = {}) {
  const cleanText = String(selectedText || '').trim();
  if (!cleanText) return;

  const openNote = await getActiveOpenNote().catch(() => null);

  if (openNote) {
    await appendVerseToExistingNote(openNote.id, {
      book: ctx.book || 1,
      chapter: ctx.chapter || 1,
      verse: ctx.verse || 1,
      refLabel: ctx.refLabel || '',
      bibleLabel: ctx.sourceLabel || '',
      text: cleanText,
      keepOpen: true
    });
    onNotesChanged();
    showToast(`Adicionado à nota aberta: "${openNote.title}".`);
    return;
  }

  const allNotes = await listAllExegesisNotes().catch(() => []);
  const modal = openModalShell({ title: 'Enviar para Nota' });
  if (!modal || !modal.body) return;

  let showNew = !allNotes.length;
  let newTitle = `Nota — ${ctx.refLabel || 'Estudo'}`;
  let keepOpen = true;
  // Mesmos campos da criacao de nota do versiculo (20/12/2026):
  // De/Ate, Titulo, Data e Hora, sem etiquetas, no padrao do Go Bible.
  const ctxVerse = Math.max(1, Number(ctx.verse) || 1);
  const maxVerse = Math.max(ctxVerse, getChapterMaxVerse(ctx.book || 1, ctx.chapter || 1) || ctxVerse);
  let newFromVerse = ctxVerse;
  let newToVerse = ctxVerse;
  const nowLocal = new Date();
  const pad2 = (n) => String(n).padStart(2, '0');
  let newDate = `${nowLocal.getFullYear()}-${pad2(nowLocal.getMonth() + 1)}-${pad2(nowLocal.getDate())}`;
  let newTime = `${pad2(nowLocal.getHours())}:${pad2(nowLocal.getMinutes())}`;

  function render() {
    const curOpenId = getOpenNoteId();
    modal.body.innerHTML = `
      <div class="vam-form-stack">
        <div class="vam-preview-box" style="max-height:110px;">
          <strong>${escapeHtml(ctx.refLabel || '')}${ctx.sourceLabel ? ` (${escapeHtml(ctx.sourceLabel)})` : ''}</strong>\n${escapeHtml(cleanText)}
        </div>

        <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:500;cursor:pointer;">
          <input type="checkbox" id="sab-note-open" ${keepOpen ? 'checked' : ''} />
          Manter nota aberta para receber os próximos trechos
        </label>

        <div class="vam-row-inline" style="justify-content:space-between;">
          <strong style="font-size:13.5px;">Suas notas (${allNotes.length})</strong>
          <button type="button" class="vam-mini-btn" id="sab-note-toggle">
            ${showNew ? 'Ver notas existentes' : '+ Criar nova nota'}
          </button>
        </div>

        ${showNew ? `
          <div class="vam-card">
            <div class="vam-row-inline">
              <label style="flex:1 1 110px;font-size:12.5px;font-weight:600;">De
                <input type="number" id="sab-note-from" class="vam-input" style="margin-top:4px;" min="1" max="${maxVerse}" value="${newFromVerse}" aria-label="Versículo inicial" />
              </label>
              <label style="flex:1 1 110px;font-size:12.5px;font-weight:600;">Até
                <input type="number" id="sab-note-to" class="vam-input" style="margin-top:4px;" min="1" max="${maxVerse}" value="${newToVerse}" aria-label="Versículo final" />
              </label>
            </div>
            <label style="font-size:12.5px;font-weight:600;">Título
              <input type="text" id="sab-note-title" class="vam-input" style="margin-top:4px;" value="${escapeHtml(newTitle)}" placeholder="Título da nota" />
            </label>
            <div class="vam-row-inline">
              <label style="flex:1 1 150px;font-size:12.5px;font-weight:600;">Data
                <input type="date" id="sab-note-date" class="vam-input" style="margin-top:4px;" value="${newDate}" />
              </label>
              <label style="flex:1 1 110px;font-size:12.5px;font-weight:600;">Hora
                <input type="time" id="sab-note-time" class="vam-input" style="margin-top:4px;" value="${newTime}" />
              </label>
            </div>
            <div class="vam-row-inline" style="justify-content:flex-end;">
              <button type="button" class="secondary-btn" id="sab-note-cancel">Cancelar</button>
              <button type="button" class="primary-btn" id="sab-note-create">Salvar</button>
            </div>
          </div>
        ` : `
          <div class="vam-form-stack" style="max-height:260px;overflow-y:auto;">
            ${allNotes.map((n) => `
              <button type="button" class="cmp-modal-item" data-sab-note-id="${escapeHtml(n.id)}">
                <span class="cmp-modal-item-text">
                  <span>${escapeHtml(n.title || 'Nota')}${n.id === curOpenId ? ' (Aberta)' : ''}</span>
                  ${n.body ? `<span class="cmp-modal-item-sub">${escapeHtml(n.body.slice(0, 95))}</span>` : ''}
                </span>
                <span class="cmp-modal-arrow">&rsaquo;</span>
              </button>
            `).join('')}
          </div>
        `}
      </div>
    `;

    modal.body.querySelector('#sab-note-open')?.addEventListener('change', (ev) => {
      keepOpen = Boolean(ev.target.checked);
    });
    modal.body.querySelector('#sab-note-toggle')?.addEventListener('click', () => {
      showNew = !showNew;
      render();
    });
    modal.body.querySelector('#sab-note-title')?.addEventListener('input', (ev) => {
      newTitle = ev.target.value || '';
    });
    const clampVerse = (v) => Math.min(maxVerse, Math.max(1, Math.trunc(Number(v) || ctxVerse)));
    modal.body.querySelector('#sab-note-from')?.addEventListener('input', (ev) => {
      newFromVerse = clampVerse(ev.target.value);
    });
    modal.body.querySelector('#sab-note-to')?.addEventListener('input', (ev) => {
      newToVerse = clampVerse(ev.target.value);
    });
    modal.body.querySelector('#sab-note-date')?.addEventListener('input', (ev) => {
      newDate = ev.target.value || newDate;
    });
    modal.body.querySelector('#sab-note-time')?.addEventListener('input', (ev) => {
      newTime = ev.target.value || newTime;
    });
    modal.body.querySelector('#sab-note-cancel')?.addEventListener('click', closeModal);
    modal.body.querySelector('#sab-note-create')?.addEventListener('click', async () => {
      const fromVerse = Math.min(newFromVerse, newToVerse);
      const toVerse = Math.max(newFromVerse, newToVerse);
      const when = new Date(`${newDate}T${newTime || '00:00'}`);
      const saved = await createNoteWithVerse({
        title: newTitle,
        book: ctx.book || 1,
        chapter: ctx.chapter || 1,
        verse: fromVerse,
        verseEnd: toVerse,
        refLabel: formatReference(ctx.book || 1, ctx.chapter || 1, fromVerse),
        bibleLabel: ctx.sourceLabel || '',
        text: cleanText,
        createdAt: Number.isNaN(when.getTime()) ? 0 : when.getTime(),
        keepOpen
      });
      closeModal();
      onNotesChanged();
      showToast(`Adicionado à nota "${saved.title}".`);
    });
    modal.body.querySelectorAll('[data-sab-note-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nid = btn.getAttribute('data-sab-note-id') || '';
        if (!nid) return;
        const saved = await appendVerseToExistingNote(nid, {
          book: ctx.book || 1,
          chapter: ctx.chapter || 1,
          verse: ctx.verse || 1,
          refLabel: ctx.refLabel || '',
          bibleLabel: ctx.sourceLabel || '',
          text: cleanText,
          keepOpen
        });
        closeModal();
        onNotesChanged();
        showToast(`Adicionado à nota "${saved.title}".`);
      });
    });
  }

  render();
}

export function sendSelectedTextToStudy(selectedText, {
  ctx = {},
  showToast = () => {}
} = {}) {
  const cleanText = String(selectedText || '').trim();
  if (!cleanText) return;

  const modal = openModalShell({ title: 'Enviar para Estudo' });
  if (!modal || !modal.body) return;

  let studies = listStudies();
  let selectedStudyId = studies[0] ? studies[0].id : '';
  let selectedSectionId = (studies[0] && studies[0].sections && studies[0].sections[0])
    ? studies[0].sections[0].id
    : '';
  let creatingNew = !studies.length;

  function render() {
    studies = listStudies();
    const activeStudy = studies.find((s) => s.id === selectedStudyId) || studies[0] || null;
    if (activeStudy) selectedStudyId = activeStudy.id;
    const sections = activeStudy && Array.isArray(activeStudy.sections) ? activeStudy.sections : [];
    if (sections.length && !sections.some((sc) => sc.id === selectedSectionId)) {
      selectedSectionId = sections[0].id;
    }

    modal.body.innerHTML = `
      <div class="vam-form-stack">
        <div class="vam-preview-box" style="max-height:110px;">
          <strong>${escapeHtml(ctx.refLabel || '')}${ctx.sourceLabel ? ` (${escapeHtml(ctx.sourceLabel)})` : ''}</strong>\n${escapeHtml(cleanText)}
        </div>

        <div class="vam-row-inline" style="justify-content:space-between;">
          <strong style="font-size:13.5px;">Estudos escritos (${studies.length})</strong>
          <button type="button" class="vam-mini-btn" id="sab-std-toggle">
            ${creatingNew ? 'Escolher estudo existente' : '+ Novo estudo'}
          </button>
        </div>

        ${creatingNew ? `
          <div class="vam-card">
            <input type="text" id="sab-std-title" class="vam-input" placeholder="Título do estudo" />
            <div class="vam-row-inline" style="justify-content:flex-end;">
              <button type="button" class="primary-btn" id="sab-std-create">Criar estudo</button>
            </div>
          </div>
        ` : (studies.length ? `
          <div class="vam-form-stack">
            <select class="vam-select" id="sab-std-select">
              ${studies.map((s) => `<option value="${escapeHtml(s.id)}" ${s.id === selectedStudyId ? 'selected' : ''}>${escapeHtml(s.title)}</option>`).join('')}
            </select>
            <select class="vam-select" id="sab-sec-select">
              ${sections.map((sc) => `<option value="${escapeHtml(sc.id)}" ${sc.id === selectedSectionId ? 'selected' : ''}>${escapeHtml(sc.title)}</option>`).join('')}
            </select>
            <div class="vam-row-inline" style="justify-content:flex-end;">
              <button type="button" class="secondary-btn" id="sab-std-cancel">Cancelar</button>
              <button type="button" class="primary-btn" id="sab-std-save">Enviar ao estudo</button>
            </div>
          </div>
        ` : '')}
      </div>
    `;

    modal.body.querySelector('#sab-std-toggle')?.addEventListener('click', () => {
      creatingNew = !creatingNew;
      render();
    });
    modal.body.querySelector('#sab-std-create')?.addEventListener('click', () => {
      const titleVal = modal.body.querySelector('#sab-std-title')?.value || '';
      const created = createStudy({ title: titleVal });
      selectedStudyId = created.id;
      selectedSectionId = created.sections[0] ? created.sections[0].id : '';
      creatingNew = false;
      render();
    });
    modal.body.querySelector('#sab-std-select')?.addEventListener('change', (ev) => {
      selectedStudyId = ev.target.value || '';
      selectedSectionId = '';
      render();
    });
    modal.body.querySelector('#sab-sec-select')?.addEventListener('change', (ev) => {
      selectedSectionId = ev.target.value || '';
    });
    modal.body.querySelector('#sab-std-cancel')?.addEventListener('click', closeModal);
    modal.body.querySelector('#sab-std-save')?.addEventListener('click', () => {
      if (!selectedStudyId) return;
      const res = addVerseToStudy({
        studyId: selectedStudyId,
        sectionId: selectedSectionId,
        book: ctx.book || 1,
        chapter: ctx.chapter || 1,
        verse: ctx.verse || 1,
        refLabel: ctx.refLabel || '',
        bibleLabel: ctx.sourceLabel || '',
        text: cleanText
      });
      closeModal();
      showToast(`Enviado para "${res.study.title}" → ${res.section.title}.`);
    });
  }

  render();
}

// FIM selection-notes-helper.js
