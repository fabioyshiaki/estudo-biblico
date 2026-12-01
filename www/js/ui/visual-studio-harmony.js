import { escapeHtml } from './visual-studio-renderers.js';

const HARMONY_PERIODS = [
  { id: 'all', label: 'Todos os períodos' },
  { id: 'birth', label: 'Nascimento e Infância' },
  { id: 'prep', label: 'Preparação e Início' },
  { id: 'galilee', label: 'Ministério na Galileia' },
  { id: 'judea', label: 'Caminho para Jerusalém' },
  { id: 'passion', label: 'Semana da Paixão' },
  { id: 'resurrection', label: 'Ressurreição' }
];

// Referências: { ch, v, label } para Mt (40), Mc (41), Lc (42), Jo (43)
const HARMONY_EVENTS = [
  { period: 'birth', title: 'Prólogo: O Verbo se fez carne', mt: null, mc: null, lc: null, jo: { ch: 1, v: 1, label: '1:1–18' } },
  { period: 'birth', title: 'Genealogia de Jesus', mt: { ch: 1, v: 1, label: '1:1–17' }, mc: null, lc: { ch: 3, v: 23, label: '3:23–38' }, jo: null },
  { period: 'birth', title: 'Anunciação a Maria e nascimento em Belém', mt: { ch: 1, v: 18, label: '1:18–25' }, mc: null, lc: { ch: 2, v: 1, label: '2:1–20' }, jo: null },
  { period: 'birth', title: 'Visita dos magos e fuga para o Egito', mt: { ch: 2, v: 1, label: '2:1–23' }, mc: null, lc: null, jo: null },
  { period: 'birth', title: 'Jesus aos 12 anos no Templo', mt: null, mc: null, lc: { ch: 2, v: 41, label: '2:41–52' }, jo: null },

  { period: 'prep', title: 'Ministério de João Batista', mt: { ch: 3, v: 1, label: '3:1–12' }, mc: { ch: 1, v: 1, label: '1:1–8' }, lc: { ch: 3, v: 1, label: '3:1–18' }, jo: { ch: 1, v: 19, label: '1:19–28' } },
  { period: 'prep', title: 'Batismo de Jesus no Jordão', mt: { ch: 3, v: 13, label: '3:13–17' }, mc: { ch: 1, v: 9, label: '1:9–11' }, lc: { ch: 3, v: 21, label: '3:21–22' }, jo: { ch: 1, v: 29, label: '1:29–34' } },
  { period: 'prep', title: 'Tentação no deserto', mt: { ch: 4, v: 1, label: '4:1–11' }, mc: { ch: 1, v: 12, label: '1:12–13' }, lc: { ch: 4, v: 1, label: '4:1–13' }, jo: null },
  { period: 'prep', title: 'Bodas de Caná (água em vinho)', mt: null, mc: null, lc: null, jo: { ch: 2, v: 1, label: '2:1–11' } },
  { period: 'prep', title: 'Conversa com Nicodemos e a mulher samaritana', mt: null, mc: null, lc: null, jo: { ch: 3, v: 1, label: '3:1–4:42' } },

  { period: 'galilee', title: 'Chamado dos primeiros discípulos', mt: { ch: 4, v: 18, label: '4:18–22' }, mc: { ch: 1, v: 16, label: '1:16–20' }, lc: { ch: 5, v: 1, label: '5:1–11' }, jo: { ch: 1, v: 35, label: '1:35–51' } },
  { period: 'galilee', title: 'Sermão do Monte / Planície', mt: { ch: 5, v: 1, label: '5:1–7:29' }, mc: null, lc: { ch: 6, v: 20, label: '6:20–49' }, jo: null },
  { period: 'galilee', title: 'Parábola do Semeador', mt: { ch: 13, v: 1, label: '13:1–23' }, mc: { ch: 4, v: 1, label: '4:1–20' }, lc: { ch: 8, v: 4, label: '8:4–15' }, jo: null },
  { period: 'galilee', title: 'Jesus acalma a tempestade', mt: { ch: 8, v: 23, label: '8:23–27' }, mc: { ch: 4, v: 35, label: '4:35–41' }, lc: { ch: 8, v: 22, label: '8:22–25' }, jo: null },
  { period: 'galilee', title: 'Multiplicação dos cinco pães e dois peixes', mt: { ch: 14, v: 13, label: '14:13–21' }, mc: { ch: 6, v: 30, label: '6:30–44' }, lc: { ch: 9, v: 10, label: '9:10–17' }, jo: { ch: 6, v: 1, label: '6:1–15' } },
  { period: 'galilee', title: 'Jesus anda sobre as águas', mt: { ch: 14, v: 22, label: '14:22–33' }, mc: { ch: 6, v: 45, label: '6:45–52' }, lc: null, jo: { ch: 6, v: 16, label: '6:16–21' } },
  { period: 'galilee', title: 'Confissão de Pedro em Cesareia de Filipe', mt: { ch: 16, v: 13, label: '16:13–20' }, mc: { ch: 8, v: 27, label: '8:27–30' }, lc: { ch: 9, v: 18, label: '9:18–21' }, jo: { ch: 6, v: 68, label: '6:68–69' } },
  { period: 'galilee', title: 'Transfiguração no monte', mt: { ch: 17, v: 1, label: '17:1–13' }, mc: { ch: 9, v: 2, label: '9:2–13' }, lc: { ch: 9, v: 28, label: '9:28–36' }, jo: null },

  { period: 'judea', title: 'Parábola do Bom Samaritano', mt: null, mc: null, lc: { ch: 10, v: 25, label: '10:25–37' }, jo: null },
  { period: 'judea', title: 'Parábola do Filho Pródigo', mt: null, mc: null, lc: { ch: 15, v: 11, label: '15:11–32' }, jo: null },
  { period: 'judea', title: 'Ressurreição de Lázaro em Betânia', mt: null, mc: null, lc: null, jo: { ch: 11, v: 1, label: '11:1–44' } },
  { period: 'judea', title: 'O jovem rico', mt: { ch: 19, v: 16, label: '19:16–30' }, mc: { ch: 10, v: 17, label: '10:17–31' }, lc: { ch: 18, v: 18, label: '18:18–30' }, jo: null },
  { period: 'judea', title: 'Encontro com Zaqueu em Jericó', mt: null, mc: null, lc: { ch: 19, v: 1, label: '19:1–10' }, jo: null },

  { period: 'passion', title: 'Entrada triunfal em Jerusalém', mt: { ch: 21, v: 1, label: '21:1–11' }, mc: { ch: 11, v: 1, label: '11:1–11' }, lc: { ch: 19, v: 28, label: '19:28–40' }, jo: { ch: 12, v: 12, label: '12:12–19' } },
  { period: 'passion', title: 'Purificação do Templo', mt: { ch: 21, v: 12, label: '21:12–17' }, mc: { ch: 11, v: 15, label: '11:15–19' }, lc: { ch: 19, v: 45, label: '19:45–48' }, jo: { ch: 2, v: 13, label: '2:13–22' } },
  { period: 'passion', title: 'Última Ceia / Lava-pés', mt: { ch: 26, v: 17, label: '26:17–30' }, mc: { ch: 14, v: 12, label: '14:12–26' }, lc: { ch: 22, v: 7, label: '22:7–23' }, jo: { ch: 13, v: 1, label: '13:1–30' } },
  { period: 'passion', title: 'Agonia no Getsêmani e prisão', mt: { ch: 26, v: 36, label: '26:36–56' }, mc: { ch: 14, v: 32, label: '14:32–52' }, lc: { ch: 22, v: 39, label: '22:39–53' }, jo: { ch: 18, v: 1, label: '18:1–12' } },
  { period: 'passion', title: 'Julgamento diante de Pilatos', mt: { ch: 27, v: 11, label: '27:11–26' }, mc: { ch: 15, v: 1, label: '15:1–15' }, lc: { ch: 23, v: 1, label: '23:1–25' }, jo: { ch: 18, v: 28, label: '18:28–19:16' } },
  { period: 'passion', title: 'Crucificação e morte no Gólgota', mt: { ch: 27, v: 32, label: '27:32–56' }, mc: { ch: 15, v: 21, label: '15:21–41' }, lc: { ch: 23, v: 26, label: '23:26–49' }, jo: { ch: 19, v: 17, label: '19:17–37' } },
  { period: 'passion', title: 'Sepultamento no túmulo de José de Arimateia', mt: { ch: 27, v: 57, label: '27:57–61' }, mc: { ch: 15, v: 42, label: '15:42–47' }, lc: { ch: 23, v: 50, label: '23:50–56' }, jo: { ch: 19, v: 38, label: '19:38–42' } },

  { period: 'resurrection', title: 'Túmulo vazio e anúncio da ressurreição', mt: { ch: 28, v: 1, label: '28:1–10' }, mc: { ch: 16, v: 1, label: '16:1–8' }, lc: { ch: 24, v: 1, label: '24:1–12' }, jo: { ch: 20, v: 1, label: '20:1–18' } },
  { period: 'resurrection', title: 'Caminho de Emaús', mt: null, mc: { ch: 16, v: 12, label: '16:12–13' }, lc: { ch: 24, v: 13, label: '24:13–35' }, jo: null },
  { period: 'resurrection', title: 'Grande Comissão / Restauração de Pedro', mt: { ch: 28, v: 16, label: '28:16–20' }, mc: { ch: 16, v: 15, label: '16:15–18' }, lc: { ch: 24, v: 44, label: '24:44–49' }, jo: { ch: 21, v: 1, label: '21:1–25' } }
];

