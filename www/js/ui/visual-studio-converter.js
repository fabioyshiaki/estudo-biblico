import { escapeHtml } from './visual-studio-renderers.js';

const CONVERTER_DATA = {
  length: {
    label: 'Comprimento',
    icon: '&#128207;',
    units: [
      { id: 'finger', name: 'Dedo (Etsba)', factor: 0.0185, modern: '1,85 cm', ref: { book: 24, ch: 52, v: 21, label: 'Jr 52:21' }, note: 'Largura de um dedo (1/4 de palmo menor).' },
      { id: 'handbreadth', name: 'Palmo menor (Tefach)', factor: 0.074, modern: '7,4 cm', ref: { book: 2, ch: 25, v: 25, label: 'Êx 25:25' }, note: 'Largura de 4 dedos juntos.' },
      { id: 'span', name: 'Palmo (Zeret)', factor: 0.222, modern: '22,2 cm', ref: { book: 9, ch: 17, v: 4, label: '1Sm 17:4' }, note: 'Distância do polegar ao mínimo (meio côvado).' },
      { id: 'cubit', name: 'Côvado comum (Ammah)', factor: 0.445, modern: '44,5 cm', ref: { book: 1, ch: 6, v: 15, label: 'Gn 6:15' }, note: 'Do cotovelo à ponta do dedo médio (Arca: 300 côvados ≈ 133,5 m).' },
      { id: 'royal_cubit', name: 'Côvado real / Ezequiel', factor: 0.52, modern: '52 cm', ref: { book: 26, ch: 40, v: 5, label: 'Ez 40:5' }, note: 'Um côvado comum mais um palmo menor.' },
      { id: 'reed', name: 'Cana de medir (Qaneh)', factor: 3.12, modern: '3,12 m', ref: { book: 26, ch: 40, v: 5, label: 'Ez 40:5' }, note: 'Equivalente a 6 côvados reais.' },
      { id: 'fathom', name: 'Braça (Orgyia)', factor: 1.85, modern: '1,85 m', ref: { book: 44, ch: 27, v: 28, label: 'At 27:28' }, note: 'Medida náutica de profundidade (braços abertos).' },
      { id: 'stadia', name: 'Estádio (Stadion)', factor: 185, modern: '185 m', ref: { book: 42, ch: 24, v: 13, label: 'Lc 24:13' }, note: 'Emaús ficava a 60 estádios de Jerusalém (≈ 11,1 km).' },
      { id: 'sabbath_day', name: 'Jornada de sábado', factor: 900, modern: '900 m', ref: { book: 44, ch: 1, v: 12, label: 'At 1:12' }, note: 'Distância máxima permitida no sábado (≈ 2.000 côvados).' },
      { id: 'roman_mile', name: 'Milha romana (Milion)', factor: 1480, modern: '1,48 km', ref: { book: 40, ch: 5, v: 41, label: 'Mt 5:41' }, note: '1.000 passos duplos de um soldado romano (8 estádios).' }
    ],
    formatModern: (meters) => {
      if (meters >= 1000) return `${(meters / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} km (${Math.round(meters).toLocaleString('pt-BR')} m)`;
      if (meters >= 1) return `${meters.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m`;
      return `${(meters * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} cm`;
    }
  },
  weight: {
    label: 'Pesos',
    icon: '&#9878;&#65039;',
    units: [
      { id: 'gerah', name: 'Gera', factor: 0.57, modern: '0,57 g', ref: { book: 2, ch: 30, v: 13, label: 'Êx 30:13' }, note: '1/20 de siclo; menor unidade de peso hebraica.' },
      { id: 'beka', name: 'Beca (Meio siclo)', factor: 5.7, modern: '5,7 g', ref: { book: 2, ch: 38, v: 26, label: 'Êx 38:26' }, note: 'Imposto anual do santuário por homem adulto.' },
      { id: 'shekel', name: 'Siclo (Sheqel)', factor: 11.4, modern: '11,4 g', ref: { book: 1, ch: 23, v: 15, label: 'Gn 23:15' }, note: 'Peso padrão de prata/ouro no Antigo Testamento.' },
      { id: 'mina_ot', name: 'Mina (AT — 50 siclos)', factor: 570, modern: '570 g', ref: { book: 11, ch: 10, v: 17, label: '1Rs 10:17' }, note: 'Equivalente a 50 siclos (ou 60 siclos em Ez 45:12).' },
      { id: 'roman_pound', name: 'Libra romana (Litra)', factor: 327, modern: '327 g', ref: { book: 43, ch: 12, v: 3, label: 'Jo 12:3' }, note: 'Perfume de nardo puro derramado por Maria.' },
      { id: 'talent', name: 'Talento (Kikkar)', factor: 34200, modern: '34,2 kg', ref: { book: 2, ch: 38, v: 24, label: 'Êx 38:24' }, note: '3.000 siclos — maior unidade de peso e valor da Bíblia.' }
    ],
    formatModern: (grams) => {
      if (grams >= 1000000) return `${(grams / 1000000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} toneladas (${Math.round(grams / 1000).toLocaleString('pt-BR')} kg)`;
      if (grams >= 1000) return `${(grams / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} kg`;
      return `${grams.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} g`;
    }
  },
  volume: {
    label: 'Volumes',
    icon: '&#127994;',
    units: [
      { id: 'log', name: 'Logue (Líquido)', factor: 0.31, modern: '310 ml', ref: { book: 3, ch: 14, v: 10, label: 'Lv 14:10' }, note: 'Medida pequena de azeite para ofertas.' },
      { id: 'cab', name: 'Cabo (Seco)', factor: 1.22, modern: '1,22 L', ref: { book: 12, ch: 6, v: 25, label: '2Rs 6:25' }, note: '4 logues.' },
      { id: 'omer', name: 'Ômer (Seco)', factor: 2.2, modern: '2,2 L', ref: { book: 2, ch: 16, v: 16, label: 'Êx 16:16' }, note: 'Porção diária de maná por pessoa no deserto (1/10 de efa).' },
      { id: 'hin', name: 'Him (Líquido)', factor: 3.67, modern: '3,67 L', ref: { book: 2, ch: 29, v: 40, label: 'Êx 29:40' }, note: '12 logues; usado para vinho e azeite nas libações.' },
      { id: 'seah', name: 'Seá / Medida (Seco)', factor: 7.3, modern: '7,3 L', ref: { book: 40, ch: 13, v: 33, label: 'Mt 13:33' }, note: '3 medidas de farinha na parábola do fermento ≈ 22 L.' },
      { id: 'ephah', name: 'Efa / Bato', factor: 22, modern: '22 L', ref: { book: 8, ch: 2, v: 17, label: 'Rt 2:17' }, note: 'Efa (secos) e Bato (líquidos) tinham o mesmo volume.' },
      { id: 'homer', name: 'Hômer / Coro', factor: 220, modern: '220 L', ref: { book: 26, ch: 45, v: 14, label: 'Ez 45:14' }, note: 'Carga de um jumento (10 efas ou 10 batos).' },
      { id: 'metretes', name: 'Metreta / Talha (NT)', factor: 39, modern: '39 L', ref: { book: 43, ch: 2, v: 6, label: 'Jo 2:6' }, note: 'Cada talha em Caná cabia 2 a 3 metretas (≈ 78 a 117 L).' }
    ],
    formatModern: (liters) => {
      if (liters < 1) return `${Math.round(liters * 1000).toLocaleString('pt-BR')} ml`;
      return `${liters.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} litros`;
    }
  },
  money: {
    label: 'Moedas (NT)',
    icon: '&#129689;',
    units: [
      { id: 'lepton', name: 'Lepto (Moedinha da viúva)', factor: 0.0078, modern: '1/128 de denário', ref: { book: 41, ch: 12, v: 42, label: 'Mc 12:42' }, note: 'Menor moeda de bronze em circulação na Judeia.' },
      { id: 'quadrans', name: 'Quadrante', factor: 0.0156, modern: '1/64 de denário', ref: { book: 40, ch: 5, v: 26, label: 'Mt 5:26' }, note: 'Equivalente a 2 leptos.' },
      { id: 'assarion', name: 'Asse / Ceitil', factor: 0.0625, modern: '1/16 de denário', ref: { book: 40, ch: 10, v: 29, label: 'Mt 10:29' }, note: 'Preço de dois pardais.' },
      { id: 'denarius', name: 'Denário / Dracma', factor: 1, modern: '1 dia de trabalho', ref: { book: 40, ch: 20, v: 2, label: 'Mt 20:2' }, note: 'Salário diário padrão de um trabalhador rural ou soldado.' },
      { id: 'didrachma', name: 'Didracma (Meio siclo)', factor: 2, modern: '2 dias de trabalho', ref: { book: 40, ch: 17, v: 24, label: 'Mt 17:24' }, note: 'Imposto anual do Templo.' },
      { id: 'stater', name: 'Estáter (Tetradracma)', factor: 4, modern: '4 dias de trabalho', ref: { book: 40, ch: 17, v: 27, label: 'Mt 17:27' }, note: 'Moeda encontrada na boca do peixe (pagava por Pedro e Jesus).' },
      { id: 'mina_nt', name: 'Mina grega (NT)', factor: 100, modern: '100 dias de trabalho', ref: { book: 42, ch: 19, v: 13, label: 'Lc 19:13' }, note: 'Cerca de 3 a 4 meses de salário.' },
      { id: 'talent_nt', name: 'Talento (NT)', factor: 6000, modern: '6.000 dias (~20 anos)', ref: { book: 40, ch: 18, v: 24, label: 'Mt 18:24' }, note: 'Equivalente a ~20 anos de trabalho assalariado.' }
    ],
    formatModern: (days) => {
      if (days >= 300) {
        const years = days / 300;
        return `${days.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dias de trabalho (≈ ${years.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} anos de salário)`;
      }
      if (days >= 1) return `${days.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} dia(s) de trabalho`;
      const mins = Math.round(days * 12 * 60);
      return `${days.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} de 1 dia (≈ ${mins} min de trabalho)`;
    }
  }
};

