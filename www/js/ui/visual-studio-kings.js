import { escapeHtml } from './visual-studio-renderers.js';

const KINGS_DATA = [
  // Monarquia Unida
  { kingdom: 'united', name: 'Saul', years: 'c. 1050–1010 a.C. (40 anos)', rating: 'mixed', prophet: 'Samuel', ref: { book: 9, ch: 10, v: 1, lbl: '1Sm 10:1' }, note: 'Primeiro rei de Israel; começou bem, mas caiu por desobediência.' },
  { kingdom: 'united', name: 'Davi', years: 'c. 1010–970 a.C. (40 anos)', rating: 'good', prophet: 'Natã, Gade', ref: { book: 10, ch: 5, v: 4, lbl: '2Sm 5:4' }, note: 'Conquistou Jerusalém e recebeu a Aliança Davídica eterna.' },
  { kingdom: 'united', name: 'Salomão', years: 'c. 970–930 a.C. (40 anos)', rating: 'mixed', prophet: 'Aías', ref: { book: 11, ch: 3, v: 9, lbl: '1Rs 3:9' }, note: 'Construiu o Templo, mas a idolatria na velhice dividiu o reino.' },

  // Reino do Sul (Judá)
  { kingdom: 'judah', name: 'Roboão', years: '930–913 a.C. (17 anos)', rating: 'bad', prophet: 'Semaías', ref: { book: 11, ch: 12, v: 1, lbl: '1Rs 12:1' }, note: 'Sua dureza provocou a divisão das 10 tribos do Norte.' },
  { kingdom: 'judah', name: 'Asa', years: '910–869 a.C. (41 anos)', rating: 'good', prophet: 'Azarias, Hanani', ref: { book: 11, ch: 15, v: 11, lbl: '1Rs 15:11' }, note: 'Removeu ídolos e promoveu reformas religiosas em Judá.' },
  { kingdom: 'judah', name: 'Josafá', years: '872–848 a.C. (25 anos)', rating: 'good', prophet: 'Micaías, Jaaziel', ref: { book: 14, ch: 17, v: 3, lbl: '2Cr 17:3' }, note: 'Enviou levitas para ensinar a Lei nas cidades de Judá.' },
  { kingdom: 'judah', name: 'Joás', years: '835–796 a.C. (40 anos)', rating: 'mixed', prophet: 'Joiada (sac.)', ref: { book: 12, ch: 12, v: 2, lbl: '2Rs 12:2' }, note: 'Restaurou o Templo enquanto Joiada viveu, depois desviou-se.' },
  { kingdom: 'judah', name: 'Uzias (Azarias)', years: '792–740 a.C. (52 anos)', rating: 'good', prophet: 'Isaías', ref: { book: 14, ch: 26, v: 4, lbl: '2Cr 26:4' }, note: 'Reinado próspero; no fim, o orgulho o levou a queimar incenso no Templo.' },
  { kingdom: 'judah', name: 'Acaz', years: '735–715 a.C. (16 anos)', rating: 'bad', prophet: 'Isaías, Miqueias', ref: { book: 12, ch: 16, v: 2, lbl: '2Rs 16:2' }, note: 'Fechou o Templo e introduziu práticas pagãs assírias.' },
  { kingdom: 'judah', name: 'Ezequias', years: '715–686 a.C. (29 anos)', rating: 'good', prophet: 'Isaías, Miqueias', ref: { book: 12, ch: 18, v: 5, lbl: '2Rs 18:5' }, note: 'Grande reforma espiritual e livramento milagroso contra Senaqueribe.' },
  { kingdom: 'judah', name: 'Manassés', years: '697–642 a.C. (55 anos)', rating: 'bad', prophet: 'Profetas anônimos', ref: { book: 14, ch: 33, v: 12, lbl: '2Cr 33:12–13' }, note: 'Reinado mais longo e idólatra, mas arrependeu-se no cativeiro.' },
  { kingdom: 'judah', name: 'Josias', years: '640–609 a.C. (31 anos)', rating: 'good', prophet: 'Jeremias, Sofonias, Hulda', ref: { book: 12, ch: 22, v: 2, lbl: '2Rs 22:2' }, note: 'Encontrou o Livro da Lei e liderou o maior avivamento de Judá.' },
  { kingdom: 'judah', name: 'Zedequias', years: '597–586 a.C. (11 anos)', rating: 'bad', prophet: 'Jeremias, Ezequiel', ref: { book: 12, ch: 25, v: 1, lbl: '2Rs 25:1–7' }, note: 'Último rei de Judá; Jerusalém e o Templo foram destruídos pela Babilônia.' },

  // Reino do Norte (Israel)
  { kingdom: 'israel', name: 'Jeroboão I', years: '930–909 a.C. (22 anos)', rating: 'bad', prophet: 'Aías', ref: { book: 11, ch: 12, v: 28, lbl: '1Rs 12:28' }, note: 'Erigiu bezerros de ouro em Betel e Dã (pecado padrão do Norte).' },
  { kingdom: 'israel', name: 'Onri', years: '885–874 a.C. (12 anos)', rating: 'bad', prophet: '—', ref: { book: 11, ch: 16, v: 24, lbl: '1Rs 16:24' }, note: 'Fundou Samaria como capital do Reino do Norte.' },
  { kingdom: 'israel', name: 'Acabe', years: '874–853 a.C. (22 anos)', rating: 'bad', prophet: 'Elias, Micaías', ref: { book: 11, ch: 16, v: 30, lbl: '1Rs 16:30' }, note: 'Casado com Jezabel; promoveu o culto a Baal confrontado por Elias.' },
  { kingdom: 'israel', name: 'Jeú', years: '841–814 a.C. (28 anos)', rating: 'mixed', prophet: 'Eliseu', ref: { book: 12, ch: 10, v: 28, lbl: '2Rs 10:28–31' }, note: 'Exterminou o culto a Baal, mas manteve os bezerros de Jeroboão.' },
  { kingdom: 'israel', name: 'Jeroboão II', years: '793–753 a.C. (41 anos)', rating: 'bad', prophet: 'Amós, Oseias, Jonas', ref: { book: 12, ch: 14, v: 25, lbl: '2Rs 14:25' }, note: 'Auge territorial e econômico, mas profunda injustiça social.' },
  { kingdom: 'israel', name: 'Oseias (rei)', years: '732–722 a.C. (9 anos)', rating: 'bad', prophet: 'Oseias', ref: { book: 12, ch: 17, v: 6, lbl: '2Rs 17:6' }, note: 'Último rei do Norte; Samaria caiu diante da Assíria em 722 a.C.' }
];