function getCoverageType(ev) {
  const cnt = [ev.mt, ev.mc, ev.lc, ev.jo].filter(Boolean).length;
  if (cnt === 4) return { id: 'all4', label: '4 Evangelhos', color: '#059669' };
  if (cnt === 1) return { id: 'unique', label: 'Exclusivo', color: '#e11d48' };
  if (ev.mt && ev.mc && ev.lc && !ev.jo) return { id: 'synoptic', label: 'Sinóticos', color: '#2563eb' };
  return { id: 'partial', label: `${cnt} Evangelhos`, color: '#d97706' };
}

function ensureHarmonyStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-harmony-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-harmony-styles';
  style.textContent = `
    .vs-harm-table-wrap {
      width: 100%;
      overflow-x: auto;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
    }
    .vs-harm-table {
      width: 100%;
      min-width: 580px;
      border-collapse: collapse;
      font-size: 12.2px;
    }
    .vs-harm-table th {
      padding: 8px 8px;
      background: var(--bg-app, #f7f5f0);
      color: var(--text-muted, #626d7a);
      font-size: 11px;
      text-transform: uppercase;
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      text-align: left;
    }
    .vs-harm-table td {
      padding: 7px 8px;
      border-bottom: 1px solid var(--border, rgba(0, 0, 0, 0.07));
      vertical-align: middle;
    }
    .vs-harm-ref {
      display: inline-block;
      padding: 3px 7px;
      border-radius: 6px;
      border: 1px solid rgba(37, 97, 160, 0.3);
      background: var(--bg-app, #f7f5f0);
      color: var(--accent, #2561a0);
      font-size: 11.5px;
      font-weight: 800;
      cursor: pointer;
      white-space: nowrap;
    }
    .vs-harm-empty {
      color: var(--text-muted, #94a3b8);
      opacity: 0.45;
      font-size: 12px;
    }
    .vs-harm-tag {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 999px;
      font-size: 10px;
      font-weight: 700;
      color: #ffffff;
      margin-top: 3px;
    }
  `;
  document.head.appendChild(style);
}

