import { store } from '../core/store.js';
import { getBookName, formatReference } from '../core/canon.js';
import { getAdapterForModule } from '../formats/format-registry.js';
import {
  CANON_BOOK_GROUPS,
  getBookGroupById
} from '../formats/analytics-service.js';
import { escapeHtml, formatIntBr } from './visual-studio-renderers.js';
import {
  renderInlinePassageBox,
  parseInlinePassageRefs
} from './inline-passage-preview.js';

const JEWISH_MONTHS = [
  {
    num: 1, civilNum: 7, name: 'Nisã (Abibe)', modern: 'Mar–Abr', season: 'Primavera',
    climate: 'Fim das chuvas tardias; degelo do Hermom enche o Jordão',
    agri: 'Colheita da cevada e linho', color: '#059669',
    feasts: ['Páscoa (14)', 'Pães Asmos (15–21)', 'Primícias (16)'],
    ntFulfillment: 'Crucificação de Cristo (Cordeiro Pascal), sepultamento sem pecado e Ressurreição (Primícias — 1Co 15:20).',
    events: 'Êxodo do Egito (Êx 12); travessia do Jordão (Js 4:19); início da viagem de Esdras (Ed 7:9).',
    ref: { book: 3, ch: 23, v: 5, label: 'Lv 23:5–14' },
    searchRegex: /\b(?:nis[ãa]|abibe|primeiro\s+m[eê]s|m[eê]s\s+primeiro|p[áa]scoa|p[ãa]es\s+asmos|p[ãa]es\s+[áa]zimos)\b/i
  },
  {
    num: 2, civilNum: 8, name: 'Iar (Zive)', modern: 'Abr–Mai', season: 'Primavera',
    climate: 'Início da estação seca; tempo ameno',
    agri: 'Fim da colheita da cevada; início do trigo', color: '#10b981',
    feasts: ['Segunda Páscoa (14)'],
    ntFulfillment: 'Ascensão de Jesus (40 dias após a Páscoa — At 1:3–9).',
    events: 'Início do Dilúvio (Gn 7:11); início da construção do Templo por Salomão (1Rs 6:1) e por Zorobabel (Ed 3:8).',
    ref: { book: 4, ch: 9, v: 11, label: 'Nm 9:11' },
    searchRegex: /\b(?:iar|zive|segundo\s+m[eê]s|m[eê]s\s+segundo)\b/i
  },
  {
    num: 3, civilNum: 9, name: 'Sivã', modern: 'Mai–Jun', season: 'Verão (seco)',
    climate: 'Calor seco; ausência de chuvas',
    agri: 'Colheita do trigo e primeiros figos', color: '#0d9488',
    feasts: ['Pentecostes / Semanas (6)'],
    ntFulfillment: 'Derramamento do Espírito Santo e nascimento da Igreja (At 2:1–4).',
    events: 'Chegada de Israel ao Monte Sinai (Êx 19:1); decreto de Mardoqueu em favor dos judeus (Et 8:9).',
    ref: { book: 3, ch: 23, v: 15, label: 'Lv 23:15–21' },
    searchRegex: /\b(?:siv[ãa]|terceiro\s+m[eê]s|m[eê]s\s+terceiro|pentecostes|festa\s+das\s+semanas)\b/i
  },
  {
    num: 4, civilNum: 10, name: 'Tamuz', modern: 'Jun–Jul', season: 'Verão (seco)',
    climate: 'Calor intenso; orvalho noturno',
    agri: 'Amadurecimento das primeiras uvas e figos', color: '#d97706',
    feasts: [],
    ntFulfillment: '—',
    events: 'Quebra dos muros de Jerusalém por Nabucodonosor (Jr 39:2; 52:6); visão de Ezequiel junto ao rio Quebar (Ez 1:1).',
    ref: { book: 26, ch: 8, v: 14, label: 'Ez 8:14' },
    searchRegex: /\b(?:tamuz|quarto\s+m[eê]s|m[eê]s\s+quarto)\b/i
  },
  {
    num: 5, civilNum: 11, name: 'Abe', modern: 'Jul–Ago', season: 'Verão (seco)',
    climate: 'Mês mais quente e seco do ano',
    agri: 'Vindima (colheita principal de uvas)', color: '#ea580c',
    feasts: [],
    ntFulfillment: '—',
    events: 'Morte de Arão no monte Hor (Nm 33:38); destruição do Templo de Salomão (2Rs 25:8); chegada de Esdras a Jerusalém (Ed 7:8).',
    ref: { book: 15, ch: 7, v: 9, label: 'Ed 7:9' },
    searchRegex: /\b(?:quinto\s+m[eê]s|m[eê]s\s+quinto)\b/i
  },
  {
    num: 6, civilNum: 12, name: 'Elul', modern: 'Ago–Set', season: 'Verão (seco)',
    climate: 'Quente e seco; noites começam a refrescar',
    agri: 'Colheita de tâmaras, romãs e figos de verão', color: '#f59e0b',
    feasts: [],
    ntFulfillment: '—',
    events: 'Conclusão dos muros de Jerusalém por Neemias em 52 dias (Ne 6:15); retomada da obra do Templo com Ageu (Ag 1:15).',
    ref: { book: 16, ch: 6, v: 15, label: 'Ne 6:15' },
    searchRegex: /\b(?:elul|sexto\s+m[eê]s|m[eê]s\s+sexto)\b/i
  },
  {
    num: 7, civilNum: 1, name: 'Tisri (Etanim)', modern: 'Set–Out', season: 'Outono',
    climate: 'Transição para o outono; primeiras nuvens',
    agri: 'Colheita de azeitonas; início da aragem', color: '#e11d48',
    feasts: ['Trombetas (1)', 'Dia da Expiação (10)', 'Tabernáculos (15–21)', 'Oitavo Dia (22)'],
    ntFulfillment: 'Aponta para a volta de Cristo (trombeta), purificação definitiva (Hb 9) e habitação eterna de Deus com os homens (Ap 21:3).',
    events: 'Dedicação do Templo de Salomão (1Rs 8:2); leitura pública da Lei por Esdras (Ne 8:1–18); Jesus clama sobre a água viva (Jo 7:37).',
    ref: { book: 3, ch: 23, v: 24, label: 'Lv 23:24–43' },
    searchRegex: /\b(?:tisri|etanim|s[eé]timo\s+m[eê]s|m[eê]s\s+s[eé]timo|trombetas|expia[çc][ãa]o|tabern[áa]culos|cabanas)\b/i
  },
  {
    num: 8, civilNum: 2, name: 'Hesvã (Bul)', modern: 'Out–Nov', season: 'Outono',
    climate: 'Início das chuvas temporãs (outono)',
    agri: 'Plantio de trigo e cevada', color: '#7c3aed',
    feasts: [],
    ntFulfillment: '—',
    events: 'Conclusão do Templo de Salomão após 7 anos (1Rs 6:38); festa alternativa criada por Jeroboão I em Betel (1Rs 12:32).',
    ref: { book: 11, ch: 6, v: 38, label: '1Rs 6:38' },
    searchRegex: /\b(?:hesv[ãa]|bul|oitavo\s+m[eê]s|m[eê]s\s+oitavo)\b/i
  },
  {
    num: 9, civilNum: 3, name: 'Quisleu', modern: 'Nov–Dez', season: 'Inverno (chuvoso)',
    climate: 'Frio e chuvoso',
    agri: 'Crescimento inicial dos cereais de inverno', color: '#4f46e5',
    feasts: ['Dedicação / Hanukkah (25)'],
    ntFulfillment: 'Jesus ensina no pórtico de Salomão durante a Festa da Dedicação declarando-se um com o Pai (Jo 10:22–30).',
    events: 'Rei Jeoaquim queima o rolo de Jeremias (Jr 36:9,22); Neemias recebe notícias de Jerusalém em Susã (Ne 1:1).',
    ref: { book: 43, ch: 10, v: 22, label: 'Jo 10:22' },
    searchRegex: /\b(?:quisleu|nono\s+m[eê]s|m[eê]s\s+nono|festa\s+da\s+dedica[çc][ãa]o)\b/i
  },
  {
    num: 10, civilNum: 4, name: 'Tebete', modern: 'Dez–Jan', season: 'Inverno (chuvoso)',
    climate: 'Mês mais frio; neve ocasional em Jerusalém',
    agri: 'Chuvas fortes sustentam as lavouras', color: '#2563eb',
    feasts: [],
    ntFulfillment: '—',
    events: 'Início do cerco final de Nabucodonosor a Jerusalém (2Rs 25:1; Ez 24:1); Ester é levada ao palácio de Assuero (Et 2:16).',
    ref: { book: 17, ch: 2, v: 16, label: 'Et 2:16' },
    searchRegex: /\b(?:tebete|d[eé]cimo\s+m[eê]s|m[eê]s\s+d[eé]cimo)\b/i
  },
  {
    num: 11, civilNum: 5, name: 'Sebate', modern: 'Jan–Fev', season: 'Inverno (chuvoso)',
    climate: 'Frio e chuvas contínuas',
    agri: 'Florescimento das amendoeiras', color: '#0284c7',
    feasts: [],
    ntFulfillment: '—',
    events: 'Discursos finais de Moisés em Deuteronômio (Dt 1:3); oito visões noturnas do profeta Zacarias (Zc 1:7).',
    ref: { book: 38, ch: 1, v: 7, label: 'Zc 1:7' },
    searchRegex: /\b(?:sebate|und[eé]cimo\s+m[eê]s|d[eé]cimo\s+primeiro\s+m[eê]s)\b/i
  },
  {
    num: 12, civilNum: 6, name: 'Adar', modern: 'Fev–Mar', season: 'Inverno / Primavera',
    climate: 'Chuvas tardias; transição para a primavera',
    agri: 'Colheita de cítricos e preparação da cevada', color: '#0891b2',
    feasts: ['Purim (14–15)'],
    ntFulfillment: 'Celebra a providência fiel de Deus preservando a linhagem pela qual viria o Messias.',
    events: 'Conclusão do Segundo Templo (Ed 6:15); livramento dos judeus e instituição de Purim (Et 9:1–22).',
    ref: { book: 17, ch: 9, v: 21, label: 'Et 9:21' },
    searchRegex: /\b(?:adar|duod[eé]cimo\s+m[eê]s|d[eé]cimo\s+segundo\s+m[eê]s|purim)\b/i
  }
];