const RATING_META = {
  good: { label: 'Fiel', color: '#059669' },
  mixed: { label: 'Misto', color: '#d97706' },
  bad: { label: 'Infiel', color: '#e11d48' }
};

export function renderKingsTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;
  let filterKingdom = 'all'; // 'all' | 'united' | 'judah' | 'israel'

  function render() {
    const list = KINGS_DATA.filter((k) => filterKingdom === 'all' || k.kingdom === filterKingdom);

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-title">Reis de Israel e Judá &amp; Profetas Contemporâneos</div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${filterKingdom === 'all' ? ' is-active' : ''}" data-king-f="all">Todos (${KINGS_DATA.length})</button>
          <button type="button" class="vs-chip-btn${filterKingdom === 'united' ? ' is-active' : ''}" data-king-f="united">Reino Unido</button>
          <button type="button" class="vs-chip-btn${filterKingdom === 'judah' ? ' is-active' : ''}" data-king-f="judah">Judá (Sul)</button>
          <button type="button" class="vs-chip-btn${filterKingdom === 'israel' ? ' is-active' : ''}" data-king-f="israel">Israel (Norte)</button>
        </div>
      </section>

      <section class="vs-card">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:9px;">
          ${list.map((k) => {
            const rt = RATING_META[k.rating] || RATING_META.bad;
            const kLabel = k.kingdom === 'united' ? 'Reino Unido' : (k.kingdom === 'judah' ? 'Judá (Sul)' : 'Israel (Norte)');
            return `
              <article style="padding:11px;border-radius:11px;border:1px solid var(--border,rgba(0,0,0,0.11));border-left:4px solid ${rt.color};background:var(--bg-app,#f7f5f0);display:flex;flex-direction:column;gap:5px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                  <strong style="font-size:14px;">${escapeHtml(k.name)}</strong>
                  <span style="padding:2px 7px;border-radius:999px;font-size:10.5px;font-weight:800;color:#fff;background:${rt.color};">${escapeHtml(rt.label)}</span>
                </div>
                <div style="font-size:11.5px;color:var(--text-muted);font-weight:700;">${escapeHtml(kLabel)} • ${escapeHtml(k.years)}</div>
                <div style="font-size:11.8px;"><strong>Profetas:</strong> ${escapeHtml(k.prophet)}</div>
                <div style="font-size:12px;color:var(--text-muted);line-height:1.38;">${escapeHtml(k.note)}</div>
                <div style="margin-top:auto;padding-top:4px;">
                  <button type="button" class="vs-chip-btn is-active" data-king-jump="${k.ref.book}:${k.ref.ch}:${k.ref.v}" style="padding:3px 8px;font-size:11.2px;">&#128214; ${escapeHtml(k.ref.lbl)}</button>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-king-f]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filterKingdom = btn.getAttribute('data-king-f') || 'all';
        render();
      });
    });

    containerEl.querySelectorAll('[data-king-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-king-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}
