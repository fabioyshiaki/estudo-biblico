import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import { normalizeWordKey } from '../formats/analytics-service.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';

const MAX_SENTIMENT_CACHE = 12;
const sentimentCache = new Map();

const SENTIMENT_PRESETS = [
  { book: 19, label: 'Salmos' },
  { book: 18, label: 'Jó' },
  { book: 23, label: 'Isaías' },
  { book: 41, label: 'Marcos' },
  { book: 45, label: 'Romanos' },
  { book: 66, label: 'Apocalipse' }
];

const PRAISE_WORDS = new Set([
  'alegria', 'alegre', 'alegrai', 'alegrem', 'louvor', 'louvai', 'louvar', 'louvarei',
  'bendito', 'bendize', 'bendizei', 'gloria', 'glorioso', 'graca', 'gracioso', 'misericordia',
  'misericordioso', 'paz', 'salvacao', 'salvar', 'salvou', 'salvador', 'amor', 'amar', 'amado',
  'esperanca', 'feliz', 'bem-aventurado', 'bem-aventurados', 'gozo', 'jubilo', 'jubilai',
  'cantar', 'cantai', 'cantico', 'vitoria', 'vencer', 'vencedor', 'vida', 'luz', 'consolo',
  'consolar', 'consolacao', 'livrar', 'livrou', 'livramento', 'refugio', 'fortaleza', 'cura',
  'curar', 'curou', 'ressuscitou', 'ressurreicao', 'promessa', 'abencoar', 'bencao', 'exaltar',
  'adorar', 'fiel', 'fidelidade', 'bondade', 'bom', 'justica', 'retidao', 'redencao', 'redentor',
  'triunfo', 'coroa', 'reino', 'eterno', 'eterna', 'perdao', 'perdoar', 'perdoou', 'grato',
  'gratidao', 'joy', 'praise', 'blessed', 'glory', 'grace', 'mercy', 'peace', 'salvation', 'love', 'hope'
]);

const LAMENT_WORDS = new Set([
  'choro', 'chorar', 'chorou', 'choram', 'lagrima', 'lagrimas', 'dor', 'dores', 'tristeza',
  'triste', 'aflicao', 'aflito', 'aflitos', 'angustia', 'angustiado', 'geme', 'gemido', 'gemidos',
  'clama', 'clamar', 'clamei', 'clamor', 'socorro', 'socorrer', 'miseria', 'miseravel', 'pobre',
  'oprimido', 'oprimidos', 'quebrantado', 'desamparado', 'desamparaste', 'solidao', 'luto',
  'lamentar', 'lamento', 'pranto', 'cansado', 'fraco', 'fraqueza', 'doente', 'enfermo', 'enfermidade',
  'desespero', 'medo', 'temor', 'pavor', 'tremer', 'tremor', 'suplica', 'suplicar', 'humilhado',
  'vergonha', 'envergonhado', 'abatido', 'abatida', 'suspiro', 'amargura', 'amargo', 'fome', 'sede',
  'weep', 'tears', 'sorrow', 'affliction', 'distress', 'cry', 'grief', 'mourning', 'fear', 'weak'
]);

const CRISIS_WORDS = new Set([
  'ira', 'furor', 'indignacao', 'juizo', 'julgar', 'julgamento', 'condenacao', 'condenar',
  'pecado', 'pecados', 'pecador', 'pecadores', 'iniquidade', 'transgressao', 'morte', 'morrer',
  'morreu', 'matar', 'matou', 'espada', 'guerra', 'batalha', 'inimigo', 'inimigos', 'adversario',
  'mal', 'mau', 'maus', 'maligno', 'perverso', 'impio', 'impios', 'destruir', 'destruicao',
  'castigo', 'castigar', 'praga', 'pragas', 'fogo', 'trevas', 'escuridao', 'sangue', 'violencia',
  'opressao', 'cativeiro', 'exilio', 'maldicao', 'amaldicoado', 'traicao', 'trair', 'traiu',
  'crucificar', 'crucificado', 'cruz', 'perseguicao', 'perseguir', 'peste', 'ruina', 'queda',
  'culpa', 'culpado', 'vinganca', 'abominacao', 'idolatria', 'rebeldia', 'rebelde', 'prisao',
  'wrath', 'judgment', 'sin', 'death', 'sword', 'war', 'enemy', 'evil', 'wicked', 'destroy', 'blood'
]);

function ensureSentimentStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-sentiment-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-sentiment-styles';
  style.textContent = `
    .vs-sent-stage {
      width: 100%;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-app, #f7f5f0);
      padding: 10px 8px 6px;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }
    [data-theme="dark"] .vs-sent-stage {
      background: #11161d;
    }
    .vs-sent-svg {
      display: block;
      width: 100%;
      min-width: 560px;
      height: auto;
      user-select: none;
    }
    .vs-sent-dot {
      cursor: pointer;
      transition: r 0.12s ease;
    }
    .vs-sent-detail {
      border-radius: 14px;
      border: 1.5px solid var(--accent, #2561a0);
      background: var(--bg-surface, #ffffff);
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .vs-sent-bars {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .vs-sent-bar-row {
      display: grid;
      grid-template-columns: 135px 1fr 48px;
      align-items: center;
      gap: 8px;
      font-size: 12px;
    }
    .vs-sent-track {
      display: block;
      width: 100%;
      height: 11px;
      border-radius: 999px;
      background: rgba(128, 128, 128, 0.16);
      overflow: hidden;
    }
    .vs-sent-fill {
      display: block;
      height: 100%;
      border-radius: 999px;
      min-width: 4px;
    }
  `;
  document.head.appendChild(style);
}

function getPreferredBibleLabel(bible) {
  if (!bible) return 'Bíblia';
  const sortBy = store.getPrefs().bibleSortBy === 'title' ? 'title' : 'abbr';
  return sortBy === 'title'
    ? (bible.title || bible.abbr || bible.fileName || 'Bíblia')
    : (bible.abbr || bible.title || bible.fileName || 'Bíblia');
}

