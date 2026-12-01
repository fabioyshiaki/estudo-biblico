import { escapeHtml } from './visual-studio-renderers.js';

const MIRACLE_DOMAINS = [
  { id: 'all', label: 'Todos os domínios', color: '#2561a0' },
  { id: 'healing', label: 'Cura Física', color: '#0d9488' },
  { id: 'nature', label: 'Poder sobre a Natureza', color: '#2563eb' },
  { id: 'deliverance', label: 'Libertação Espiritual', color: '#7c3aed' },
  { id: 'resurrection', label: 'Vitória sobre a Morte', color: '#e11d48' }
];

const MIRACLES_DATA = [
  { domain: 'nature', title: 'Água transformada em vinho', place: 'Caná da Galileia', mt: null, mc: null, lc: null, jo: { ch: 2, v: 1, lbl: 'Jo 2:1–11' } },
  { domain: 'nature', title: 'Primeira pesca maravilhosa', place: 'Mar da Galileia', mt: null, mc: null, lc: { ch: 5, v: 1, lbl: 'Lc 5:1–11' }, jo: null },
  { domain: 'nature', title: 'Tempestade acalmada', place: 'Mar da Galileia', mt: { ch: 8, v: 23, lbl: 'Mt 8:23–27' }, mc: { ch: 4, v: 35, lbl: 'Mc 4:35–41' }, lc: { ch: 8, v: 22, lbl: 'Lc 8:22–25' }, jo: null },
  { domain: 'nature', title: 'Multiplicação dos 5 pães e 2 peixes', place: 'Betsaida', mt: { ch: 14, v: 13, lbl: 'Mt 14:13–21' }, mc: { ch: 6, v: 30, lbl: 'Mc 6:30–44' }, lc: { ch: 9, v: 10, lbl: 'Lc 9:10–17' }, jo: { ch: 6, v: 1, lbl: 'Jo 6:1–14' } },
  { domain: 'nature', title: 'Jesus anda sobre as águas', place: 'Mar da Galileia', mt: { ch: 14, v: 22, lbl: 'Mt 14:22–33' }, mc: { ch: 6, v: 45, lbl: 'Mc 6:45–52' }, lc: null, jo: { ch: 6, v: 16, lbl: 'Jo 6:16–21' } },
  { domain: 'nature', title: 'Multiplicação dos 7 pães (4 mil)', place: 'Decápolis', mt: { ch: 15, v: 32, lbl: 'Mt 15:32–39' }, mc: { ch: 8, v: 1, lbl: 'Mc 8:1–9' }, lc: null, jo: null },
  { domain: 'nature', title: 'Moeda na boca do peixe', place: 'Cafarnaum', mt: { ch: 17, v: 24, lbl: 'Mt 17:24–27' }, mc: null, lc: null, jo: null },
  { domain: 'nature', title: 'Figueira seca', place: 'Betânia / Jerusalém', mt: { ch: 21, v: 18, lbl: 'Mt 21:18–22' }, mc: { ch: 11, v: 12, lbl: 'Mc 11:12–14' }, lc: null, jo: null },
  { domain: 'nature', title: 'Pesca de 153 grandes peixes', place: 'Mar de Tiberíades', mt: null, mc: null, lc: null, jo: { ch: 21, v: 1, lbl: 'Jo 21:1–11' } },

  { domain: 'healing', title: 'Filho do oficial do rei', place: 'Caná / Cafarnaum', mt: null, mc: null, lc: null, jo: { ch: 4, v: 46, lbl: 'Jo 4:46–54' } },
  { domain: 'healing', title: 'Sogra de Pedro (febre)', place: 'Cafarnaum', mt: { ch: 8, v: 14, lbl: 'Mt 8:14–15' }, mc: { ch: 1, v: 29, lbl: 'Mc 1:29–31' }, lc: { ch: 4, v: 38, lbl: 'Lc 4:38–39' }, jo: null },
  { domain: 'healing', title: 'Purificação de um leproso', place: 'Galileia', mt: { ch: 8, v: 2, lbl: 'Mt 8:2–4' }, mc: { ch: 1, v: 40, lbl: 'Mc 1:40–45' }, lc: { ch: 5, v: 12, lbl: 'Lc 5:12–16' }, jo: null },
  { domain: 'healing', title: 'Paralítico descido pelo telhado', place: 'Cafarnaum', mt: { ch: 9, v: 2, lbl: 'Mt 9:2–8' }, mc: { ch: 2, v: 1, lbl: 'Mc 2:1–12' }, lc: { ch: 5, v: 17, lbl: 'Lc 5:17–26' }, jo: null },
  { domain: 'healing', title: 'Paralítico no tanque de Betesda', place: 'Jerusalém', mt: null, mc: null, lc: null, jo: { ch: 5, v: 1, lbl: 'Jo 5:1–15' } },
  { domain: 'healing', title: 'Homem da mão ressequida', place: 'Galileia', mt: { ch: 12, v: 9, lbl: 'Mt 12:9–14' }, mc: { ch: 3, v: 1, lbl: 'Mc 3:1–6' }, lc: { ch: 6, v: 6, lbl: 'Lc 6:6–11' }, jo: null },
  { domain: 'healing', title: 'Servo do centurião romano', place: 'Cafarnaum', mt: { ch: 8, v: 5, lbl: 'Mt 8:5–13' }, mc: null, lc: { ch: 7, v: 1, lbl: 'Lc 7:1–10' }, jo: null },
  { domain: 'healing', title: 'Mulher com fluxo de sangue (12 anos)', place: 'Cafarnaum', mt: { ch: 9, v: 20, lbl: 'Mt 9:20–22' }, mc: { ch: 5, v: 25, lbl: 'Mc 5:25–34' }, lc: { ch: 8, v: 43, lbl: 'Lc 8:43–48' }, jo: null },
  { domain: 'healing', title: 'Cego de nascença (tanque de Siloé)', place: 'Jerusalém', mt: null, mc: null, lc: null, jo: { ch: 9, v: 1, lbl: 'Jo 9:1–41' } },
  { domain: 'healing', title: 'Dez leprosos (um volta para agradecer)', place: 'Samaria / Galileia', mt: null, mc: null, lc: { ch: 17, v: 11, lbl: 'Lc 17:11–19' }, jo: null },
  { domain: 'healing', title: 'Cego Bartimeu', place: 'Jericó', mt: { ch: 20, v: 29, lbl: 'Mt 20:29–34' }, mc: { ch: 10, v: 46, lbl: 'Mc 10:46–52' }, lc: { ch: 18, v: 35, lbl: 'Lc 18:35–43' }, jo: null },
  { domain: 'healing', title: 'Orelha de Malco restaurada', place: 'Getsêmani', mt: null, mc: null, lc: { ch: 22, v: 50, lbl: 'Lc 22:50–51' }, jo: null },

  { domain: 'deliverance', title: 'Homem com espírito imundo na sinagoga', place: 'Cafarnaum', mt: null, mc: { ch: 1, v: 23, lbl: 'Mc 1:23–28' }, lc: { ch: 4, v: 33, lbl: 'Lc 4:33–37' }, jo: null },
  { domain: 'deliverance', title: 'Endemoninhado gadareno (Legião)', place: 'Gadara / Gerasa', mt: { ch: 8, v: 28, lbl: 'Mt 8:28–34' }, mc: { ch: 5, v: 1, lbl: 'Mc 5:1–20' }, lc: { ch: 8, v: 26, lbl: 'Lc 8:26–39' }, jo: null },
  { domain: 'deliverance', title: 'Filha da mulher siro-fenícia', place: 'Tiro e Sidom', mt: { ch: 15, v: 21, lbl: 'Mt 15:21–28' }, mc: { ch: 7, v: 24, lbl: 'Mc 7:24–30' }, lc: null, jo: null },
  { domain: 'deliverance', title: 'Menino com espírito mudo (pós-Transfiguração)', place: 'Monte Hermom / Galileia', mt: { ch: 17, v: 14, lbl: 'Mt 17:14–21' }, mc: { ch: 9, v: 14, lbl: 'Mc 9:14–29' }, lc: { ch: 9, v: 37, lbl: 'Lc 9:37–43' }, jo: null },

  { domain: 'resurrection', title: 'Filho da viúva de Naim', place: 'Naim', mt: null, mc: null, lc: { ch: 7, v: 11, lbl: 'Lc 7:11–17' }, jo: null },
  { domain: 'resurrection', title: 'Filha de Jairo', place: 'Cafarnaum', mt: { ch: 9, v: 18, lbl: 'Mt 9:18–26' }, mc: { ch: 5, v: 21, lbl: 'Mc 5:21–43' }, lc: { ch: 8, v: 40, lbl: 'Lc 8:40–56' }, jo: null },
  { domain: 'resurrection', title: 'Lázaro (quatro dias no túmulo)', place: 'Betânia', mt: null, mc: null, lc: null, jo: { ch: 11, v: 1, lbl: 'Jo 11:1–44' } }
];

