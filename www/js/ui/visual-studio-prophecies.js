import { escapeHtml } from './visual-studio-renderers.js';

const PROPHECY_CATS = [
  { id: 'all', label: 'Todas', color: '#2561a0' },
  { id: 'birth', label: 'Origem e Nascimento', color: '#2563eb' },
  { id: 'ministry', label: 'Ministério', color: '#0d9488' },
  { id: 'passion', label: 'Paixão e Cruz', color: '#e11d48' },
  { id: 'victory', label: 'Ressurreição e Reino', color: '#7c3aed' }
];

const PROPHECIES_DATA = [
  { cat: 'birth', title: 'Descendente da mulher', ot: { book: 1, ch: 3, v: 15, lbl: 'Gn 3:15' }, nt: { book: 48, ch: 4, v: 4, lbl: 'Gl 4:4' }, note: 'Nascido de mulher para vencer a serpente.' },
  { cat: 'birth', title: 'Descendência de Abraão', ot: { book: 1, ch: 12, v: 3, lbl: 'Gn 12:3' }, nt: { book: 40, ch: 1, v: 1, lbl: 'Mt 1:1' }, note: 'Bênção prometida a todas as famílias da terra.' },
  { cat: 'birth', title: 'Tribo de Judá', ot: { book: 1, ch: 49, v: 10, lbl: 'Gn 49:10' }, nt: { book: 42, ch: 3, v: 33, lbl: 'Lc 3:33' }, note: 'O cetro não se apartará de Judá.' },
  { cat: 'birth', title: 'Casa e trono de Davi', ot: { book: 10, ch: 7, v: 12, lbl: '2Sm 7:12–13' }, nt: { book: 42, ch: 1, v: 32, lbl: 'Lc 1:32–33' }, note: 'Reino estabelecido para sempre na linhagem davídica.' },
  { cat: 'birth', title: 'Nascido de uma virgem (Emanuel)', ot: { book: 23, ch: 7, v: 14, lbl: 'Is 7:14' }, nt: { book: 40, ch: 1, v: 22, lbl: 'Mt 1:22–23' }, note: 'Deus conosco concebido pelo Espírito Santo.' },
  { cat: 'birth', title: 'Nascimento em Belém de Judá', ot: { book: 33, ch: 5, v: 2, lbl: 'Mq 5:2' }, nt: { book: 40, ch: 2, v: 1, lbl: 'Mt 2:1–6' }, note: 'De Belém Efrata sairia o Governante de Israel.' },
  { cat: 'birth', title: 'Chamado do Egito', ot: { book: 28, ch: 11, v: 1, lbl: 'Os 11:1' }, nt: { book: 40, ch: 2, v: 14, lbl: 'Mt 2:14–15' }, note: 'Fuga da família de Jesus para o Egito e retorno.' },

  { cat: 'ministry', title: 'Precursor no deserto (João Batista)', ot: { book: 23, ch: 40, v: 3, lbl: 'Is 40:3' }, nt: { book: 40, ch: 3, v: 1, lbl: 'Mt 3:1–3' }, note: 'Voz que clama no deserto preparando o caminho do Senhor.' },
  { cat: 'ministry', title: 'Luz na Galileia dos gentios', ot: { book: 23, ch: 9, v: 1, lbl: 'Is 9:1–2' }, nt: { book: 40, ch: 4, v: 13, lbl: 'Mt 4:13–16' }, note: 'Início do ministério público em Cafarnaum e Galileia.' },
  { cat: 'ministry', title: 'Ungido para curar e libertar', ot: { book: 23, ch: 61, v: 1, lbl: 'Is 61:1–2' }, nt: { book: 42, ch: 4, v: 18, lbl: 'Lc 4:18–21' }, note: 'Lido por Jesus na sinagoga de Nazaré como cumprido.' },
  { cat: 'ministry', title: 'Ensino por parábolas', ot: { book: 19, ch: 78, v: 2, lbl: 'Sl 78:2' }, nt: { book: 40, ch: 13, v: 34, lbl: 'Mt 13:34–35' }, note: 'Verdades ocultas reveladas em linguagem parabólica.' },
  { cat: 'ministry', title: 'Entrada humilde num jumentinho', ot: { book: 38, ch: 9, v: 9, lbl: 'Zc 9:9' }, nt: { book: 40, ch: 21, v: 4, lbl: 'Mt 21:4–9' }, note: 'O Rei justo e humilde entra em Jerusalém.' },

  { cat: 'passion', title: 'Traído por um amigo próximo', ot: { book: 19, ch: 41, v: 9, lbl: 'Sl 41:9' }, nt: { book: 43, ch: 13, v: 18, lbl: 'Jo 13:18' }, note: 'Aquele que comia do mesmo pão levantou o calcanhar.' },
  { cat: 'passion', title: 'Vendido por 30 moedas de prata', ot: { book: 38, ch: 11, v: 12, lbl: 'Zc 11:12–13' }, nt: { book: 40, ch: 26, v: 15, lbl: 'Mt 26:15' }, note: 'Preço devolvido ao templo e usado no campo do oleiro.' },
  { cat: 'passion', title: 'Silêncio diante dos acusadores', ot: { book: 23, ch: 53, v: 7, lbl: 'Is 53:7' }, nt: { book: 40, ch: 27, v: 12, lbl: 'Mt 27:12–14' }, note: 'Como cordeiro mudo levado ao matadouro.' },
  { cat: 'passion', title: 'Mãos e pés traspassados', ot: { book: 19, ch: 22, v: 16, lbl: 'Sl 22:16' }, nt: { book: 43, ch: 20, v: 25, lbl: 'Jo 20:25–27' }, note: 'Descrição antecipada da crucificação séculos antes de Roma.' },
  { cat: 'passion', title: 'Sortes lançadas sobre as vestes', ot: { book: 19, ch: 22, v: 18, lbl: 'Sl 22:18' }, nt: { book: 43, ch: 19, v: 23, lbl: 'Jo 19:23–24' }, note: 'Soldados dividiram as roupas e sortearam a túnica.' },
  { cat: 'passion', title: 'Nenhum osso quebrado', ot: { book: 19, ch: 34, v: 20, lbl: 'Sl 34:20' }, nt: { book: 43, ch: 19, v: 33, lbl: 'Jo 19:33–36' }, note: 'Cumpre também o modelo do cordeiro pascal (Êx 12:46).' },
  { cat: 'passion', title: 'Sepultado com o rico', ot: { book: 23, ch: 53, v: 9, lbl: 'Is 53:9' }, nt: { book: 40, ch: 27, v: 57, lbl: 'Mt 27:57–60' }, note: 'Túmulo novo de José de Arimateia.' },

  { cat: 'victory', title: 'Ressurreição sem corrupção', ot: { book: 19, ch: 16, v: 10, lbl: 'Sl 16:10' }, nt: { book: 44, ch: 2, v: 27, lbl: 'At 2:27–32' }, note: 'Citado por Pedro no discurso de Pentecostes.' },
  { cat: 'victory', title: 'Ascensão à direita de Deus', ot: { book: 19, ch: 110, v: 1, lbl: 'Sl 110:1' }, nt: { book: 44, ch: 2, v: 34, lbl: 'At 2:34–35' }, note: 'Salmo mais citado no Novo Testamento.' },
  { cat: 'victory', title: 'Sacerdote segundo Melquisedeque', ot: { book: 19, ch: 110, v: 4, lbl: 'Sl 110:4' }, nt: { book: 58, ch: 5, v: 6, lbl: 'Hb 5:6' }, note: 'Sacerdócio eterno superior ao sacerdócio levítico.' },
  { cat: 'victory', title: 'Pedra angular rejeitada', ot: { book: 19, ch: 118, v: 22, lbl: 'Sl 118:22' }, nt: { book: 60, ch: 2, v: 7, lbl: '1Pe 2:7' }, note: 'A pedra rejeitada pelos construtores tornou-se a principal.' }
];

