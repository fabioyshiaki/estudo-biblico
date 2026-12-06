import { escapeHtml } from './visual-studio-renderers.js';
import { renderInlinePassageBox } from './inline-passage-preview.js';

const CONVERTER_DATA = {
  length: {
    label: 'Comprimento',
    units: [
      { id: 'finger', name: 'Dedo (Etsba)', factor: 0.0185, modern: '1,85 cm', ref: { book: 24, ch: 52, v: 21, label: 'Jr 52:21' }, note: 'Largura de um dedo (1/4 de palmo menor).' },
      { id: 'handbreadth', name: 'Palmo menor (Tefach)', factor: 0.074, modern: '7,4 cm', ref: { book: 2, ch: 25, v: 25, label: 'Êx 25:25' }, note: 'Largura de 4 dedos juntos.' },
      { id: 'span', name: 'Palmo (Zeret)', factor: 0.222, modern: '22,2 cm', ref: { book: 9, ch: 17, v: 4, label: '1Sm 17:4' }, note: 'Distância do polegar ao mínimo (meio côvado).' },
      { id: 'short_cubit', name: 'Côvado curto (Gomed)', factor: 0.38, modern: '38 cm', ref: { book: 7, ch: 3, v: 16, label: 'Jz 3:16' }, note: 'Do cotovelo aos nós dos dedos (punho fechado); tamanho da espada de Eúde.' },
      { id: 'cubit', name: 'Côvado comum (Ammah)', factor: 0.445, modern: '44,5 cm', ref: { book: 1, ch: 6, v: 15, label: 'Gn 6:15' }, note: 'Do cotovelo à ponta do dedo médio (Arca: 300 côvados ≈ 133,5 m).' },
      { id: 'royal_cubit', name: 'Côvado real / Ezequiel', factor: 0.52, modern: '52 cm', ref: { book: 26, ch: 40, v: 5, label: 'Ez 40:5' }, note: 'Um côvado comum mais um palmo menor (7 palmos menores).' },
      { id: 'fathom', name: 'Braça (Orgyia)', factor: 1.85, modern: '1,85 m', ref: { book: 44, ch: 27, v: 28, label: 'At 27:28' }, note: 'Medida náutica de profundidade (braços abertos).' },
      { id: 'reed', name: 'Cana de medir (Qaneh)', factor: 3.12, modern: '3,12 m', ref: { book: 26, ch: 40, v: 5, label: 'Ez 40:5' }, note: 'Equivalente a 6 côvados reais.' },
      { id: 'stone_throw', name: 'Tiro de pedra', factor: 40, modern: '≈ 35–45 m', ref: { book: 42, ch: 22, v: 41, label: 'Lc 22:41' }, note: 'Distância informal equivalente ao arremesso manual de uma pedra.' },
      { id: 'bowshot', name: 'Tiro de arco / flecha', factor: 150, modern: '≈ 150 m', ref: { book: 1, ch: 21, v: 16, label: 'Gn 21:16' }, note: 'Distância que Agar ficou de Ismael no deserto.' },
      { id: 'stadia', name: 'Estádio (Stadion)', factor: 185, modern: '185 m', ref: { book: 42, ch: 24, v: 13, label: 'Lc 24:13' }, note: 'Emaús ficava a 60 estádios de Jerusalém (≈ 11,1 km).' },
      { id: 'sabbath_day', name: 'Jornada de sábado', factor: 900, modern: '900 m', ref: { book: 44, ch: 1, v: 12, label: 'At 1:12' }, note: 'Distância máxima permitida no sábado (≈ 2.000 côvados).' },
      { id: 'roman_mile', name: 'Milha romana (Milion)', factor: 1480, modern: '1,48 km', ref: { book: 40, ch: 5, v: 41, label: 'Mt 5:41' }, note: '1.000 passos duplos de um soldado romano (8 estádios).' },
      { id: 'day_journey', name: 'Jornada de 1 dia', factor: 30000, modern: '≈ 30 km', ref: { book: 42, ch: 2, v: 44, label: 'Lc 2:44' }, note: 'Caminhada média diária de uma caravana ou viajante a pé (Nm 11:31).' }
    ],
    formatModern: (meters) => {
      if (meters >= 1000) return `${(meters / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} km (${Math.round(meters).toLocaleString('pt-BR')} m)`;
      if (meters >= 1) return `${meters.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m`;
      return `${(meters * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} cm`;
    }
  },
  area: {
    label: 'Área',
    units: [
      { id: 'yoke_acre', name: 'Jeira / Jugada de bois (Tsemed)', factor: 2500, modern: '≈ 2.500 m² (0,25 ha)', ref: { book: 23, ch: 5, v: 10, label: 'Is 5:10' }, note: 'Área de terra arada por uma junta de bois em um dia (1Sm 14:14).' },
      { id: 'homer_seed', name: 'Terra de 1 hômer de cevada', factor: 22000, modern: '≈ 22.000 m² (2,2 ha)', ref: { book: 3, ch: 27, v: 16, label: 'Lv 27:16' }, note: 'Medida agrária avaliada pela quantidade de semente necessária para semeá-la.' }
    ],
    formatModern: (sqm) => {
      if (sqm >= 10000) return `${(sqm / 10000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} hectares (${Math.round(sqm).toLocaleString('pt-BR')} m²)`;
      return `${Math.round(sqm).toLocaleString('pt-BR')} m²`;
    }
  },
  weight: {
    label: 'Pesos',
    units: [
      { id: 'gerah', name: 'Gera', factor: 0.57, modern: '0,57 g', ref: { book: 2, ch: 30, v: 13, label: 'Êx 30:13' }, note: '1/20 de siclo; menor unidade de peso hebraica.' },
      { id: 'beka', name: 'Beca (Meio siclo)', factor: 5.7, modern: '5,7 g', ref: { book: 2, ch: 38, v: 26, label: 'Êx 38:26' }, note: 'Imposto anual do santuário por homem adulto.' },
      { id: 'pim', name: 'Pim (2/3 de siclo)', factor: 7.6, modern: '7,6 g', ref: { book: 9, ch: 13, v: 21, label: '1Sm 13:21' }, note: 'Preço cobrado pelos filisteus para afiar ferramentas agrícolas de Israel.' },
      { id: 'shekel', name: 'Siclo (Sheqel)', factor: 11.4, modern: '11,4 g', ref: { book: 1, ch: 23, v: 15, label: 'Gn 23:15' }, note: 'Peso padrão de prata/ouro no Antigo Testamento.' },
      { id: 'roman_pound', name: 'Libra romana (Litra)', factor: 327, modern: '327 g', ref: { book: 43, ch: 12, v: 3, label: 'Jo 12:3' }, note: 'Perfume de nardo puro derramado por Maria (também Jo 19:39).' },
      { id: 'mina_ot', name: 'Mina (AT — 50 siclos)', factor: 570, modern: '570 g', ref: { book: 11, ch: 10, v: 17, label: '1Rs 10:17' }, note: 'Equivalente a 50 siclos (ou 60 siclos ≈ 684 g em Ez 45:12).' },
      { id: 'talent', name: 'Talento (Kikkar)', factor: 34200, modern: '34,2 kg', ref: { book: 2, ch: 38, v: 24, label: 'Êx 38:24' }, note: '3.000 siclos — maior unidade de peso da Bíblia (Ap 16:21 cita pedras de 1 talento).' }
    ],
    formatModern: (grams) => {
      if (grams >= 1000000) return `${(grams / 1000000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} toneladas (${Math.round(grams / 1000).toLocaleString('pt-BR')} kg)`;
      if (grams >= 1000) return `${(grams / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} kg`;
      return `${grams.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} g`;
    }
  },
  volume: {
    label: 'Volumes',
    units: [
      { id: 'log', name: 'Logue (Líquido)', factor: 0.31, modern: '310 ml', ref: { book: 3, ch: 14, v: 10, label: 'Lv 14:10' }, note: 'Medida pequena de azeite para ofertas.' },
      { id: 'choinix', name: 'Quênice / Medida (NT — Seco)', factor: 1.08, modern: '1,08 L', ref: { book: 66, ch: 6, v: 6, label: 'Ap 6:6' }, note: 'Porção diária de trigo para um adulto (no 3º selo, custa 1 denário).' },
      { id: 'cab', name: 'Cabo (Seco)', factor: 1.22, modern: '1,22 L', ref: { book: 12, ch: 6, v: 25, label: '2Rs 6:25' }, note: '4 logues; citado no cerco de Samaria.' },
      { id: 'omer', name: 'Ômer / Dízima (Seco)', factor: 2.2, modern: '2,2 L', ref: { book: 2, ch: 16, v: 16, label: 'Êx 16:16' }, note: 'Porção diária de maná por pessoa no deserto (1/10 de efa).' },
      { id: 'hin', name: 'Him (Líquido)', factor: 3.67, modern: '3,67 L', ref: { book: 2, ch: 29, v: 40, label: 'Êx 29:40' }, note: '12 logues; usado para vinho e azeite nas libações.' },
      { id: 'seah', name: 'Seá / Medida (Seco)', factor: 7.3, modern: '7,3 L', ref: { book: 40, ch: 13, v: 33, label: 'Mt 13:33' }, note: '3 medidas de farinha na parábola do fermento ≈ 22 L (1/3 de efa).' },
      { id: 'modius', name: 'Alqueire (Modios — NT)', factor: 8.75, modern: '8,75 L', ref: { book: 40, ch: 5, v: 15, label: 'Mt 5:15' }, note: 'Vasilha de madeira usada para medir grãos ("não se acende candeia debaixo do alqueire").' },
      { id: 'ephah', name: 'Efa (Seco) / Bato (Líquido)', factor: 22, modern: '22 L', ref: { book: 8, ch: 2, v: 17, label: 'Rt 2:17' }, note: 'Efa (secos) e Bato (líquidos, Lc 16:6) tinham o mesmo volume.' },
      { id: 'metretes', name: 'Metreta / Talha (NT — Líquido)', factor: 39, modern: '39 L', ref: { book: 43, ch: 2, v: 6, label: 'Jo 2:6' }, note: 'Cada talha em Caná cabia 2 a 3 metretas (≈ 78 a 117 L).' },
      { id: 'lethech', name: 'Letec (Meio hômer — Seco)', factor: 110, modern: '110 L', ref: { book: 28, ch: 3, v: 2, label: 'Os 3:2' }, note: 'Equivalente a 5 efas; parte do preço pago por Oseias para resgatar Gômer.' },
      { id: 'homer', name: 'Hômer / Coro', factor: 220, modern: '220 L', ref: { book: 26, ch: 45, v: 14, label: 'Ez 45:14' }, note: 'Carga de um jumento (10 efas ou 10 batos; citado como "coros" em Lc 16:7).' }
    ],
    formatModern: (liters) => {
      if (liters < 1) return `${Math.round(liters * 1000).toLocaleString('pt-BR')} ml`;
      return `${liters.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} litros`;
    }
  },
  money: {
    label: 'Moedas',
    units: [
      { id: 'lepton', name: 'Lepto (Moedinha da viúva)', factor: 0.0078, modern: '1/128 de denário', ref: { book: 41, ch: 12, v: 42, label: 'Mc 12:42' }, note: 'Menor moeda de bronze em circulação na Judeia.' },
      { id: 'quadrans', name: 'Quadrante', factor: 0.0156, modern: '1/64 de denário', ref: { book: 40, ch: 5, v: 26, label: 'Mt 5:26' }, note: 'Equivalente a 2 leptos.' },
      { id: 'assarion', name: 'Asse / Ceitil', factor: 0.0625, modern: '1/16 de denário', ref: { book: 40, ch: 10, v: 29, label: 'Mt 10:29' }, note: 'Preço de dois pardais.' },
      { id: 'denarius', name: 'Denário / Dracma', factor: 1, modern: '1 dia de trabalho', ref: { book: 40, ch: 20, v: 2, label: 'Mt 20:2' }, note: 'Salário diário padrão de um trabalhador rural ou soldado.' },
      { id: 'didrachma', name: 'Didracma (Meio siclo)', factor: 2, modern: '2 dias de trabalho', ref: { book: 40, ch: 17, v: 24, label: 'Mt 17:24' }, note: 'Imposto anual do Templo por judeu adulto.' },
      { id: 'stater', name: 'Estáter / Siclo de prata (Tetradracma)', factor: 4, modern: '4 dias de trabalho', ref: { book: 40, ch: 17, v: 27, label: 'Mt 17:27' }, note: 'Moeda na boca do peixe; 30 moedas de Judas (Mt 26:15) ≈ 120 dias de salário.' },
      { id: 'daric', name: 'Darico de ouro persa (AT)', factor: 20, modern: '≈ 20 dias (8,4 g ouro)', ref: { book: 15, ch: 2, v: 69, label: 'Ed 2:69' }, note: 'Moeda de ouro persa mencionada em Esdras, Neemias e 1Cr 29:7.' },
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
  { bible: '1ª hora', modern: '06:00 – 07:00', period: 'Dia (AT/NT)', ref: { book: 40, ch: 20, v: 1, label: 'Mt 20:1' }, note: 'Nascer do sol; início da jornada de trabalho.' },
  { bible: '3ª hora', modern: '09:00', period: 'Dia (AT/NT)', ref: { book: 41, ch: 15, v: 25, label: 'Mc 15:25' }, note: 'Sacrifício da manhã, crucificação e Pentecostes (At 2:15).' },
  { bible: '6ª hora', modern: '12:00 (Meio-dia)', period: 'Dia (AT/NT)', ref: { book: 43, ch: 4, v: 6, label: 'Jo 4:6' }, note: 'Jesus no poço de Sicar; trevas sobre a terra na cruz (Mt 27:45).' },
  { bible: '9ª hora', modern: '15:00', period: 'Dia (AT/NT)', ref: { book: 41, ch: 15, v: 34, label: 'Mc 15:34' }, note: 'Hora da oração e sacrifício da tarde; morte de Jesus.' },
  { bible: '11ª hora', modern: '17:00', period: 'Dia (AT/NT)', ref: { book: 40, ch: 20, v: 6, label: 'Mt 20:6' }, note: 'Última chamada dos trabalhadores na vinha.' },
  { bible: '1ª vigília hebraica (AT)', modern: '18:00 – 22:00', period: 'Noite (AT — 3 vigílias)', ref: { book: 25, ch: 2, v: 19, label: 'Lm 2:19' }, note: 'Princípio das vigílias da noite no Antigo Testamento.' },
  { bible: 'Vigília média (AT)', modern: '22:00 – 02:00', period: 'Noite (AT — 3 vigílias)', ref: { book: 7, ch: 7, v: 19, label: 'Jz 7:19' }, note: 'Ataque noturno de Gideão contra os midianitas.' },
  { bible: 'Vigília da manhã (AT)', modern: '02:00 – 06:00', period: 'Noite (AT — 3 vigílias)', ref: { book: 2, ch: 14, v: 24, label: 'Êx 14:24' }, note: 'O Senhor olhou para o exército egípcio no Mar Vermelho.' },
  { bible: '1ª vigília romana (Tarde)', modern: '18:00 – 21:00', period: 'Noite (NT — 4 vigílias)', ref: { book: 41, ch: 13, v: 35, label: 'Mc 13:35' }, note: 'Início do dia judaico ao pôr do sol.' },
  { bible: '2ª vigília romana (Meia-noite)', modern: '21:00 – 00:00', period: 'Noite (NT — 4 vigílias)', ref: { book: 42, ch: 12, v: 38, label: 'Lc 12:38' }, note: 'Vigília da meia-noite.' },
  { bible: '3ª vigília romana (Cantar do galo)', modern: '00:00 – 03:00', period: 'Noite (NT — 4 vigílias)', ref: { book: 41, ch: 14, v: 30, label: 'Mc 14:30' }, note: 'Negação de Pedro no pátio do sumo sacerdote.' },
  { bible: '4ª vigília romana (Manhã)', modern: '03:00 – 06:00', period: 'Noite (NT — 4 vigílias)', ref: { book: 40, ch: 14, v: 25, label: 'Mt 14:25' }, note: 'Jesus caminha sobre o mar da Galileia.' }
];

function ensureConverterStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-converter-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-converter-styles';
  style.textContent = `
    .vs-conv-result-box {
      padding: 14px;
      border-radius: 10px;
      border: 1.5px solid var(--accent, #274c77);
      background: var(--accent-soft, rgba(39, 76, 119, 0.1));
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .vs-conv-result-val {
      font-size: 20px;
      font-weight: 800;
      color: var(--accent, #274c77);
      line-height: 1.25;
    }
    .vs-conv-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(235px, 1fr));
      gap: 9px;
    }
    .vs-conv-card {
      padding: 12px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg-app);
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .vs-conv-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
  `;
  document.head.appendChild(style);
}

export function renderConverterTab(containerEl, {
  onNavigateVerse = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null
} = {}) {
  if (!containerEl) return () => {};
  ensureConverterStyles();

  let activeCat = 'length';
  let activeUnitId = 'cubit';
  let inputQty = 1;
  let activeRefKey = '';
  let destroyed = false;

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function getActiveCatAndUnit() {
    const isTime = activeCat === 'time';
    const cat = CONVERTER_DATA[activeCat] || CONVERTER_DATA.length;
    const unit = !isTime ? (cat.units.find((u) => u.id === activeUnitId) || cat.units[0]) : null;
    return { isTime, cat, unit };
  }

  function buildCategoryChipsHtml() {
    const isTime = activeCat === 'time';
    return `
      <div class="vs-seg-row">
        ${Object.entries(CONVERTER_DATA).map(([key, c]) => `
          <button type="button" class="vs-chip-btn${activeCat === key ? ' is-active' : ''}" data-conv-cat="${key}">
            ${escapeHtml(c.label)}
          </button>
        `).join('')}
        <button type="button" class="vs-chip-btn${isTime ? ' is-active' : ''}" data-conv-cat="time">Horários &amp; Vigílias</button>
      </div>
    `;
  }

  function buildTopControlsHtml() {
    const { isTime, cat, unit } = getActiveCatAndUnit();
    return `
      <section class="vs-card">
        <div class="vs-card-title">Categoria de Medidas Bíblicas</div>
        ${buildCategoryChipsHtml()}
        ${!isTime && unit ? `
          <div class="vs-card-title" style="margin-top:6px;">Unidade na Calculadora</div>
          <div class="vs-controls-grid">
            <select class="vs-select" id="vs-conv-top-unit" aria-label="Unidade bíblica">
              ${cat.units.map((u) => `<option value="${u.id}" ${u.id === unit.id ? 'selected' : ''}>${escapeHtml(u.name)} (${escapeHtml(u.modern)})</option>`).join('')}
            </select>
          </div>
        ` : ''}
      </section>
    `;
  }

  function bindTopControls(scopeRoot) {
    if (!scopeRoot) return;
    scopeRoot.querySelectorAll('[data-conv-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCat = btn.getAttribute('data-conv-cat') || 'length';
        activeRefKey = '';
        if (activeCat !== 'time') {
          activeUnitId = CONVERTER_DATA[activeCat].units[0].id;
          inputQty = 1;
        }
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelector('#vs-conv-top-unit')?.addEventListener('change', (ev) => {
      activeUnitId = ev.target.value;
      notifyTopControls(false);
      render();
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const { isTime, cat, unit } = getActiveCatAndUnit();
        if (isTime) return 'Horários & Vigílias';
        const shortUnit = unit ? unit.name.split(' (')[0] : '';
        return shortUnit ? `${cat.label} • ${shortUnit}` : cat.label;
      },
      hasDot: () => Boolean(activeCat !== 'length' || activeUnitId !== 'cubit'),
      buildHtml: buildTopControlsHtml,
      bind: bindTopControls
    });
  }

  function openInlineConverterRef({ key, title, subtitle, refLbl }) {
    const host = containerEl.querySelector('#vs-conv-inline-host');
    if (!host) return;
    if (!refLbl) {
      activeRefKey = '';
      host.innerHTML = '';
      return;
    }

    activeRefKey = key;
    containerEl.querySelectorAll('[data-conv-ref-key]').forEach((b) => {
      b.classList.toggle('is-active', b.getAttribute('data-conv-ref-key') === activeRefKey);
    });

    renderInlinePassageBox(host, {
      title,
      subtitle,
      refs: refLbl,
      onNavigateVerse,
      onClose: () => {
        activeRefKey = '';
        containerEl.querySelectorAll('[data-conv-ref-key]').forEach((b) => b.classList.remove('is-active'));
      }
    });

    window.requestAnimationFrame(() => {
      host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function render() {
    if (destroyed || !containerEl) return;

    const { isTime, cat, unit } = getActiveCatAndUnit();
    const safeQty = Math.max(0, Number(inputQty) || 0);
    const convertedText = unit ? cat.formatModern(safeQty * unit.factor) : '';

    const calculatorSectionHtml = (!docked || !isTime)
      ? `
        <section class="vs-card">
          <div class="vs-card-head">
            <span class="vs-card-title">${docked ? `Calculadora — ${escapeHtml(cat.label)}` : 'Conversor de Pesos, Medidas, Área, Moedas e Horários'}</span>
          </div>
          ${docked ? '' : buildCategoryChipsHtml()}

          ${!isTime && unit ? `
            <div class="vs-controls-grid">
              <input type="number" min="0" step="any" class="vs-select vs-select--compact" id="vs-conv-qty" value="${safeQty}" style="max-width:120px;" aria-label="Quantidade" />
              <select class="vs-select" id="vs-conv-unit" aria-label="Unidade bíblica">
                ${cat.units.map((u) => `<option value="${u.id}" ${u.id === unit.id ? 'selected' : ''}>${escapeHtml(u.name)} (${escapeHtml(u.modern)})</option>`).join('')}
              </select>
            </div>

            <div class="vs-conv-result-box">
              <span id="vs-conv-result-desc" style="font-size:13px;font-weight:600;color:var(--text-muted);">${safeQty.toLocaleString('pt-BR')} × ${escapeHtml(unit.name)} equivale aproximadamente a:</span>
              <span class="vs-conv-result-val">${escapeHtml(convertedText)}</span>
              <span style="font-size:13.5px;color:var(--text-muted);margin-top:2px;">${escapeHtml(unit.note)}</span>
            </div>
          ` : ''}
        </section>
      `
      : '';

    containerEl.innerHTML = `
      ${calculatorSectionHtml}

      <div id="vs-conv-inline-host"></div>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">${isTime ? 'Relógio Bíblico (Horas do Dia, Vigílias Hebraicas do AT e Romanas do NT)' : `Tabela de Referência — ${escapeHtml(cat.label)} (${cat.units.length})`}</span>
          <span style="color:var(--text-muted);">toque na referência para ler aqui</span>
        </div>
        <div class="vs-conv-grid">
          ${isTime
            ? BIBLICAL_HOURS.map((h, idx) => {
                const key = `time:${idx}:${h.ref.label}`;
                return `
                  <article class="vs-conv-card">
                    <div class="vs-conv-card-head">
                      <strong>${escapeHtml(h.bible)}</strong>
                      <button
                        type="button"
                        class="app-open-ref-btn${activeRefKey === key ? ' is-active' : ''}"
                        data-conv-ref-key="${escapeHtml(key)}"
                        data-conv-title="${escapeHtml(h.bible)}"
                        data-conv-sub="${escapeHtml(`${h.modern} • ${h.period}`)}"
                        data-conv-ref-lbl="${escapeHtml(h.ref.label)}"
                      >${escapeHtml(h.ref.label)}</button>
                    </div>
                    <div style="font-weight:700;color:var(--accent);">${escapeHtml(h.modern)} <span style="font-weight:500;color:var(--text-muted);">• ${escapeHtml(h.period)}</span></div>
                    <div style="color:var(--text-muted);">${escapeHtml(h.note)}</div>
                  </article>
                `;
              }).join('')
            : cat.units.map((u, idx) => {
                const key = `${activeCat}:${idx}:${u.ref.label}`;
                return `
                  <article class="vs-conv-card">
                    <div class="vs-conv-card-head">
                      <strong>${escapeHtml(u.name)}</strong>
                      <button
                        type="button"
                        class="app-open-ref-btn${activeRefKey === key ? ' is-active' : ''}"
                        data-conv-ref-key="${escapeHtml(key)}"
                        data-conv-title="${escapeHtml(u.name)}"
                        data-conv-sub="${escapeHtml(`≈ ${u.modern}`)}"
                        data-conv-ref-lbl="${escapeHtml(u.ref.label)}"
                      >${escapeHtml(u.ref.label)}</button>
                    </div>
                    <div style="font-weight:700;color:var(--accent);">≈ ${escapeHtml(u.modern)}</div>
                    <div style="color:var(--text-muted);">${escapeHtml(u.note)}</div>
                  </article>
                `;
              }).join('')}
        </div>
      </section>
    `;

    if (!docked) {
      containerEl.querySelectorAll('[data-conv-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeCat = btn.getAttribute('data-conv-cat') || 'length';
          activeRefKey = '';
          if (activeCat !== 'time') {
            activeUnitId = CONVERTER_DATA[activeCat].units[0].id;
            inputQty = 1;
          }
          render();
        });
      });
    }

    containerEl.querySelector('#vs-conv-qty')?.addEventListener('input', (ev) => {
      inputQty = ev.target.value;
      const nextSafe = Math.max(0, Number(inputQty) || 0);
      const valEl = containerEl.querySelector('.vs-conv-result-val');
      const descEl = containerEl.querySelector('#vs-conv-result-desc');
      if (valEl && unit) {
        valEl.textContent = cat.formatModern(nextSafe * unit.factor);
      }
      if (descEl && unit) {
        descEl.textContent = `${nextSafe.toLocaleString('pt-BR')} × ${unit.name} equivale aproximadamente a:`;
      }
    });

    containerEl.querySelector('#vs-conv-unit')?.addEventListener('change', (ev) => {
      activeUnitId = ev.target.value;
      notifyTopControls(true);
      render();
    });

    containerEl.querySelectorAll('[data-conv-ref-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-conv-ref-key') || '';
        const title = btn.getAttribute('data-conv-title') || '';
        const subtitle = btn.getAttribute('data-conv-sub') || '';
        const refLbl = btn.getAttribute('data-conv-ref-lbl') || '';

        if (activeRefKey === key) {
          openInlineConverterRef({ refLbl: '' });
          btn.classList.remove('is-active');
          return;
        }

        openInlineConverterRef({ key, title, subtitle, refLbl });
      });
    });
  }

  render();
  return () => { destroyed = true; };
}

// FIM visual-studio-converter.js