export function renderHarmonyTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;
  ensureHarmonyStyles();

  let activePeriod = 'all';
  let activeCoverage = 'all'; // 'all' | 'all4' | 'synoptic' | 'unique'

  function render() {
    const filtered = HARMONY_EVENTS.filter((ev) => {
      if (activePeriod !== 'all' && ev.period !== activePeriod) return false;
      if (activeCoverage !== 'all' && getCoverageType(ev).id !== activeCoverage) return false;
      return true;
    });

    const countAll4 = HARMONY_EVENTS.filter((e) => getCoverageType(e).id === 'all4').length;
    const countSyn = HARMONY_EVENTS.filter((e) => getCoverageType(e).id === 'synoptic').length;
    const countUniq = HARMONY_EVENTS.filter((e) => getCoverageType(e).id === 'unique').length;

    const cellHtml = (bookNum, ref) => ref
      ? `<button type="button" class="vs-harm-ref" data-harm-jump="${bookNum}:${ref.ch}:${ref.v}">${escapeHtml(ref.label)}</button>`
      : '<span class="vs-harm-empty">—</span>';

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-title">Harmonia Sinótica Visual (4 Evangelhos)</div>
        <div class="vs-controls-grid">
          <select class="vs-select" id="vs-harm-period" aria-label="Filtrar por período">
            ${HARMONY_PERIODS.map((p) => `<option value="${p.id}" ${p.id === activePeriod ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')}
          </select>
        </div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${activeCoverage === 'all' ? ' is-active' : ''}" data-harm-cov="all">Todos (${HARMONY_EVENTS.length})</button>
          <button type="button" class="vs-chip-btn${activeCoverage === 'all4' ? ' is-active' : ''}" data-harm-cov="all4">Nos 4 Evangelhos (${countAll4})</button>
          <button type="button" class="vs-chip-btn${activeCoverage === 'synoptic' ? ' is-active' : ''}" data-harm-cov="synoptic">Só Sinóticos (${countSyn})</button>
          <button type="button" class="vs-chip-btn${activeCoverage === 'unique' ? ' is-active' : ''}" data-harm-cov="unique">Exclusivos (${countUniq})</button>
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Matriz Comparativa (${filtered.length} evento(s))</span>
          <span style="font-size:11.5px;color:var(--text-muted);">toque em qualquer referência para abrir no leitor</span>
        </div>
        <div class="vs-harm-table-wrap">
          <table class="vs-harm-table">
            <thead>
              <tr>
                <th>Evento / Perícope</th>
                <th>Mateus</th>
                <th>Marcos</th>
                <th>Lucas</th>
                <th>João</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.map((ev) => {
                const cov = getCoverageType(ev);
                return `
                  <tr>
                    <td>
                      <div style="font-weight:700;">${escapeHtml(ev.title)}</div>
                      <span class="vs-harm-tag" style="background:${cov.color};">${escapeHtml(cov.label)}</span>
                    </td>
                    <td>${cellHtml(40, ev.mt)}</td>
                    <td>${cellHtml(41, ev.mc)}</td>
                    <td>${cellHtml(42, ev.lc)}</td>
                    <td>${cellHtml(43, ev.jo)}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;

    containerEl.querySelector('#vs-harm-period')?.addEventListener('change', (ev) => {
      activePeriod = ev.target.value || 'all';
      render();
    });

    containerEl.querySelectorAll('[data-harm-cov]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCoverage = btn.getAttribute('data-harm-cov') || 'all';
        render();
      });
    });

    containerEl.querySelectorAll('[data-harm-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-harm-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}