function extractPlainVerse(verseObj) {
  if (!verseObj) return '';
  const rawHtml = String(verseObj.html || verseObj.text || '').trim();
  if (!rawHtml) return '';
  const withoutLex = rawHtml.replace(
    /<(?:span|a|button)\b[^>]*\bdata-(?:strong|morph|ln|bdb|twot|gk|hgk)\b[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi,
    ' '
  );
  return withoutLex
    .replace(/<button\b[^>]*class="[^"]*v-fn-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, ' ')
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(?:p|div|li|span)>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

async function analyzeBookSentiment({ bible, book, onProgress = null, signal = null }) {
  const cacheKey = `${bible.path}|${book}`;
  if (sentimentCache.has(cacheKey)) {
    const hit = sentimentCache.get(cacheKey);
    sentimentCache.delete(cacheKey);
    sentimentCache.set(cacheKey, hit);
    return hit;
  }

  const adapter = getAdapterForModule(bible);
  if (!adapter) throw new Error('Adaptador da Bíblia indisponível.');

  let chapters = store.getCachedChapters(bible.path, book);
  if (!Array.isArray(chapters) || !chapters.length) {
    chapters = await adapter.getChaptersForBook(bible.path, book);
    if (Array.isArray(chapters) && chapters.length) {
      store.setCachedChapters(bible.path, book, chapters);
    }
  }
  if (!Array.isArray(chapters) || !chapters.length) {
    throw new Error(`O livro ${getBookName(book)} não está disponível nesta tradução.`);
  }

  const totalChapters = chapters.length;
  const chapterRows = [];
  const BATCH = 6;

  for (let i = 0; i < totalChapters; i += BATCH) {
    if (signal && signal.aborted) throw new Error('Análise cancelada.');

    const batch = chapters.slice(i, i + BATCH);
    const batchData = await Promise.all(
      batch.map((ch) =>
        adapter
          .getChapterVerses(bible.path, book, Number(ch), { showStrongs: false, showMorph: false })
          .then((verses) => ({ chapter: Number(ch), verses: Array.isArray(verses) ? verses : [] }))
          .catch(() => ({ chapter: Number(ch), verses: [] }))
      )
    );

    if (signal && signal.aborted) throw new Error('Análise cancelada.');

    for (const item of batchData) {
      let praise = 0;
      let lament = 0;
      let crisis = 0;
      let words = 0;
      let bestVerse = null;
      let bestVerseHits = -1;

      for (const v of item.verses) {
        const plain = extractPlainVerse(v);
        if (!plain) continue;
        const tokens = plain.match(/[\p{L}]+(?:-[\p{L}]+)*/gu) || [];
        words += tokens.length;

        let vPraise = 0;
        let vLament = 0;
        let vCrisis = 0;

        for (const tok of tokens) {
          if (tok.length < 3) continue;
          const k = normalizeWordKey(tok);
          if (PRAISE_WORDS.has(k)) vPraise++;
          else if (LAMENT_WORDS.has(k)) vLament++;
          else if (CRISIS_WORDS.has(k)) vCrisis++;
        }

        praise += vPraise;
        lament += vLament;
        crisis += vCrisis;

        const vIntensity = vPraise + vLament + vCrisis;
        if (vIntensity > bestVerseHits) {
          bestVerseHits = vIntensity;
          bestVerse = {
            verse: Number(v.verse) || 1,
            snippet: plain.length > 165 ? `${plain.slice(0, 163).trim()}…` : plain
          };
        }
      }

      const denom = Math.max(20, words);
      const praiseRate = Number(((praise / denom) * 100).toFixed(2));
      const tensionRate = Number((((lament + crisis) / denom) * 100).toFixed(2));
      const netScore = Number((praiseRate - tensionRate).toFixed(2));

      let toneLabel = 'Narrativo / Equilibrado';
      let toneColor = '#64748b';
      if (praise > lament + crisis && praise >= 2) {
        toneLabel = 'Louvor & Esperança';
        toneColor = '#0d9488';
      } else if (lament >= crisis && lament >= 2) {
        toneLabel = 'Lamento & Súplica';
        toneColor = '#d97706';
      } else if (crisis > lament && crisis >= 2) {
        toneLabel = 'Crise & Juízo';
        toneColor = '#e11d48';
      }

      chapterRows.push({
        chapter: item.chapter,
        words,
        praise,
        lament,
        crisis,
        praiseRate,
        tensionRate,
        netScore,
        toneLabel,
        toneColor,
        sampleVerse: bestVerse || { verse: 1, snippet: '' }
      });
    }

    const done = Math.min(totalChapters, i + batch.length);
    if (typeof onProgress === 'function') {
      onProgress({ done, total: totalChapters, percent: Math.round((done / totalChapters) * 100) });
    }
  }

  let totPraise = 0;
  let totLament = 0;
  let totCrisis = 0;
  let peakPraise = chapterRows[0] || null;
  let peakTension = chapterRows[0] || null;
  let maxAbsNet = 1;
  let maxRate = 1;

  for (const r of chapterRows) {
    totPraise += r.praise;
    totLament += r.lament;
    totCrisis += r.crisis;
    if (!peakPraise || r.netScore > peakPraise.netScore) peakPraise = r;
    if (!peakTension || r.netScore < peakTension.netScore) peakTension = r;
    maxAbsNet = Math.max(maxAbsNet, Math.abs(r.netScore));
    maxRate = Math.max(maxRate, r.praiseRate, r.tensionRate);
  }

  let bookTone = 'Equilibrado';
  if (totPraise > totLament + totCrisis) bookTone = 'Louvor & Esperança';
  else if (totLament >= totCrisis && totLament > 0) bookTone = 'Lamento & Súplica';
  else if (totCrisis > 0) bookTone = 'Crise & Juízo';

  const result = {
    book,
    bookName: getBookName(book),
    bibleLabel: getPreferredBibleLabel(bible),
    totalChapters,
    totPraise,
    totLament,
    totCrisis,
    bookTone,
    peakPraise,
    peakTension,
    maxAbsNet,
    maxRate,
    chapters: chapterRows
  };

  sentimentCache.set(cacheKey, result);
  if (sentimentCache.size > MAX_SENTIMENT_CACHE) {
    const oldest = sentimentCache.keys().next().value;
    if (oldest !== undefined) sentimentCache.delete(oldest);
  }
  return result;
}

function buildWaveSvgHtml(data, { chartMode = 'net', selectedChapter = 0 } = {}) {
  const rows = data.chapters || [];
  if (!rows.length) return '';

  const W = Math.max(640, rows.length * 22);
  const H = 250;
  const PAD_L = 36;
  const PAD_R = 18;
  const PAD_T = 22;
  const PAD_B = 34;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const midY = PAD_T + plotH / 2;

  const xForIdx = (idx) => rows.length === 1
    ? PAD_L + plotW / 2
    : PAD_L + (idx / (rows.length - 1)) * plotW;

  let linesHtml = '';
  let dotsHtml = '';

  if (chartMode === 'dual') {
    const maxR = Math.max(1, data.maxRate || 1);
    const yForRate = (r) => PAD_T + plotH - (r / maxR) * plotH;

    const praisePts = rows.map((r, i) => `${xForIdx(i).toFixed(1)},${yForRate(r.praiseRate).toFixed(1)}`).join(' ');
    const tensPts = rows.map((r, i) => `${xForIdx(i).toFixed(1)},${yForRate(r.tensionRate).toFixed(1)}`).join(' ');

    linesHtml = `
      <line x1="${PAD_L}" y1="${PAD_T + plotH}" x2="${W - PAD_R}" y2="${PAD_T + plotH}" stroke="currentColor" stroke-opacity="0.22"></line>
      <polyline points="${praisePts}" fill="none" stroke="#0d9488" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"></polyline>
      <polyline points="${tensPts}" fill="none" stroke="#e11d48" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"></polyline>
    `;

    dotsHtml = rows.map((r, i) => {
      const x = xForIdx(i);
      const yP = yForRate(r.praiseRate);
      const yT = yForRate(r.tensionRate);
      const isSel = r.chapter === selectedChapter;
      return `
        <g data-sent-ch="${r.chapter}" class="vs-sent-dot">
          ${isSel ? `<line x1="${x.toFixed(1)}" y1="${PAD_T}" x2="${x.toFixed(1)}" y2="${PAD_T + plotH}" stroke="var(--accent,#2561a0)" stroke-dasharray="3 3" stroke-width="1.5"></line>` : ''}
          <circle cx="${x.toFixed(1)}" cy="${yP.toFixed(1)}" r="${isSel ? 5.5 : 3.2}" fill="#0d9488"><title>Cap. ${r.chapter} — Louvor: ${r.praise} | Tensão: ${r.lament + r.crisis}</title></circle>
          <circle cx="${x.toFixed(1)}" cy="${yT.toFixed(1)}" r="${isSel ? 5.5 : 3.2}" fill="#e11d48"><title>Cap. ${r.chapter} — Tensão: ${r.lament + r.crisis} | Louvor: ${r.praise}</title></circle>
        </g>
      `;
    }).join('');
  } else {
    const maxN = Math.max(1, data.maxAbsNet || 1);
    const yForNet = (val) => midY - (val / maxN) * (plotH * 0.45);
    const pts = rows.map((r, i) => `${xForIdx(i).toFixed(1)},${yForNet(r.netScore).toFixed(1)}`).join(' ');
    const areaD = `M ${xForIdx(0).toFixed(1)} ${midY.toFixed(1)} ` +
      rows.map((r, i) => `L ${xForIdx(i).toFixed(1)} ${yForNet(r.netScore).toFixed(1)}`).join(' ') +
      ` L ${xForIdx(rows.length - 1).toFixed(1)} ${midY.toFixed(1)} Z`;

    linesHtml = `
      <line x1="${PAD_L}" y1="${midY.toFixed(1)}" x2="${W - PAD_R}" y2="${midY.toFixed(1)}" stroke="currentColor" stroke-opacity="0.28" stroke-dasharray="4 4"></line>
      <text x="${PAD_L - 6}" y="${PAD_T + 8}" text-anchor="end" font-size="9.5" font-weight="700" fill="#0d9488">+</text>
      <text x="${PAD_L - 6}" y="${PAD_T + plotH}" text-anchor="end" font-size="10" font-weight="700" fill="#e11d48">−</text>
      <path d="${areaD}" fill="var(--accent, #2561a0)" fill-opacity="0.14"></path>
      <polyline points="${pts}" fill="none" stroke="var(--accent, #2561a0)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"></polyline>
    `;

    dotsHtml = rows.map((r, i) => {
      const x = xForIdx(i);
      const y = yForNet(r.netScore);
      const isSel = r.chapter === selectedChapter;
      const fill = r.netScore >= 0 ? '#0d9488' : '#e11d48';
      return `
        <g data-sent-ch="${r.chapter}" class="vs-sent-dot">
          ${isSel ? `<line x1="${x.toFixed(1)}" y1="${PAD_T}" x2="${x.toFixed(1)}" y2="${PAD_T + plotH}" stroke="${fill}" stroke-dasharray="3 3" stroke-width="1.5"></line>` : ''}
          <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${isSel ? 6 : 3.6}" fill="${fill}" stroke="var(--bg-surface,#fff)" stroke-width="${isSel ? 2 : 1}">
            <title>Cap. ${r.chapter} (${escapeHtml(r.toneLabel)}) • Louvor: ${r.praise} | Lamento: ${r.lament} | Crise: ${r.crisis}</title>
          </circle>
        </g>
      `;
    }).join('');
  }

  const step = rows.length > 40 ? 10 : (rows.length > 20 ? 5 : (rows.length > 10 ? 2 : 1));
  const xLabelsHtml = rows
    .filter((r, i) => i === 0 || i === rows.length - 1 || r.chapter % step === 0 || r.chapter === selectedChapter)
    .map((r) => {
      const i = rows.indexOf(r);
      const isSel = r.chapter === selectedChapter;
      return `<text x="${xForIdx(i).toFixed(1)}" y="${H - 10}" text-anchor="middle" font-size="10" font-weight="${isSel ? '800' : '600'}" fill="${isSel ? 'var(--accent,#2561a0)' : 'currentColor'}" opacity="${isSel ? '1' : '0.68'}">${r.chapter}</text>`;
    }).join('');

  return `
    <div class="vs-sent-stage">
      <svg class="vs-sent-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sismógrafo emocional de ${escapeHtml(data.bookName)}">
        ${linesHtml}
        ${dotsHtml}
        ${xLabelsHtml}
      </svg>
    </div>
    <div style="font-size:11.5px;color:var(--text-muted);display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
      <span><strong style="color:#0d9488;">●</strong> Louvor / Esperança &nbsp; <strong style="color:#e11d48;">●</strong> Tensão / Crise / Lamento</span>
      <span>Toque em qualquer ponto do capítulo para inspecionar</span>
    </div>
  `;
}

export function renderSentimentTab(containerEl, {
  selectedBiblePath = '',
  initialBook = 19,
  onBibleChange = null,
  onNavigateVerse = null
} = {}) {
  if (!containerEl) return () => {};
  ensureSentimentStyles();

  const bibles = store.getBibles();
  let biblePath = selectedBiblePath || (store.getActiveBible() && store.getActiveBible().path) || (bibles[0] && bibles[0].path) || '';
  let bookId = Number(initialBook) || 19;
  let availableBooks = [];
  let chartMode = 'net'; // 'net' | 'dual'
  let selectedChapter = 0;

  let running = false;
  let progress = { done: 0, total: 1, percent: 0 };
  let errorMsg = '';
  let data = null;
  let abortCtrl = null;
  let runSeq = 0;
  let destroyed = false;

  function getBible() {
    return bibles.find((b) => b.path === biblePath) || bibles[0] || null;
  }

  function cancelRun() {
    if (abortCtrl) {
      try { abortCtrl.abort(); } catch (err) { /* noop */ }
      abortCtrl = null;
    }
    running = false;
  }

  async function loadBooks() {
    const b = getBible();
    if (!b) return;
    let list = store.getCachedBooks(b.path);
    if (!Array.isArray(list) || !list.length) {
      const adapter = getAdapterForModule(b);
      if (adapter) {
        list = await adapter.getAvailableBooks(b.path).catch(() => []);
        if (Array.isArray(list) && list.length) store.setCachedBooks(b.path, list);
      }
    }
    availableBooks = Array.isArray(list) ? list : [];
    if (availableBooks.length && !availableBooks.includes(bookId)) {
      bookId = availableBooks[0];
    }
  }

  function render() {
    if (destroyed || !containerEl) return;
    const bible = getBible();
    if (!bible) {
      containerEl.innerHTML = '<div class="vs-card"><div class="vs-card-title">Nenhuma Bíblia disponível</div></div>';
      return;
    }

    const bibleSelHtml = bibles.length > 1
      ? `<select class="vs-select vs-select--compact" id="vs-sent-bible" style="max-width:210px;">${bibles.map((b) => `<option value="${escapeHtml(b.path)}" ${b.path === bible.path ? 'selected' : ''}>${escapeHtml(getPreferredBibleLabel(b))}</option>`).join('')}</select>`
      : '';

    let bodyHtml = '';
    if (running) {
      const pct = Math.max(2, Math.min(100, progress.percent || 0));
      bodyHtml = `
        <section class="vs-progress-box">
          <div style="font-size:14px;font-weight:700;">Mapeando arco dramático de ${escapeHtml(getBookName(bookId))}...</div>
          <div style="font-size:12px;color:var(--text-muted);">${progress.done} de ${progress.total} capítulo(s) (${pct}%)</div>
          <div class="vs-progress-track"><div class="vs-progress-fill" style="width:${pct}%;"></div></div>
          <button type="button" class="vs-chip-btn" id="vs-sent-cancel">Cancelar</button>
        </section>
      `;
    } else if (errorMsg) {
      bodyHtml = `<section class="vs-card"><div style="color:#c62828;font-weight:700;">${escapeHtml(errorMsg)}</div></section>`;
    } else if (data) {
      const selRow = data.chapters.find((r) => r.chapter === selectedChapter) || data.peakTension || data.chapters[0];
      const maxHit = selRow ? Math.max(1, selRow.praise, selRow.lament, selRow.crisis) : 1;

      bodyHtml = `
        <div class="vs-kpi-grid">
          <div class="vs-kpi-card">
            <span class="vs-kpi-label">Tom Dominante</span>
            <span class="vs-kpi-value" style="font-size:15px;">${escapeHtml(data.bookTone)}</span>
            <span class="vs-kpi-sub">${data.totalChapters} capítulo(s)</span>
          </div>
          <div class="vs-kpi-card">
            <span class="vs-kpi-label">Pico de Louvor (+)</span>
            <span class="vs-kpi-value" style="font-size:16px;color:#0d9488;">Cap. ${data.peakPraise ? data.peakPraise.chapter : '—'}</span>
            <span class="vs-kpi-sub">${data.peakPraise ? `${data.peakPraise.praise} termos positivos` : ''}</span>
          </div>
          <div class="vs-kpi-card">
            <span class="vs-kpi-label">Pico de Tensão (−)</span>
            <span class="vs-kpi-value" style="font-size:16px;color:#e11d48;">Cap. ${data.peakTension ? data.peakTension.chapter : '—'}</span>
            <span class="vs-kpi-sub">${data.peakTension ? `${data.peakTension.lament + data.peakTension.crisis} termos de crise/lamento` : ''}</span>
          </div>
          <div class="vs-kpi-card">
            <span class="vs-kpi-label">Balanço Total</span>
            <span class="vs-kpi-value" style="font-size:15px;">+${formatIntBr(data.totPraise)} / −${formatIntBr(data.totLament + data.totCrisis)}</span>
            <span class="vs-kpi-sub">Louvor vs. Crise/Lamento</span>
          </div>
        </div>

        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">Sismógrafo Narrativo — ${escapeHtml(data.bookName)}</span>
            <div class="vs-seg-row">
              <button type="button" class="vs-chip-btn${chartMode === 'net' ? ' is-active' : ''}" data-sent-mode="net" style="padding:4px 9px;font-size:11.5px;">Arco Líquido</button>
              <button type="button" class="vs-chip-btn${chartMode === 'dual' ? ' is-active' : ''}" data-sent-mode="dual" style="padding:4px 9px;font-size:11.5px;">Louvor × Tensão</button>
            </div>
          </div>
          ${buildWaveSvgHtml(data, { chartMode, selectedChapter: selRow ? selRow.chapter : 0 })}
        </section>

        ${selRow ? `
          <section class="vs-sent-detail">
            <div class="vs-card-head">
              <div>
                <div style="font-size:15.5px;font-weight:900;color:${escapeHtml(selRow.toneColor)};">
                  ${escapeHtml(formatReference(data.book, selRow.chapter))} — ${escapeHtml(selRow.toneLabel)}
                </div>
                <div style="font-size:11.8px;color:var(--text-muted);">${formatIntBr(selRow.words)} palavras analisadas neste capítulo</div>
              </div>
              <button type="button" class="vs-chip-btn is-active" data-sent-jump="${data.book}:${selRow.chapter}:${selRow.sampleVerse.verse}">
                &#128214; Abrir no Leitor
              </button>
            </div>
            <div class="vs-sent-bars">
              <div class="vs-sent-bar-row">
                <strong>Louvor / Esperança</strong>
                <span class="vs-sent-track"><span class="vs-sent-fill" style="width:${Math.round((selRow.praise / maxHit) * 100)}%;background:#0d9488;"></span></span>
                <span style="text-align:right;font-weight:800;">${selRow.praise}×</span>
              </div>
              <div class="vs-sent-bar-row">
                <strong>Lamento / Súplica</strong>
                <span class="vs-sent-track"><span class="vs-sent-fill" style="width:${Math.round((selRow.lament / maxHit) * 100)}%;background:#d97706;"></span></span>
                <span style="text-align:right;font-weight:800;">${selRow.lament}×</span>
              </div>
              <div class="vs-sent-bar-row">
                <strong>Crise / Juízo</strong>
                <span class="vs-sent-track"><span class="vs-sent-fill" style="width:${Math.round((selRow.crisis / maxHit) * 100)}%;background:#e11d48;"></span></span>
                <span style="text-align:right;font-weight:800;">${selRow.crisis}×</span>
              </div>
            </div>
            ${selRow.sampleVerse && selRow.sampleVerse.snippet ? `
              <div style="padding:8px 10px;border-radius:9px;background:var(--bg-app,#f7f5f0);font-size:12.5px;line-height:1.42;">
                <strong style="color:var(--accent);">${escapeHtml(formatReference(data.book, selRow.chapter, selRow.sampleVerse.verse))}:</strong>
                ${escapeHtml(selRow.sampleVerse.snippet)}
              </div>
            ` : ''}
          </section>
        ` : ''}
      `;
    }

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Sismógrafo Emocional e Tensão Narrativa</span>
          ${bibleSelHtml}
        </div>
        <div class="vs-seg-row">
          ${SENTIMENT_PRESETS.map((p) => `<button type="button" class="vs-chip-btn${bookId === p.book ? ' is-active' : ''}" data-sent-preset="${p.book}" style="padding:4px 9px;font-size:11.5px;">${escapeHtml(p.label)}</button>`).join('')}
        </div>
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-sent-book" aria-label="Escolher livro">
            ${availableBooks.map((b) => `<option value="${b}" ${b === bookId ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`).join('')}
          </select>
        </div>
      </section>
      ${bodyHtml}
    `;

    containerEl.querySelector('#vs-sent-bible')?.addEventListener('change', async (ev) => {
      biblePath = ev.target.value || '';
      if (typeof onBibleChange === 'function') onBibleChange(biblePath);
      await loadBooks();
      run();
    });

    containerEl.querySelectorAll('[data-sent-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        bookId = Number(btn.getAttribute('data-sent-preset')) || 19;
        selectedChapter = 0;
        run();
      });
    });

    containerEl.querySelector('#vs-sent-book')?.addEventListener('change', (ev) => {
      bookId = Number(ev.target.value) || 1;
      selectedChapter = 0;
      run();
    });

    containerEl.querySelector('#vs-sent-cancel')?.addEventListener('click', () => {
      cancelRun();
      errorMsg = 'Análise interrompida pelo usuário.';
      render();
    });

    containerEl.querySelectorAll('[data-sent-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chartMode = btn.getAttribute('data-sent-mode') || 'net';
        render();
      });
    });

    containerEl.querySelectorAll('[data-sent-ch]').forEach((el) => {
      el.addEventListener('click', () => {
        selectedChapter = Number(el.getAttribute('data-sent-ch')) || 1;
        render();
      });
    });

    containerEl.querySelectorAll('[data-sent-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [b, c, v] = (btn.getAttribute('data-sent-jump') || '').split(':').map(Number);
        if (b > 0 && c > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book: b, chapter: c, verse: v || 1 });
        }
      });
    });
  }

  async function run() {
    const bible = getBible();
    if (!bible || destroyed) return;
    cancelRun();
    const seq = ++runSeq;
    abortCtrl = new AbortController();
    running = true;
    errorMsg = '';
    progress = { done: 0, total: 1, percent: 0 };
    render();

    try {
      const res = await analyzeBookSentiment({
        bible,
        book: bookId,
        signal: abortCtrl.signal,
        onProgress: (p) => {
          if (destroyed || seq !== runSeq) return;
          progress = p;
          render();
        }
      });
      if (destroyed || seq !== runSeq) return;
      running = false;
      abortCtrl = null;
      data = res;
      if (!selectedChapter && res.peakTension) selectedChapter = res.peakTension.chapter;
      render();
    } catch (err) {
      if (destroyed || seq !== runSeq) return;
      running = false;
      abortCtrl = null;
      if (err && err.message === 'Análise cancelada.') return;
      errorMsg = err && err.message ? err.message : 'Erro ao analisar o livro.';
      render();
    }
  }

  loadBooks().then(() => {
    if (!destroyed) run();
  });

  return () => {
    destroyed = true;
    cancelRun();
  };
}