const BIBLICAL_HOURS = [
  { bible: '1ª hora', modern: '06:00 – 07:00', period: 'Dia', note: 'Nascer do sol; início da jornada de trabalho (Mt 20:1).' },
  { bible: '3ª hora', modern: '09:00', period: 'Dia', note: 'Sacrifício da manhã, crucificação (Mc 15:25) e Pentecostes (At 2:15).' },
  { bible: '6ª hora', modern: '12:00 (Meio-dia)', period: 'Dia', note: 'Jesus no poço de Sicar (Jo 4:6); trevas na cruz (Mt 27:45).' },
  { bible: '9ª hora', modern: '15:00', period: 'Dia', note: 'Hora da oração e sacrifício da tarde; morte de Jesus (Mc 15:34).' },
  { bible: '11ª hora', modern: '17:00', period: 'Dia', note: 'Última chamada dos trabalhadores na vinha (Mt 20:6).' },
  { bible: '1ª vigília (Tarde)', modern: '18:00 – 21:00', period: 'Noite', note: 'Início do dia judaico ao pôr do sol (Mc 13:35).' },
  { bible: '2ª vigília (Meia-noite)', modern: '21:00 – 00:00', period: 'Noite', note: 'Vigília da meia-noite (Lc 12:38).' },
  { bible: '3ª vigília (Cantar do galo)', modern: '00:00 – 03:00', period: 'Noite', note: 'Negação de Pedro (Mc 14:30).' },
  { bible: '4ª vigília (Manhã)', modern: '03:00 – 06:00', period: 'Noite', note: 'Jesus caminha sobre o mar (Mt 14:25).' }
];

function ensureConverterStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-converter-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-converter-styles';
  style.textContent = `
    .vs-conv-result-box {
      padding: 14px;
      border-radius: 12px;
      border: 1.5px solid var(--accent, #2561a0);
      background: rgba(37, 97, 160, 0.08);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .vs-conv-result-val {
      font-size: 20px;
      font-weight: 900;
      color: var(--accent, #2561a0);
      line-height: 1.2;
    }
    .vs-conv-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 8px;
    }
    .vs-conv-card {
      padding: 10px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .vs-conv-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .vs-conv-ref-btn {
      padding: 2px 7px;
      border-radius: 6px;
      border: 1px solid rgba(37, 97, 160, 0.3);
      background: var(--bg-surface, #ffffff);
      color: var(--accent, #2561a0);
      font-size: 11px;
      font-weight: 800;
      cursor: pointer;
    }
  `;
  document.head.appendChild(style);
}

export function renderConverterTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;
  ensureConverterStyles();

  let activeCat = 'length';
  let activeUnitId = 'cubit';
  let inputQty = 1;

  function render() {
    const isTime = activeCat === 'time';
    const cat = CONVERTER_DATA[activeCat] || CONVERTER_DATA.length;
    const unit = !isTime ? (cat.units.find((u) => u.id === activeUnitId) || cat.units[0]) : null;
    const safeQty = Math.max(0, Number(inputQty) || 0);
    const convertedText = unit ? cat.formatModern(safeQty * unit.factor) : '';

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Conversor de Pesos, Medidas, Moedas e Horários</span>
        </div>
        <div class="vs-seg-row">
          ${Object.entries(CONVERTER_DATA).map(([key, c]) => `
            <button type="button" class="vs-chip-btn${activeCat === key ? ' is-active' : ''}" data-conv-cat="${key}">
              ${c.icon} ${escapeHtml(c.label)}
            </button>
          `).join('')}
          <button type="button" class="vs-chip-btn${isTime ? ' is-active' : ''}" data-conv-cat="time">&#128338; Horários &amp; Vigílias</button>
        </div>

        ${!isTime ? `
          <div class="vs-controls-grid">
            <input type="number" min="0" step="any" class="vs-select vs-select--compact" id="vs-conv-qty" value="${safeQty}" style="max-width:110px;" aria-label="Quantidade" />
            <select class="vs-select" id="vs-conv-unit" aria-label="Unidade bíblica">
              ${cat.units.map((u) => `<option value="${u.id}" ${u.id === unit.id ? 'selected' : ''}>${escapeHtml(u.name)} (${escapeHtml(u.modern)})</option>`).join('')}
            </select>
          </div>

          <div class="vs-conv-result-box">
            <span style="font-size:11.5px;font-weight:700;color:var(--text-muted);">${safeQty.toLocaleString('pt-BR')} × ${escapeHtml(unit.name)} equivale aproximadamente a:</span>
            <span class="vs-conv-result-val">${escapeHtml(convertedText)}</span>
            <span style="font-size:12px;color:var(--text-muted);margin-top:2px;">${escapeHtml(unit.note)}</span>
          </div>
        ` : ''}
      </section>

      <section class="vs-card">
        <div class="vs-card-title">${isTime ? 'Relógio Bíblico (Dia Judaico e Vigílias Romanas)' : `Tabela de Referência — ${escapeHtml(cat.label)}`}</div>
        <div class="vs-conv-grid">
          ${isTime
            ? BIBLICAL_HOURS.map((h) => `
                <div class="vs-conv-card">
                  <div class="vs-conv-card-head">
                    <strong style="font-size:13px;">${escapeHtml(h.bible)}</strong>
                    <span style="font-size:11.5px;font-weight:800;color:var(--accent);">${escapeHtml(h.modern)}</span>
                  </div>
                  <div style="font-size:11.8px;color:var(--text-muted);line-height:1.38;">${escapeHtml(h.note)}</div>
                </div>
              `).join('')
            : cat.units.map((u) => `
                <div class="vs-conv-card">
                  <div class="vs-conv-card-head">
                    <strong style="font-size:13px;">${escapeHtml(u.name)}</strong>
                    <button type="button" class="vs-conv-ref-btn" data-conv-jump="${u.ref.book}:${u.ref.ch}:${u.ref.v}">${escapeHtml(u.ref.label)}</button>
                  </div>
                  <div style="font-size:12.5px;font-weight:800;color:var(--accent);">≈ ${escapeHtml(u.modern)}</div>
                  <div style="font-size:11.8px;color:var(--text-muted);line-height:1.35;">${escapeHtml(u.note)}</div>
                </div>
              `).join('')}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-conv-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCat = btn.getAttribute('data-conv-cat') || 'length';
        if (activeCat !== 'time') {
          activeUnitId = CONVERTER_DATA[activeCat].units[0].id;
          inputQty = 1;
        }
        render();
      });
    });

    containerEl.querySelector('#vs-conv-qty')?.addEventListener('input', (ev) => {
      inputQty = ev.target.value;
      const valEl = containerEl.querySelector('.vs-conv-result-val');
      if (valEl && unit) {
        valEl.textContent = cat.formatModern(Math.max(0, Number(inputQty) || 0) * unit.factor);
      }
    });

    containerEl.querySelector('#vs-conv-unit')?.addEventListener('change', (ev) => {
      activeUnitId = ev.target.value;
      render();
    });

    containerEl.querySelectorAll('[data-conv-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-conv-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}