const FEAST_PERIOD_FILTERS = [
  { id: 'all', label: 'Todas', color: '#2561a0' },
  { id: 'weekly', label: 'Semanal', color: '#2563eb' },
  { id: 'monthly', label: 'Mensal', color: '#0284c7' },
  { id: 'annual', label: 'Anuais', color: '#059669' },
  { id: 'multiyear', label: 'Plurianuais (7 / 50 anos)', color: '#7c3aed' }
];

const ALL_SACRED_TIMES = [
  { period: 'weekly', freq: 'Semanal (7º dia)', color: '#2563eb', name: 'Sábado (Shabbat)', date: 'Sexta pôr do sol → Sábado pôr do sol', meaning: 'Descanso sagrado, memorial da Criação (Êx 20:11) e da libertação do Egito (Dt 5:15); aponta para o descanso em Cristo (Hb 4).', ref: { book: 3, ch: 23, v: 3, label: 'Lv 23:3' } },
  { period: 'monthly', freq: 'Mensal (1º dia do mês)', color: '#0284c7', name: 'Festa da Lua Nova (Rosh Chodesh)', date: '1º dia de cada mês lunar', meaning: 'Consagração do novo mês com toque de trombetas de prata e ofertas especiais; sombra das coisas futuras em Cristo (Cl 2:16).', ref: { book: 4, ch: 28, v: 11, label: 'Nm 28:11–15' } },
  { period: 'annual', freq: 'Anual (Primavera)', color: '#059669', name: 'Páscoa (Pesach)', date: '14 de Nisã (ao entardecer)', meaning: 'Memorial do cordeiro pascal e do livramento da escravidão no Egito; cumprida na crucificação de Cristo (1Co 5:7).', ref: { book: 3, ch: 23, v: 5, label: 'Lv 23:5' } },
  { period: 'annual', freq: 'Anual (Primavera • 7 dias)', color: '#059669', name: 'Festa dos Pães Asmos (Matzot)', date: '15–21 de Nisã (1ª peregrinação)', meaning: 'Sete dias sem fermento celebrando a saída apressada e a pureza de vida diante de Deus (1Co 5:8).', ref: { book: 3, ch: 23, v: 6, label: 'Lv 23:6–8' } },
  { period: 'annual', freq: 'Anual (Primavera)', color: '#059669', name: 'Festa das Primícias (Bikkurim)', date: '16 de Nisã (dia após o sábado)', meaning: 'Apresentação do primeiro feixe da colheita de cevada; cumprida na Ressurreição de Jesus, primícias dos que dormem (1Co 15:20).', ref: { book: 3, ch: 23, v: 10, label: 'Lv 23:10–14' } },
  { period: 'annual', freq: 'Anual (Suplementar)', color: '#10b981', name: 'Segunda Páscoa (Pesach Sheni)', date: '14 de Iar (2º mês)', meaning: 'Provisão misericordiosa para quem estivesse em viagem distante ou impuro no 1º mês poder celebrar a Páscoa.', ref: { book: 4, ch: 9, v: 10, label: 'Nm 9:10–11' } },
  { period: 'annual', freq: 'Anual (Verão • 50º dia)', color: '#0d9488', name: 'Pentecostes / Semanas (Shavuot)', date: '6 de Sivã (2ª peregrinação)', meaning: 'Ação de graças pela colheita do trigo (50 dias após Primícias); cumprida no derramamento do Espírito Santo (At 2:1–4).', ref: { book: 3, ch: 23, v: 15, label: 'Lv 23:15–21' } },
  { period: 'annual', freq: 'Anual (Outono)', color: '#e11d48', name: 'Festa das Trombetas (Yom Teruah)', date: '1 de Tisri (Ano Novo Civil)', meaning: 'Convocação solene com toque de shofar inaugurando o 7º mês; ecoa o toque da última trombeta na volta de Cristo (1Ts 4:16).', ref: { book: 3, ch: 23, v: 24, label: 'Lv 23:24–25' } },
  { period: 'annual', freq: 'Anual (Outono)', color: '#e11d48', name: 'Dia da Expiação (Yom Kippur)', date: '10 de Tisri', meaning: 'Dia mais solene de jejum e purificação nacional no Santo dos Santos; cumprido de uma vez por todas pelo sangue de Cristo (Hb 9:12).', ref: { book: 3, ch: 23, v: 27, label: 'Lv 23:27–32' } },
  { period: 'annual', freq: 'Anual (Outono • 7 dias)', color: '#e11d48', name: 'Festa dos Tabernáculos (Sukkot)', date: '15–21 de Tisri (3ª peregrinação)', meaning: 'Habitar em tendas lembrando o cuidado de Deus no deserto e celebrando a colheita final; aponta para Deus habitando com os homens (Ap 21:3).', ref: { book: 3, ch: 23, v: 34, label: 'Lv 23:34–43' } },
  { period: 'annual', freq: 'Anual (Outono)', color: '#be123c', name: 'Oitavo Dia / Assembleia Solene', date: '22 de Tisri (Shemini Atzeret)', meaning: 'Encerramento festivo após os sete dias dos Tabernáculos; provável cenário do clamor de Jesus sobre rios de água viva (Jo 7:37).', ref: { book: 3, ch: 23, v: 36, label: 'Lv 23:36; Jo 7:37' } },
  { period: 'annual', freq: 'Anual (Inverno • 8 dias)', color: '#4f46e5', name: 'Festa da Dedicação (Hanukkah)', date: '25 de Quisleu (pós-exílica)', meaning: 'Celebrava a purificação e rededicação do Templo (164 a.C.); mencionada no NT quando Jesus ensinou no pórtico de Salomão.', ref: { book: 43, ch: 10, v: 22, label: 'Jo 10:22–23' } },
  { period: 'annual', freq: 'Anual (Inverno/Primavera)', color: '#0891b2', name: 'Festa de Purim (Sortes)', date: '14–15 de Adar (pós-exílica)', meaning: 'Instituída por Ester e Mardoqueu em memória do livramento providencial dos judeus no Império Persa.', ref: { book: 17, ch: 9, v: 20, label: 'Et 9:20–28' } },
  { period: 'multiyear', freq: 'A cada 7 anos', color: '#7c3aed', name: 'Ano Sabático (Shemitá)', date: '7º ano agrícola completo', meaning: 'Descanso obrigatório da terra (sem semear nem podar), remissão de dívidas entre israelitas, libertação de servos e leitura pública da Lei.', ref: { book: 3, ch: 25, v: 2, label: 'Lv 25:2–7; Dt 15:1' } },
  { period: 'multiyear', freq: 'A cada 50 anos (7×7 + 1)', color: '#9333ea', name: 'Ano do Jubileu (Yovel)', date: '50º ano (proclamado em 10 de Tisri)', meaning: 'Toque da trombeta em toda a terra: liberdade a todos os habitantes, perdão de dívidas e devolução das terras às famílias originais; ecoa o "ano aceitável do Senhor" em Lc 4:19.', ref: { book: 3, ch: 25, v: 8, label: 'Lv 25:8–17' } }
];

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function buildRingSegmentPath(cx, cy, rOuter, rInner, startDeg, endDeg) {
  const p1 = polarToCartesian(cx, cy, rOuter, endDeg);
  const p2 = polarToCartesian(cx, cy, rOuter, startDeg);
  const p3 = polarToCartesian(cx, cy, rInner, startDeg);
  const p4 = polarToCartesian(cx, cy, rInner, endDeg);
  return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} A ${rOuter} ${rOuter} 0 0 0 ${p2.x.toFixed(1)} ${p2.y.toFixed(1)} L ${p3.x.toFixed(1)} ${p3.y.toFixed(1)} A ${rInner} ${rInner} 0 0 1 ${p4.x.toFixed(1)} ${p4.y.toFixed(1)} Z`;
}

function extractPlainVerse(verseObj) {
  if (!verseObj) return '';
  const rawHtml = String(verseObj.html || verseObj.text || '').trim();
  if (!rawHtml) return '';
  return rawHtml
    .replace(/<(?:span|a|button)\b[^>]*\bdata-(?:strong|morph|ln|bdb|twot|gk|hgk)\b[^>]*>[\s\S]*?<\/(?:span|a|button)>/gi, '')
    .replace(/<button\b[^>]*class="[^"]*v-fn-btn[^"]*"[^>]*>[\s\S]*?<\/button>/gi, '')
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(?:p|div|li|h[1-6]|tr|td|th)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function buildGroupOptgroupsHtml(selectedId) {
  const byCat = new Map();
  for (const g of CANON_BOOK_GROUPS) {
    if (!byCat.has(g.category)) byCat.set(g.category, []);
    byCat.get(g.category).push(g);
  }
  return Array.from(byCat.entries()).map(([cat, list]) => `
    <optgroup label="${escapeHtml(cat)}">
      ${list.map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === selectedId ? 'selected' : ''}>${escapeHtml(g.label)}</option>`).join('')}
    </optgroup>
  `).join('');
}