export function renderMiraclesTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;

  let activeDomain = 'all';

  function render() {
    const filtered = MIRACLES_DATA.filter((m) => activeDomain === 'all' || m.domain === activeDomain);
    const domainMap = new Map(MIRACLE_DOMAINS.map((d) => [d.id, d]));

    const counts = {
      healing: MIRACLES_DATA.filter((m) => m.domain === 'healing').length,
      nature: MIRACLES_DATA.filter((m) => m.domain === 'nature').length,
      deliverance: MIRACLES_DATA.filter((m) => m.domain === 'deliverance').length,
      resurrection: MIRACLES_DATA.filter((m) => m.domain === 'resurrection').length
    };

    containerEl.innerHTML = `
      <div class="vs-kpi-grid">
        <div class="vs-kpi-card"><span class="vs-kpi-label">Curas Físicas</span><span class="vs-kpi-value" style="color:#0d9488;">${counts.healing}</span><span class="vs-kpi-sub">Restauração do corpo</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Sobre a Natureza</span><span class="vs-kpi-value" style="color:#2563eb;">${counts.nature}</span><span class="vs-kpi-sub">Autoridade criadora</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Libertações</span><span class="vs-kpi-value" style="color:#7c3aed;">${counts.deliverance}</span><span class="vs-kpi-sub">Domínio espiritual</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Ressurreições</span><span class="vs-kpi-value" style="color:#e11d48;">${counts.resurrection}</span><span class="vs-kpi-sub">Vitória sobre a morte</span></div>
      </div>

      <section class="vs-card">
        <div class="vs-card-title">Matriz dos Milagres de Jesus (${MIRACLES_DATA.length} registros principais)</div>
        <div class="vs-seg-row">
          ${MIRACLE_DOMAINS.map((d) => `
            <button type="button" class="vs-chip-btn${activeDomain === d.id ? ' is-active' : ''}" data-mir-dom="${d.id}" style="padding:4px 10px;font-size:11.8px;">
              ${escapeHtml(d.label)}
            </button>
          `).join('')}
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Exibindo ${filtered.length} milagre(s)</span>
          <span style="font-size:11.5px;color:var(--text-muted);">toque na referência para abrir no leitor</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(265px,1fr));gap:9px;">
          ${filtered.map((m) => {
            const dom = domainMap.get(m.domain) || MIRACLE_DOMAINS[0];
            const refs = [
              m.mt ? { book: 40, ...m.mt } : null,
              m.mc ? { book: 41, ...m.mc } : null,
              m.lc ? { book: 42, ...m.lc } : null,
              m.jo ? { book: 43, ...m.jo } : null
            ].filter(Boolean);

            return `
              <article style="padding:11px;border-radius:11px;border:1px solid var(--border,rgba(0,0,0,0.11));border-left:4px solid ${dom.color};background:var(--bg-app,#f7f5f0);display:flex;flex-direction:column;gap:5px;">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                  <span style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:${dom.color};">${escapeHtml(dom.label)}</span>
                  <span style="font-size:11px;color:var(--text-muted);">&#128205; ${escapeHtml(m.place)}</span>
                </div>
                <div style="font-size:13.8px;font-weight:800;line-height:1.25;">${escapeHtml(m.title)}</div>
                <div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:auto;padding-top:4px;">
                  ${refs.map((r) => `
                    <button type="button" class="vs-chip-btn is-active" data-mir-jump="${r.book}:${r.ch}:${r.v}" style="padding:3px 8px;font-size:11.2px;">
                      &#128214; ${escapeHtml(r.lbl)}
                    </button>
                  `).join('')}
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-mir-dom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeDomain = btn.getAttribute('data-mir-dom') || 'all';
        render();
      });
    });

    containerEl.querySelectorAll('[data-mir-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-mir-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}