export function renderPropheciesTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;
  let activeCat = 'all';

  function render() {
    const list = PROPHECIES_DATA.filter((p) => activeCat === 'all' || p.cat === activeCat);
    const catMap = new Map(PROPHECY_CATS.map((c) => [c.id, c]));

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-title">Profecias Messiânicas &amp; Cumprimentos (${PROPHECIES_DATA.length} pares AT &rarr; NT)</div>
        <div class="vs-seg-row">
          ${PROPHECY_CATS.map((c) => `
            <button type="button" class="vs-chip-btn${activeCat === c.id ? ' is-active' : ''}" data-prop-cat="${c.id}" style="padding:4px 10px;font-size:11.8px;">
              ${escapeHtml(c.label)}
            </button>
          `).join('')}
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Exibindo ${list.length} profecia(s)</span>
          <span style="font-size:11.5px;color:var(--text-muted);">toque em AT ou NT para abrir no leitor</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(265px,1fr));gap:9px;">
          ${list.map((p) => {
            const c = catMap.get(p.cat) || PROPHECY_CATS[0];
            return `
              <article style="padding:11px;border-radius:11px;border:1px solid var(--border,rgba(0,0,0,0.11));border-left:4px solid ${c.color};background:var(--bg-app,#f7f5f0);display:flex;flex-direction:column;gap:6px;">
                <span style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:${c.color};">${escapeHtml(c.label)}</span>
                <div style="font-size:13.8px;font-weight:800;">${escapeHtml(p.title)}</div>
                <div style="font-size:12px;color:var(--text-muted);line-height:1.38;">${escapeHtml(p.note)}</div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:auto;padding-top:4px;">
                  <button type="button" class="vs-chip-btn" data-prop-jump="${p.ot.book}:${p.ot.ch}:${p.ot.v}" style="padding:3px 8px;font-size:11.2px;">AT: ${escapeHtml(p.ot.lbl)}</button>
                  <span style="font-weight:800;color:var(--text-muted);">&rarr;</span>
                  <button type="button" class="vs-chip-btn is-active" data-prop-jump="${p.nt.book}:${p.nt.ch}:${p.nt.v}" style="padding:3px 8px;font-size:11.2px;">NT: ${escapeHtml(p.nt.lbl)}</button>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-prop-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCat = btn.getAttribute('data-prop-cat') || 'all';
        render();
      });
    });

    containerEl.querySelectorAll('[data-prop-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-prop-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}