export function renderFeastsTab(containerEl, {
  onNavigateVerse = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null,
  closeTopControls = null
} = {}) {
  if (!containerEl) return () => {};

  let selectedMonthNum = 1;
  let activePeriodFilter = 'all';
  let searchScopeType = 'group';
  let searchGroupId = 'pentateuch';
  let searchBook = 2;
  let searchMonthFilter = 1;
  let activePreviewKey = '';

  let searching = false;
  let searchProgress = { done: 0, total: 1, percent: 0 };
  let searchResults = null;
  let searchAbort = null;
  let searchSeq = 0;
  let destroyed = false;

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function buildBookOptionsHtml() {
    return Array.from({ length: 66 }, (_, i) => {
      const b = i + 1;
      return `<option value="${b}" ${b === searchBook ? 'selected' : ''}>${escapeHtml(getBookName(b))}</option>`;
    }).join('');
  }

  function buildPeriodChipsHtml() {
    return `
      <div class="vs-seg-row">
        ${FEAST_PERIOD_FILTERS.map((f) => {
          const cnt = f.id === 'all' ? ALL_SACRED_TIMES.length : ALL_SACRED_TIMES.filter((x) => x.period === f.id).length;
          return `<button type="button" class="vs-chip-btn${activePeriodFilter === f.id ? ' is-active' : ''}" data-feast-pfilter="${f.id}">${escapeHtml(f.label)} (${cnt})</button>`;
        }).join('')}
      </div>
    `;
  }

  function buildSearchControlsInnerHtml() {
    const bookOpts = buildBookOptionsHtml();
    return `
      <div class="vs-controls-grid">
        <select class="vs-select" id="vs-feast-s-month" aria-label="Escolher mês">
          <option value="0" ${searchMonthFilter === 0 ? 'selected' : ''}>Todos os 12 meses</option>
          ${JEWISH_MONTHS.map((m) => `<option value="${m.num}" ${m.num === searchMonthFilter ? 'selected' : ''}>${m.num}º Mês — ${escapeHtml(m.name)} (${escapeHtml(m.modern)})</option>`).join('')}
        </select>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${searchScopeType === 'book' ? ' is-active' : ''}" data-feast-stype="book">Livro</button>
          <button type="button" class="vs-chip-btn${searchScopeType === 'group' ? ' is-active' : ''}" data-feast-stype="group">Coleção</button>
          <button type="button" class="vs-chip-btn${searchScopeType === 'all' ? ' is-active' : ''}" data-feast-stype="all">Toda a Bíblia</button>
        </div>
      </div>
      <div class="vs-controls-grid">
        ${searchScopeType === 'book' ? `<select class="vs-select" id="vs-feast-s-book">${bookOpts}</select>` : ''}
        ${searchScopeType === 'group' ? `<select class="vs-select" id="vs-feast-s-group">${buildGroupOptgroupsHtml(searchGroupId)}</select>` : ''}
        <button type="button" class="vs-chip-btn is-active" id="vs-feast-s-run" ${searching ? 'disabled' : ''}>Pesquisar no Texto</button>
        ${Array.isArray(searchResults) && !searching ? '<button type="button" class="vs-chip-btn" id="vs-feast-s-clear">Limpar busca</button>' : ''}
      </div>
    `;
  }

  function buildTopControlsHtml() {
    return `
      <section class="vs-card">
        <div class="vs-card-title">Mês na Roda do Calendário</div>
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-feast-top-month" aria-label="Selecionar mês na roda">
            ${JEWISH_MONTHS.map((m) => `<option value="${m.num}" ${m.num === selectedMonthNum ? 'selected' : ''}>${m.num}º Mês — ${escapeHtml(m.name)} (${escapeHtml(m.modern)})</option>`).join('')}
          </select>
        </div>

        <div class="vs-card-title" style="margin-top:6px;">Filtrar Datas Festivas e Ciclos</div>
        ${buildPeriodChipsHtml()}

        <div class="vs-card-title" style="margin-top:6px;">Buscar Eventos por Mês na Bíblia</div>
        ${buildSearchControlsInnerHtml()}
      </section>
    `;
  }

  function bindControls(scopeRoot, { isDropdown = false } = {}) {
    if (!scopeRoot) return;

    scopeRoot.querySelector('#vs-feast-top-month')?.addEventListener('change', (ev) => {
      selectedMonthNum = Number(ev.target.value) || 1;
      searchMonthFilter = selectedMonthNum;
      activePreviewKey = '';
      notifyTopControls(true);
      render();
    });

    scopeRoot.querySelectorAll('[data-feast-pfilter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activePeriodFilter = btn.getAttribute('data-feast-pfilter') || 'all';
        activePreviewKey = '';
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelector('#vs-feast-s-month')?.addEventListener('change', (ev) => {
      searchMonthFilter = Number(ev.target.value) || 0;
      notifyTopControls(false);
    });

    scopeRoot.querySelectorAll('[data-feast-stype]').forEach((btn) => {
      btn.addEventListener('click', () => {
        searchScopeType = btn.getAttribute('data-feast-stype') || 'book';
        if (isDropdown) {
          notifyTopControls(true);
        } else {
          render();
        }
      });
    });

    scopeRoot.querySelector('#vs-feast-s-book')?.addEventListener('change', (ev) => {
      searchBook = Number(ev.target.value) || 1;
    });

    scopeRoot.querySelector('#vs-feast-s-group')?.addEventListener('change', (ev) => {
      searchGroupId = ev.target.value || 'pentateuch';
    });

    scopeRoot.querySelector('#vs-feast-s-clear')?.addEventListener('click', () => {
      cancelSearch();
      searchResults = null;
      activePreviewKey = '';
      notifyTopControls(true);
      render();
    });

    scopeRoot.querySelector('#vs-feast-s-run')?.addEventListener('click', () => {
      if (isDropdown && typeof closeTopControls === 'function') {
        closeTopControls();
      }
      runCalendarSearch({ scrollToResults: isDropdown });
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const sel = JEWISH_MONTHS.find((m) => m.num === selectedMonthNum) || JEWISH_MONTHS[0];
        const shortMonth = `${sel.num}º ${sel.name.split(' ')[0]}`;
        if (searching) return `Buscando... ${searchProgress.percent}%`;
        if (Array.isArray(searchResults)) {
          const mTag = searchMonthFilter > 0
            ? (JEWISH_MONTHS.find((m) => m.num === searchMonthFilter)?.name.split(' ')[0] || 'Mês')
            : '12 meses';
          return `Busca: ${mTag} (${searchResults.length})`;
        }
        if (activePeriodFilter !== 'all') {
          const pObj = FEAST_PERIOD_FILTERS.find((f) => f.id === activePeriodFilter);
          return `${shortMonth} • ${pObj ? pObj.label.split(' ')[0] : activePeriodFilter}`;
        }
        return `${shortMonth} • ${sel.modern}`;
      },
      hasDot: () => Boolean(
        selectedMonthNum !== 1 ||
        activePeriodFilter !== 'all' ||
        searching ||
        Array.isArray(searchResults)
      ),
      buildHtml: buildTopControlsHtml,
      bind: (slotEl) => bindControls(slotEl, { isDropdown: true })
    });
  }

  function clearAllInlineHosts() {
    ['#vs-feast-month-inline-host', '#vs-feast-search-inline-host', '#vs-feast-list-inline-host'].forEach((sel) => {
      const el = containerEl.querySelector(sel);
      if (el) el.innerHTML = '';
    });
  }

  function openInlineFeastRef({ hostSelector, key, title, subtitle, refText, fallbackObj }) {
    clearAllInlineHosts();
    if (!key) {
      activePreviewKey = '';
      containerEl.querySelectorAll('[data-feast-ref-key]').forEach((b) => b.classList.remove('is-active'));
      return;
    }

    const host = containerEl.querySelector(hostSelector);
    if (!host) return;

    activePreviewKey = key;
    containerEl.querySelectorAll('[data-feast-ref-key]').forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-feast-ref-key') === activePreviewKey);
    });

    const parsed = parseInlinePassageRefs(refText);
    const refsPayload = parsed.length ? refText : (fallbackObj ? [fallbackObj] : []);

    renderInlinePassageBox(host, {
      title,
      subtitle,
      refs: refsPayload,
      onNavigateVerse,
      onClose: () => {
        activePreviewKey = '';
        containerEl.querySelectorAll('[data-feast-ref-key]').forEach((b) => b.classList.remove('is-active'));
      }
    });

    window.requestAnimationFrame(() => {
      host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function cancelSearch() {
    if (searchAbort) {
      try { searchAbort.abort(); } catch (err) { /* noop */ }
      searchAbort = null;
    }
    searching = false;
  }

  async function runCalendarSearch({ scrollToResults = false } = {}) {
    const bible = store.getActiveBible() || store.getBibles()[0] || null;
    if (!bible || destroyed) return;
    const adapter = getAdapterForModule(bible);
    if (!adapter) return;

    cancelSearch();
    const seq = ++searchSeq;
    searchAbort = new AbortController();
    const signal = searchAbort.signal;
    searching = true;
    searchResults = [];
    searchProgress = { done: 0, total: 1, percent: 0 };
    notifyTopControls(false);
    render();

    if (scrollToResults) {
      window.requestAnimationFrame(() => {
        const card = containerEl.querySelector('#vs-feast-search-card');
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }

    let books = [];
    if (searchScopeType === 'all') {
      for (let b = 1; b <= 66; b++) books.push(b);
    } else if (searchScopeType === 'group') {
      books = getBookGroupById(searchGroupId).books.slice();
    } else {
      books = [searchBook];
    }

    const monthsToCheck = searchMonthFilter > 0
      ? JEWISH_MONTHS.filter((m) => m.num === searchMonthFilter)
      : JEWISH_MONTHS;

    const tasks = [];
    for (const b of books) {
      let chs = store.getCachedChapters(bible.path, b);
      if (!Array.isArray(chs) || !chs.length) {
        chs = await adapter.getChaptersForBook(bible.path, b).catch(() => []);
        if (Array.isArray(chs) && chs.length) store.setCachedChapters(bible.path, b, chs);
      }
      for (const ch of Array.isArray(chs) ? chs : []) {
        tasks.push({ book: b, chapter: Number(ch) });
      }
    }

    const found = [];
    const total = Math.max(1, tasks.length);
    const BATCH = 8;

    for (let i = 0; i < tasks.length; i += BATCH) {
      if (destroyed || seq !== searchSeq || signal.aborted) return;
      const batch = tasks.slice(i, i + BATCH);
      const batchRes = await Promise.all(
        batch.map((t) =>
          adapter
            .getChapterVerses(bible.path, t.book, t.chapter, { showStrongs: false, showMorph: false })
            .then((verses) => ({ book: t.book, chapter: t.chapter, verses: Array.isArray(verses) ? verses : [] }))
            .catch(() => ({ book: t.book, chapter: t.chapter, verses: [] }))
        )
      );

      if (destroyed || seq !== searchSeq || signal.aborted) return;

      for (const chObj of batchRes) {
        for (const v of chObj.verses) {
          const vNum = Number(v && v.verse) || 0;
          if (!vNum) continue;
          const plain = extractPlainVerse(v);
          if (!plain) continue;

          for (const m of monthsToCheck) {
            if (m.searchRegex.test(plain)) {
              if (found.length < 120) {
                found.push({
                  monthNum: m.num,
                  monthName: m.name.split(' ')[0],
                  color: m.color,
                  book: chObj.book,
                  chapter: chObj.chapter,
                  verse: vNum,
                  ref: formatReference(chObj.book, chObj.chapter, vNum),
                  snippet: plain.length > 160 ? `${plain.slice(0, 158).trim()}…` : plain
                });
              }
              break;
            }
          }
        }
      }

      const done = Math.min(tasks.length, i + batch.length);
      searchProgress = { done, total, percent: Math.round((done / total) * 100) };
      if (tasks.length > 16) {
        notifyTopControls(false);
        render();
      }
    }

    if (destroyed || seq !== searchSeq || signal.aborted) return;
    searching = false;
    searchAbort = null;
    searchResults = found;
    notifyTopControls(true);
    render();
  }

  function render() {
    if (destroyed || !containerEl) return;
    const sel = JEWISH_MONTHS.find((m) => m.num === selectedMonthNum) || JEWISH_MONTHS[0];
    const CX = 180;
    const CY = 180;
    const monthRefKey = `month:${sel.num}:${sel.ref.label}`;

    const wedgesHtml = JEWISH_MONTHS.map((m, idx) => {
      const startDeg = idx * 30;
      const endDeg = startDeg + 29.2;
      const midDeg = startDeg + 14.6;
      const isSel = m.num === selectedMonthNum;
      const d = buildRingSegmentPath(CX, CY, isSel ? 162 : 154, 82, startDeg, endDeg);
      const lblPos = polarToCartesian(CX, CY, 120, midDeg);
      const hasFeast = m.feasts.length > 0;

      return `
        <g data-feast-month="${m.num}" style="cursor:pointer;">
          <path d="${d}" fill="${m.color}" fill-opacity="${isSel ? '1' : '0.72'}" stroke="var(--bg-surface, #fff)" stroke-width="${isSel ? '2.5' : '1'}"></path>
          <text x="${lblPos.x.toFixed(1)}" y="${(lblPos.y - 2).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#ffffff">${escapeHtml(m.name.split(' ')[0])}</text>
          <text x="${lblPos.x.toFixed(1)}" y="${(lblPos.y + 10).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="#ffffff" opacity="0.92">${hasFeast ? '★ Festa' : escapeHtml(m.modern)}</text>
        </g>
      `;
    }).join('');

    const filteredTimes = ALL_SACRED_TIMES.filter(
      (item) => activePeriodFilter === 'all' || item.period === activePeriodFilter
    );

    const showSearchSection = !docked || searching || Array.isArray(searchResults);
    const searchMonthLabel = searchMonthFilter > 0
      ? (JEWISH_MONTHS.find((m) => m.num === searchMonthFilter)?.name || 'Mês selecionado')
      : 'Todos os 12 meses';

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Calendário Agrícola e Festas Bíblicas</span>
          <span style="color:var(--text-muted);">toque num mês da roda</span>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:center;">
          <svg viewBox="0 0 360 360" style="width:100%;max-width:330px;height:auto;user-select:none;" role="img" aria-label="Roda do Calendário Bíblico">
            ${wedgesHtml}
            <circle cx="${CX}" cy="${CY}" r="74" fill="var(--bg-surface, #ffffff)" stroke="var(--border, rgba(0,0,0,0.12))" stroke-width="1.5"></circle>
            <text x="${CX}" y="${CY - 12}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text-muted, #626d7a)">MÊS ${sel.num} (CIV. ${sel.civilNum})</text>
            <text x="${CX}" y="${CY + 6}" text-anchor="middle" font-size="14" font-weight="900" fill="${sel.color}">${escapeHtml(sel.name.split(' ')[0])}</text>
            <text x="${CX}" y="${CY + 22}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--text-muted, #626d7a)">${escapeHtml(sel.modern)}</text>
          </svg>

          <div style="flex:1;min-width:250px;display:flex;flex-direction:column;gap:8px;padding:13px;border-radius:10px;border:1.5px solid ${sel.color};background:var(--bg-app);">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:16px;color:${sel.color};">${sel.num}º Mês Religioso (${sel.civilNum}º Civil) — ${escapeHtml(sel.name)}</strong>
              <button
                type="button"
                class="app-open-ref-btn${activePreviewKey === monthRefKey ? ' is-active' : ''}"
                data-feast-ref-key="${escapeHtml(monthRefKey)}"
                data-feast-host="#vs-feast-month-inline-host"
                data-feast-ref-txt="${escapeHtml(sel.ref.label)}"
                data-feast-fallback="${sel.ref.book}:${sel.ref.ch}:${sel.ref.v}"
                data-feast-title="${escapeHtml(sel.name)}"
                data-feast-sub="${escapeHtml(`${sel.modern} • ${sel.season}`)}"
              >${escapeHtml(sel.ref.label)}</button>
            </div>
            <div><strong>Período &amp; Clima:</strong> ${escapeHtml(sel.modern)} (${escapeHtml(sel.season)}) • ${escapeHtml(sel.climate)}</div>
            <div><strong>Ciclo agrícola:</strong> ${escapeHtml(sel.agri)}</div>
            <div><strong>Eventos bíblicos neste mês:</strong> ${escapeHtml(sel.events)}</div>
            <div>
              <strong>Festas:</strong>
              ${sel.feasts.length
                ? `<div class="vs-seg-row" style="margin-top:5px;">${sel.feasts.map((f) => `<span class="vs-q-badge" style="background:var(--bg-surface);border:1px solid ${sel.color};color:var(--text-main);">${escapeHtml(f)}</span>`).join('')}</div>`
                : '<span style="color:var(--text-muted);">Nenhuma festa solene principal.</span>'}
            </div>
            ${sel.ntFulfillment !== '—' ? `<div style="padding:8px 10px;border-radius:8px;background:var(--bg-surface);border-left:3px solid ${sel.color};"><strong>Cumprimento / Eco no NT:</strong> ${escapeHtml(sel.ntFulfillment)}</div>` : ''}
          </div>
        </div>
        <div id="vs-feast-month-inline-host"></div>
      </section>

      ${showSearchSection ? `
        <section class="vs-card" id="vs-feast-search-card">
          <div class="vs-card-head">
            <span class="vs-card-title">${docked ? `Busca no Texto Bíblico — ${escapeHtml(searchMonthLabel)}` : 'Buscar Eventos por Mês e Escopo na Bíblia'}</span>
            ${docked && !searching && Array.isArray(searchResults) ? '<button type="button" class="vs-chip-btn" id="vs-feast-s-clear-inline">Fechar busca</button>' : ''}
          </div>

          ${docked ? '' : buildSearchControlsInnerHtml()}

          ${searching ? `
            <div class="vs-progress-box">
              <div style="font-weight:700;">Buscando referências de calendário... (${searchProgress.percent}%)</div>
              <div class="vs-progress-track"><div class="vs-progress-fill" style="width:${Math.max(4, searchProgress.percent)}%;"></div></div>
              <button type="button" class="vs-chip-btn" id="vs-feast-s-cancel">Cancelar</button>
            </div>
          ` : ''}

          <div id="vs-feast-search-inline-host"></div>

          ${!searching && Array.isArray(searchResults) ? `
            <div style="font-size:13px;font-weight:700;color:var(--text-muted);">${formatIntBr(searchResults.length)} passagem(ns) encontrada(s) — toque para ler a passagem aqui:</div>
            ${searchResults.length ? `
              <div class="vs-occ-list">
                ${searchResults.map((r, rIdx) => {
                  const sKey = `srch:${rIdx}:${r.book}:${r.chapter}:${r.verse}`;
                  return `
                    <button
                      type="button"
                      class="vs-occ-item"
                      data-feast-ref-key="${escapeHtml(sKey)}"
                      data-feast-host="#vs-feast-search-inline-host"
                      data-feast-ref-txt="${escapeHtml(r.ref)}"
                      data-feast-fallback="${r.book}:${r.chapter}:${r.verse}"
                      data-feast-title="${escapeHtml(r.ref)}"
                      data-feast-sub="${escapeHtml(`Calendário • ${r.monthName}`)}"
                      style="border-left:4px solid ${r.color};"
                    >
                      <span class="vs-occ-ref">${escapeHtml(r.ref)} <span style="font-weight:600;color:${r.color};">• ${escapeHtml(r.monthName)}</span></span>
                      <span class="vs-occ-snippet">${escapeHtml(r.snippet)}</span>
                    </button>
                  `;
                }).join('')}
              </div>
            ` : '<div style="color:var(--text-muted);padding:10px 0;">Nenhuma menção a este mês/festa encontrada no escopo escolhido.</div>'}
          ` : ''}
        </section>
      ` : ''}

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Todas as Datas Festivas e Ciclos Sagrados (${filteredTimes.length}${filteredTimes.length !== ALL_SACRED_TIMES.length ? ` de ${ALL_SACRED_TIMES.length}` : ''})</span>
          ${docked && activePeriodFilter !== 'all'
            ? '<button type="button" class="vs-chip-btn" id="vs-feast-clear-pfilter">Limpar filtro</button>'
            : '<span style="color:var(--text-muted);">toque na referência para ler aqui</span>'}
        </div>
        ${docked ? '' : buildPeriodChipsHtml()}

        <div id="vs-feast-list-inline-host"></div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(255px,1fr));gap:9px;">
          ${filteredTimes.map((item, idx) => {
            const fKey = `sacred:${idx}:${item.ref.label}`;
            return `
              <article style="padding:12px;border-radius:10px;border:1px solid var(--border);border-left:4px solid ${item.color};background:var(--bg-app);display:flex;flex-direction:column;gap:5px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <span style="font-size:12px;font-weight:700;text-transform:uppercase;color:${item.color};">${escapeHtml(item.freq)}</span>
                  <button
                    type="button"
                    class="app-open-ref-btn${activePreviewKey === fKey ? ' is-active' : ''}"
                    data-feast-ref-key="${escapeHtml(fKey)}"
                    data-feast-host="#vs-feast-list-inline-host"
                    data-feast-ref-txt="${escapeHtml(item.ref.label)}"
                    data-feast-fallback="${item.ref.book}:${item.ref.ch}:${item.ref.v}"
                    data-feast-title="${escapeHtml(item.name)}"
                    data-feast-sub="${escapeHtml(item.date)}"
                  >${escapeHtml(item.ref.label)}</button>
                </div>
                <strong>${escapeHtml(item.name)}</strong>
                <div style="font-size:12.5px;font-weight:600;color:var(--text-muted);">${escapeHtml(item.date)}</div>
                <div style="color:var(--text-muted);">${escapeHtml(item.meaning)}</div>
              </article>
            `;
          }).join('')}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-feast-month]').forEach((el) => {
      el.addEventListener('click', () => {
        selectedMonthNum = Number(el.getAttribute('data-feast-month')) || 1;
        searchMonthFilter = selectedMonthNum;
        activePreviewKey = '';
        notifyTopControls(true);
        render();
      });
    });

    if (!docked) {
      bindControls(containerEl, { isDropdown: false });
    } else {
      containerEl.querySelector('#vs-feast-clear-pfilter')?.addEventListener('click', () => {
        activePeriodFilter = 'all';
        activePreviewKey = '';
        notifyTopControls(true);
        render();
      });
      containerEl.querySelector('#vs-feast-s-clear-inline')?.addEventListener('click', () => {
        cancelSearch();
        searchResults = null;
        activePreviewKey = '';
        notifyTopControls(true);
        render();
      });
    }

    containerEl.querySelector('#vs-feast-s-cancel')?.addEventListener('click', () => {
      cancelSearch();
      notifyTopControls(true);
      render();
    });

    containerEl.querySelectorAll('[data-feast-ref-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-feast-ref-key') || '';
        const hostSelector = btn.getAttribute('data-feast-host') || '#vs-feast-list-inline-host';
        const refText = btn.getAttribute('data-feast-ref-txt') || '';
        const title = btn.getAttribute('data-feast-title') || refText;
        const subtitle = btn.getAttribute('data-feast-sub') || '';
        const [fbBook, fbCh, fbV] = (btn.getAttribute('data-feast-fallback') || '').split(':').map(Number);

        if (activePreviewKey === key) {
          openInlineFeastRef({ key: '' });
          return;
        }

        openInlineFeastRef({
          hostSelector,
          key,
          title,
          subtitle,
          refText,
          fallbackObj: fbBook > 0 ? { book: fbBook, chapter: fbCh || 1, verse: fbV || 1, label: refText } : null
        });
      });
    });
  }

  render();
  return () => { destroyed = true; cancelSearch(); };
}

// FIM visual-studio-feasts.js
