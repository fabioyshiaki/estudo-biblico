import { escapeHtml } from './visual-studio-renderers.js';

const PAUL_JOURNEYS = [
  {
    id: 'j1',
    title: '1ª Viagem Missionária',
    years: 'c. 46–48 d.C.',
    companions: 'Barnabé e João Marcos',
    epistles: 'Gálatas (possível datação inicial)',
    color: '#2563eb',
    stops: [
      { city: 'Antioquia da Síria', ref: 'At 13:1–3', book: 44, ch: 13, v: 1, note: 'Igreja local envia Paulo e Barnabé pelo Espírito.' },
      { city: 'Chipre (Salamina e Pafos)', ref: 'At 13:4–12', book: 44, ch: 13, v: 4, note: 'Conversão do procônsul Sérgio Paulo; Saulo passa a ser chamado Paulo.' },
      { city: 'Antioquia da Pisídia', ref: 'At 13:14–52', book: 44, ch: 13, v: 14, note: 'Grande sermão na sinagoga e abertura explícita aos gentios.' },
      { city: 'Icônio, Listra e Derbe', ref: 'At 14:1–23', book: 44, ch: 14, v: 8, note: 'Cura do coxo em Listra, apedrejamento de Paulo e constituição de presbíteros.' }
    ]
  },
  {
    id: 'j2',
    title: '2ª Viagem Missionária',
    years: 'c. 49–52 d.C.',
    companions: 'Silas, Timóteo e Lucas',
    epistles: '1 e 2 Tessalonicenses',
    color: '#0d9488',
    stops: [
      { city: 'Listra e Trôade', ref: 'At 16:1–10', book: 44, ch: 16, v: 9, note: 'Timóteo junta-se à equipe; visão do varão macedônio leva o Evangelho à Europa.' },
      { city: 'Filipos', ref: 'At 16:12–40', book: 44, ch: 16, v: 14, note: 'Conversão de Lídia, prisão de Paulo e Silas e conversão do carcereiro.' },
      { city: 'Tessalônica e Bereia', ref: 'At 17:1–15', book: 44, ch: 17, v: 11, note: 'Bereianos examinam diariamente as Escrituras para conferir a pregação.' },
      { city: 'Atenas (Areópago)', ref: 'At 17:16–34', book: 44, ch: 17, v: 22, note: 'Discurso filosófico sobre o "Deus Desconhecido" diante dos pensadores gregos.' },
      { city: 'Corinto (18 meses)', ref: 'At 18:1–18', book: 44, ch: 18, v: 1, note: 'Encontro com Áquila e Priscila; redação de 1 e 2 Tessalonicenses.' }
    ]
  },
  {
    id: 'j3',
    title: '3ª Viagem Missionária',
    years: 'c. 53–57 d.C.',
    companions: 'Timóteo, Tito, Lucas e delegados',
    epistles: '1 e 2 Coríntios, Romanos',
    color: '#7c3aed',
    stops: [
      { city: 'Éfeso (cerca de 3 anos)', ref: 'At 19:1–41', book: 44, ch: 19, v: 9, note: 'Ensino na escola de Tirano, avivamento na Ásia e tumulto dos ourives de Ártemis.' },
      { city: 'Macedônia e Corinto', ref: 'At 20:1–6', book: 44, ch: 20, v: 1, note: 'Coleta para os santos de Jerusalém; redação da Carta aos Romanos.' },
      { city: 'Trôade e Mileto', ref: 'At 20:7–38', book: 44, ch: 20, v: 17, note: 'Ressurreição de Êutico e comovente discurso de despedida aos presbíteros de Éfeso.' },
      { city: 'Jerusalém', ref: 'At 21:17–36', book: 44, ch: 21, v: 17, note: 'Entrega da oferta e prisão de Paulo no pátio do Templo.' }
    ]
  },
  {
    id: 'j4',
    title: 'Viagem Prisioneiro a Roma',
    years: 'c. 59–62 d.C.',
    companions: 'Lucas e Aristarco',
    epistles: 'Efésios, Filipenses, Colossenses, Filemom',
    color: '#e11d48',
    stops: [
      { city: 'Cesareia Marítima', ref: 'At 24:1–26:32', book: 44, ch: 26, v: 1, note: 'Defesas diante de Félix, Festo e do rei Agripa; apelação a César.' },
      { city: 'Tempestade e Naufrágio em Malta', ref: 'At 27:13–28:10', book: 44, ch: 27, v: 22, note: 'Todos os 276 passageiros são salvos; curas na ilha de Malta.' },
      { city: 'Roma (Prisão Domiciliar)', ref: 'At 28:16–31', book: 44, ch: 28, v: 30, note: 'Dois anos pregando o Reino de Deus sem impedimento e escrevendo as Epístolas da Prisão.' }
    ]
  }
];

export function renderPaulTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;
  let activeId = PAUL_JOURNEYS[0].id;

  function render() {
    const j = PAUL_JOURNEYS.find((x) => x.id === activeId) || PAUL_JOURNEYS[0];

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-title">Viagens Missionárias do Apóstolo Paulo</div>
        <div class="vs-seg-row">
          ${PAUL_JOURNEYS.map((item) => `
            <button type="button" class="vs-chip-btn${item.id === j.id ? ' is-active' : ''}" data-paul-id="${item.id}" style="padding:4px 10px;font-size:11.8px;">
              ${escapeHtml(item.title)}
            </button>
          `).join('')}
        </div>
      </section>

      <div class="vs-kpi-grid">
        <div class="vs-kpi-card"><span class="vs-kpi-label">Período</span><span class="vs-kpi-value" style="font-size:15px;color:${j.color};">${escapeHtml(j.years)}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Companheiros</span><span class="vs-kpi-value" style="font-size:14px;">${escapeHtml(j.companions)}</span></div>
        <div class="vs-kpi-card"><span class="vs-kpi-label">Cartas na Rota</span><span class="vs-kpi-value" style="font-size:14px;">${escapeHtml(j.epistles)}</span></div>
      </div>

      <section class="vs-card">
        <div class="vs-card-title">Roteiro em Atos (${j.stops.length} etapas-chave)</div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${j.stops.map((st, idx) => `
            <div style="padding:10px 12px;border-radius:11px;border:1px solid var(--border,rgba(0,0,0,0.1));border-left:4px solid ${j.color};background:var(--bg-app,#f7f5f0);display:flex;flex-direction:column;gap:4px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <strong style="font-size:13.8px;">${idx + 1}. ${escapeHtml(st.city)}</strong>
                <button type="button" class="vs-chip-btn is-active" data-paul-jump="${st.book}:${st.ch}:${st.v}" style="padding:3px 9px;font-size:11.2px;">&#128214; ${escapeHtml(st.ref)}</button>
              </div>
              <div style="font-size:12.2px;color:var(--text-muted);line-height:1.4;">${escapeHtml(st.note)}</div>
            </div>
          `).join('')}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-paul-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeId = btn.getAttribute('data-paul-id') || PAUL_JOURNEYS[0].id;
        render();
      });
    });

    containerEl.querySelectorAll('[data-paul-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-paul-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}
