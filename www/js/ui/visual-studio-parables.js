import { normalizeWordKey } from '../formats/analytics-service.js';
import { escapeHtml } from './visual-studio-renderers.js';
import { renderInlinePassageBox } from './inline-passage-preview.js';

const PARABLE_THEMES = [
  { id: 'all', label: 'Todos os temas', color: '#2561a0' },
  { id: 'kingdom', label: 'Reino de Deus', color: '#0d9488' },
  { id: 'grace', label: 'Graça e Perdão', color: '#e11d48' },
  { id: 'discipleship', label: 'Discipulado e Nova Aliança', color: '#0284c7' },
  { id: 'stewardship', label: 'Mordomia e Serviço', color: '#d97706' },
  { id: 'watchfulness', label: 'Vigilância e Juízo', color: '#7c3aed' },
  { id: 'prayer', label: 'Oração e Humildade', color: '#2563eb' }
];

const GOSPEL_SHORT_LABELS = {
  mt: 'Mateus',
  mc: 'Marcos',
  lc: 'Lucas',
  jo: 'João'
};

const PARABLES_DATA = [
  // REINO DE DEUS
  { theme: 'kingdom', title: 'O Semeador e os Quatro Solos', lesson: 'A resposta do coração humano determina a frutificação da Palavra do Reino.', mt: { ch: 13, v: 3, lbl: 'Mt 13:3–23' }, mc: { ch: 4, v: 3, lbl: 'Mc 4:3–20' }, lc: { ch: 8, v: 5, lbl: 'Lc 8:5–15' }, jo: null },
  { theme: 'kingdom', title: 'O Joio e o Trigo', lesson: 'O bem e o mal crescem juntos até a colheita final no juízo de Deus.', mt: { ch: 13, v: 24, lbl: 'Mt 13:24–30' }, mc: null, lc: null, jo: null },
  { theme: 'kingdom', title: 'A Semente que Cresce Sozinha', lesson: 'O crescimento espiritual é obra soberana de Deus, além do controle humano.', mt: null, mc: { ch: 4, v: 26, lbl: 'Mc 4:26–29' }, lc: null, jo: null },
  { theme: 'kingdom', title: 'O Grão de Mostarda', lesson: 'O Reino começa pequeno e discreto, mas cresce até alcançar amplitude global.', mt: { ch: 13, v: 31, lbl: 'Mt 13:31–32' }, mc: { ch: 4, v: 30, lbl: 'Mc 4:30–32' }, lc: { ch: 13, v: 18, lbl: 'Lc 13:18–19' }, jo: null },
  { theme: 'kingdom', title: 'O Fermento na Massa', lesson: 'A ação transformadora do Reino permeia silenciosamente toda a realidade.', mt: { ch: 13, v: 33, lbl: 'Mt 13:33' }, mc: null, lc: { ch: 13, v: 20, lbl: 'Lc 13:20–21' }, jo: null },
  { theme: 'kingdom', title: 'O Tesouro Escondido no Campo', lesson: 'Quem encontra o Reino vende tudo com alegria para possuí-lo.', mt: { ch: 13, v: 44, lbl: 'Mt 13:44' }, mc: null, lc: null, jo: null },
  { theme: 'kingdom', title: 'A Pérola de Grande Valor', lesson: 'O valor supremo do Reino supera todas as demais buscas da vida.', mt: { ch: 13, v: 45, lbl: 'Mt 13:45–46' }, mc: null, lc: null, jo: null },
  { theme: 'kingdom', title: 'A Rede Lançada ao Mar', lesson: 'O Evangelho alcança todos os povos, mas haverá separação final entre justos e ímpios.', mt: { ch: 13, v: 47, lbl: 'Mt 13:47–50' }, mc: null, lc: null, jo: null },
  { theme: 'kingdom', title: 'O Pai de Família (Tesouros Novos e Velhos)', lesson: 'O escriba instruído no Reino integra as Escrituras antigas com a revelação nova em Cristo.', mt: { ch: 13, v: 52, lbl: 'Mt 13:52' }, mc: null, lc: null, jo: null },

  // GRAÇA E PERDÃO
  { theme: 'grace', title: 'Os Dois Devedores', lesson: 'Quem tem consciência da grandeza do perdão recebido ama mais profundamente.', mt: null, mc: null, lc: { ch: 7, v: 41, lbl: 'Lc 7:41–43' }, jo: null },
  { theme: 'grace', title: 'A Ovelha Perdida', lesson: 'Deus busca ativamente cada pecador e há alegria no céu pelo arrependimento.', mt: { ch: 18, v: 12, lbl: 'Mt 18:12–14' }, mc: null, lc: { ch: 15, v: 4, lbl: 'Lc 15:4–7' }, jo: null },
  { theme: 'grace', title: 'A Dracma Perdida', lesson: 'O cuidado diligente de Deus em resgatar o que tem valor precioso para Ele.', mt: null, mc: null, lc: { ch: 15, v: 8, lbl: 'Lc 15:8–10' }, jo: null },
  { theme: 'grace', title: 'O Filho Pródigo (e o Irmão Mais Velho)', lesson: 'A graça extravagante do Pai contrastada com a justiça própria do legalismo.', mt: null, mc: null, lc: { ch: 15, v: 11, lbl: 'Lc 15:11–32' }, jo: null },
  { theme: 'grace', title: 'O Credor Incompassivo', lesson: 'Quem recebeu perdão imensurável de Deus deve perdoar de coração o próximo.', mt: { ch: 18, v: 23, lbl: 'Mt 18:23–35' }, mc: null, lc: null, jo: null },
  { theme: 'grace', title: 'Os Trabalhadores da Vinha', lesson: 'A recompensa no Reino baseia-se na generosidade soberana de Deus, não em mérito.', mt: { ch: 20, v: 1, lbl: 'Mt 20:1–16' }, mc: null, lc: null, jo: null },
  { theme: 'grace', title: 'A Grande Ceia (Convidados Escusando-se)', lesson: 'Os que rejeitam o convite de Deus dão lugar aos pobres, marginalizados e estrangeiros.', mt: null, mc: null, lc: { ch: 14, v: 15, lbl: 'Lc 14:15–24' }, jo: null },

  // DISCIPULADO E NOVA ALIANÇA
  { theme: 'discipleship', title: 'A Candeia sob o Alqueire', lesson: 'A luz do Evangelho e do discípulo existe para brilhar abertamente, não para ser escondida.', mt: { ch: 5, v: 14, lbl: 'Mt 5:14–16' }, mc: { ch: 4, v: 21, lbl: 'Mc 4:21–22' }, lc: { ch: 8, v: 16, lbl: 'Lc 8:16; 11:33' }, jo: null },
  { theme: 'discipleship', title: 'Os Dois Alicerces (Rocha e Areia)', lesson: 'Apenas quem ouve e pratica as palavras de Jesus resiste às tempestades da vida e do juízo.', mt: { ch: 7, v: 24, lbl: 'Mt 7:24–27' }, mc: null, lc: { ch: 6, v: 47, lbl: 'Lc 6:47–49' }, jo: null },
  { theme: 'discipleship', title: 'Os Amigos do Noivo (Tempo de Jejum)', lesson: 'A presença de Cristo inaugura um tempo de alegria messiânica superior aos ritos antigos.', mt: { ch: 9, v: 15, lbl: 'Mt 9:15' }, mc: { ch: 2, v: 19, lbl: 'Mc 2:19–20' }, lc: { ch: 5, v: 34, lbl: 'Lc 5:34–35' }, jo: null },
  { theme: 'discipleship', title: 'O Pano Novo em Roupa Velha', lesson: 'A Nova Aliança não é um mero remendo sobre as tradições religiosas antigas.', mt: { ch: 9, v: 16, lbl: 'Mt 9:16' }, mc: { ch: 2, v: 21, lbl: 'Mc 2:21' }, lc: { ch: 5, v: 36, lbl: 'Lc 5:36' }, jo: null },
  { theme: 'discipleship', title: 'O Vinho Novo em Odres Velhos', lesson: 'A vida nova do Evangelho exige novas estruturas espirituais para ser contida.', mt: { ch: 9, v: 17, lbl: 'Mt 9:17' }, mc: { ch: 2, v: 22, lbl: 'Mc 2:22' }, lc: { ch: 5, v: 37, lbl: 'Lc 5:37–39' }, jo: null },
  { theme: 'discipleship', title: 'Os Meninos na Praça', lesson: 'A incredulidade encontra desculpas tanto contra a austeridade de João quanto contra a graça de Jesus.', mt: { ch: 11, v: 16, lbl: 'Mt 11:16–19' }, mc: null, lc: { ch: 7, v: 31, lbl: 'Lc 7:31–35' }, jo: null },
  { theme: 'discipleship', title: 'O Homem Valente Amarrado', lesson: 'A expulsão de demônios prova que Jesus já amarrou e venceu o poder de Satanás.', mt: { ch: 12, v: 29, lbl: 'Mt 12:29' }, mc: { ch: 3, v: 27, lbl: 'Mc 3:27' }, lc: { ch: 11, v: 21, lbl: 'Lc 11:21–22' }, jo: null },
  { theme: 'discipleship', title: 'O Construtor da Torre', lesson: 'Seguir a Cristo exige avaliação sóbria e compromisso total antes de começar.', mt: null, mc: null, lc: { ch: 14, v: 28, lbl: 'Lc 14:28–30' }, jo: null },
  { theme: 'discipleship', title: 'O Rei que Vai à Guerra', lesson: 'Calcular o custo do discipulado e renunciar a tudo o que compete com Cristo.', mt: null, mc: null, lc: { ch: 14, v: 31, lbl: 'Lc 14:31–33' }, jo: null },
  { theme: 'discipleship', title: 'O Bom Pastor e o Aprisco (Paroimia)', lesson: 'Jesus conhece e dá a vida pelas suas ovelhas, distinguindo-se do mercenário.', mt: null, mc: null, lc: null, jo: { ch: 10, v: 1, lbl: 'Jo 10:1–18' } },
  { theme: 'discipleship', title: 'A Videira Verdadeira e os Ramos', lesson: 'Sem comunhão contínua com Cristo nenhum discípulo pode dar fruto espiritual.', mt: null, mc: null, lc: null, jo: { ch: 15, v: 1, lbl: 'Jo 15:1–8' } },

  // MORDOMIA E SERVIÇO
  { theme: 'stewardship', title: 'O Bom Samaritano', lesson: 'O verdadeiro amor ao próximo ultrapassa barreiras étnicas, religiosas e sociais.', mt: null, mc: null, lc: { ch: 10, v: 30, lbl: 'Lc 10:30–37' }, jo: null },
  { theme: 'stewardship', title: 'O Rico Insensato', lesson: 'A vida não consiste na abundância de bens; tolice é acumular sem ser rico para com Deus.', mt: null, mc: null, lc: { ch: 12, v: 16, lbl: 'Lc 12:16–21' }, jo: null },
  { theme: 'stewardship', title: 'O Administrador Infiel (Astuto)', lesson: 'Usar os recursos temporais com sabedoria e generosidade em vista das realidades eternas.', mt: null, mc: null, lc: { ch: 16, v: 1, lbl: 'Lc 16:1–13' }, jo: null },
  { theme: 'stewardship', title: 'O Servo Inútil (Dever do Servo)', lesson: 'Servir a Deus é dever natural de gratidão, nunca moeda de troca para exigir mérito.', mt: null, mc: null, lc: { ch: 17, v: 7, lbl: 'Lc 17:7–10' }, jo: null },
  { theme: 'stewardship', title: 'Os Dois Filhos na Vinha', lesson: 'A obediência prática e o arrependimento valem mais do que promessas verbais vazias.', mt: { ch: 21, v: 28, lbl: 'Mt 21:28–32' }, mc: null, lc: null, jo: null },
  { theme: 'stewardship', title: 'Os Talentos', lesson: 'Fidelidade e iniciativa no uso dos dons confiados por Deus até a volta do Senhor.', mt: { ch: 25, v: 14, lbl: 'Mt 25:14–30' }, mc: null, lc: null, jo: null },
  { theme: 'stewardship', title: 'As Dez Minas', lesson: 'Cada servo recebe igual responsabilidade de negociar fielmente enquanto o Rei está ausente.', mt: null, mc: null, lc: { ch: 19, v: 12, lbl: 'Lc 19:12–27' }, jo: null },

  // VIGILÂNCIA E JUÍZO
  { theme: 'watchfulness', title: 'O Ladrão de Noite', lesson: 'A vinda do Filho do Homem será inesperada; por isso o discípulo deve estar sempre pronto.', mt: { ch: 24, v: 43, lbl: 'Mt 24:43–44' }, mc: null, lc: { ch: 12, v: 39, lbl: 'Lc 12:39–40' }, jo: null },
  { theme: 'watchfulness', title: 'O Mordomo Fiel e o Infiel', lesson: 'Responsabilidade redobrada dos líderes em cuidar do povo de Deus enquanto aguardam o Senhor.', mt: { ch: 24, v: 45, lbl: 'Mt 24:45–51' }, mc: null, lc: { ch: 12, v: 42, lbl: 'Lc 12:42–48' }, jo: null },
  { theme: 'watchfulness', title: 'O Porteiro Vigilante (Servos Esperando o Senhor)', lesson: 'Vigilância ativa durante a ausência do Senhor, sem cair em sonolência espiritual.', mt: null, mc: { ch: 13, v: 34, lbl: 'Mc 13:34–37' }, lc: { ch: 12, v: 35, lbl: 'Lc 12:35–38' }, jo: null },
  { theme: 'watchfulness', title: 'A Figueira Estéril', lesson: 'A paciência misericordiosa de Deus concede tempo, mas espera frutos reais de arrependimento.', mt: null, mc: null, lc: { ch: 13, v: 6, lbl: 'Lc 13:6–9' }, jo: null },
  { theme: 'watchfulness', title: 'O Rico e Lázaro', lesson: 'A indiferença diante da necessidade do próximo e a suficiência das Escrituras para a fé.', mt: null, mc: null, lc: { ch: 16, v: 19, lbl: 'Lc 16:19–31' }, jo: null },
  { theme: 'watchfulness', title: 'Os Lavradores Maus', lesson: 'Rejeição dos profetas e do próprio Filho traz juízo sobre líderes religiosos infiéis.', mt: { ch: 21, v: 33, lbl: 'Mt 21:33–46' }, mc: { ch: 12, v: 1, lbl: 'Mc 12:1–12' }, lc: { ch: 20, v: 9, lbl: 'Lc 20:9–19' }, jo: null },
  { theme: 'watchfulness', title: 'As Bodas do Filho do Rei', lesson: 'O convite da graça é amplo, mas exige a veste adequada (a justiça concedida por Deus).', mt: { ch: 22, v: 1, lbl: 'Mt 22:1–14' }, mc: null, lc: null, jo: null },
  { theme: 'watchfulness', title: 'A Figueira que Brota', lesson: 'Discernir os sinais dos tempos que anunciam a proximidade do cumprimento profético.', mt: { ch: 24, v: 32, lbl: 'Mt 24:32–35' }, mc: { ch: 13, v: 28, lbl: 'Mc 13:28–31' }, lc: { ch: 21, v: 29, lbl: 'Lc 21:29–33' }, jo: null },
  { theme: 'watchfulness', title: 'As Dez Virgens', lesson: 'Preparo espiritual pessoal e vigilância constante aguardando o retorno do Noivo.', mt: { ch: 25, v: 1, lbl: 'Mt 25:1–13' }, mc: null, lc: null, jo: null },
  { theme: 'watchfulness', title: 'As Ovelhas e os Bodes (Juízo Final)', lesson: 'A fé genuína manifesta-se na misericórdia prática prestada aos pequeninos de Cristo.', mt: { ch: 25, v: 31, lbl: 'Mt 25:31–46' }, mc: null, lc: null, jo: null },

  // ORAÇÃO E HUMILDADE
  { theme: 'prayer', title: 'O Amigo Importuno à Meia-Noite', lesson: 'Perseverança confiante na oração diante de um Pai muito mais generoso que qualquer amigo.', mt: null, mc: null, lc: { ch: 11, v: 5, lbl: 'Lc 11:5–13' }, jo: null },
  { theme: 'prayer', title: 'Os Primeiros Lugares no Banquete', lesson: 'Quem se exalta será humilhado, mas quem se humilha será exaltado no Reino.', mt: null, mc: null, lc: { ch: 14, v: 7, lbl: 'Lc 14:7–11' }, jo: null },
  { theme: 'prayer', title: 'A Viúva Persistente e o Juiz Iníquo', lesson: 'Orar sempre e nunca desanimar, confiando que Deus fará justiça aos seus escolhidos.', mt: null, mc: null, lc: { ch: 18, v: 1, lbl: 'Lc 18:1–8' }, jo: null },
  { theme: 'prayer', title: 'O Fariseu e o Publicano', lesson: 'Deus justifica o pecador humilde que clama por misericórdia, não o orgulhoso.', mt: null, mc: null, lc: { ch: 18, v: 9, lbl: 'Lc 18:9–14' }, jo: null }
];

function ensureParablesStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-parables-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-parables-styles';
  style.textContent = `
    .vs-par-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(265px, 1fr));
      gap: 9px;
    }
    .vs-par-card {
      padding: 12px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.11));
      border-top-width: 3px;
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .vs-par-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
  `;
  document.head.appendChild(style);
}

export function renderParablesTab(containerEl, {
  onNavigateVerse = null,
  docked = false,
  registerTopControls = null,
  syncTopControls = null
} = {}) {
  if (!containerEl) return () => {};
  ensureParablesStyles();

  let activeTheme = 'all';
  let activeGospel = 'all';
  let searchQuery = '';
  let activeParableTitle = '';
  let destroyed = false;

  function notifyTopControls(rebuildDropdown = true) {
    if (docked && typeof syncTopControls === 'function') {
      syncTopControls({ rebuildDropdown });
    }
  }

  function hasActiveFilters() {
    return Boolean(activeTheme !== 'all' || activeGospel !== 'all' || searchQuery.trim());
  }

  function buildControlsHtml() {
    return `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Mapa das Parábolas (${PARABLES_DATA.length})</span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${activeGospel === 'all' ? ' is-active' : ''}" data-par-g="all">Todos</button>
            <button type="button" class="vs-chip-btn${activeGospel === 'mt' ? ' is-active' : ''}" data-par-g="mt">Mt</button>
            <button type="button" class="vs-chip-btn${activeGospel === 'mc' ? ' is-active' : ''}" data-par-g="mc">Mc</button>
            <button type="button" class="vs-chip-btn${activeGospel === 'lc' ? ' is-active' : ''}" data-par-g="lc">Lc</button>
            <button type="button" class="vs-chip-btn${activeGospel === 'jo' ? ' is-active' : ''}" data-par-g="jo">Jo</button>
          </div>
        </div>
        <div class="vs-seg-row">
          ${PARABLE_THEMES.map((t) => `
            <button type="button" class="vs-chip-btn${activeTheme === t.id ? ' is-active' : ''}" data-par-theme="${t.id}">
              ${escapeHtml(t.label)}
            </button>
          `).join('')}
        </div>
        <div class="vs-controls-grid">
          <input type="search" class="vs-select" id="vs-par-search" value="${escapeHtml(searchQuery)}" placeholder="Buscar parábola por título ou tema..." autocomplete="off" />
          ${hasActiveFilters() ? '<button type="button" class="vs-chip-btn" id="vs-par-clear-flt">Limpar</button>' : ''}
        </div>
      </section>
    `;
  }

  function bindControls(scopeRoot, { isDropdown = false } = {}) {
    if (!scopeRoot) return;
    scopeRoot.querySelectorAll('[data-par-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTheme = btn.getAttribute('data-par-theme') || 'all';
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelectorAll('[data-par-g]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeGospel = btn.getAttribute('data-par-g') || 'all';
        notifyTopControls(true);
        render();
      });
    });

    scopeRoot.querySelector('#vs-par-clear-flt')?.addEventListener('click', () => {
      activeTheme = 'all';
      activeGospel = 'all';
      searchQuery = '';
      notifyTopControls(true);
      render();
    });

    scopeRoot.querySelector('#vs-par-search')?.addEventListener('input', (ev) => {
      searchQuery = ev.target.value || '';
      if (isDropdown) {
        notifyTopControls(false);
        render();
      } else {
        render();
        const inp = containerEl.querySelector('#vs-par-search');
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      }
    });
  }

  if (docked && typeof registerTopControls === 'function') {
    registerTopControls({
      getLabel: () => {
        const parts = [];
        if (activeGospel !== 'all') parts.push(GOSPEL_SHORT_LABELS[activeGospel] || activeGospel.toUpperCase());
        if (activeTheme !== 'all') {
          const tObj = PARABLE_THEMES.find((t) => t.id === activeTheme);
          if (tObj) parts.push(tObj.label);
        }
        if (searchQuery.trim()) parts.push(`"${searchQuery.trim()}"`);
        return parts.length ? parts.join(' • ') : `Todas (${PARABLES_DATA.length})`;
      },
      hasDot: hasActiveFilters,
      buildHtml: buildControlsHtml,
      bind: (slotEl) => bindControls(slotEl, { isDropdown: true })
    });
  }

  function getParableRefsString(p) {
    return [p.mt && p.mt.lbl, p.mc && p.mc.lbl, p.lc && p.lc.lbl, p.jo && p.jo.lbl]
      .filter(Boolean)
      .join('; ');
  }

  function paintInlineForParable(p, themeLabel) {
    const host = containerEl.querySelector('#vs-par-inline-host');
    if (!host) return;
    if (!p) {
      host.innerHTML = '';
      return;
    }
    renderInlinePassageBox(host, {
      title: p.title,
      subtitle: themeLabel,
      refs: getParableRefsString(p),
      onNavigateVerse,
      onClose: () => {
        activeParableTitle = '';
        containerEl.querySelectorAll('[data-par-open]').forEach((b) => b.classList.remove('is-active'));
      }
    });
    window.requestAnimationFrame(() => {
      host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function render() {
    if (destroyed || !containerEl) return;

    const qNorm = normalizeWordKey(searchQuery);
    const filtered = PARABLES_DATA.filter((p) => {
      if (activeTheme !== 'all' && p.theme !== activeTheme) return false;
      if (activeGospel === 'mt' && !p.mt) return false;
      if (activeGospel === 'mc' && !p.mc) return false;
      if (activeGospel === 'lc' && !p.lc) return false;
      if (activeGospel === 'jo' && !p.jo) return false;
      if (qNorm) {
        const hay = normalizeWordKey(`${p.title} ${p.lesson}`);
        if (!hay.includes(qNorm)) return false;
      }
      return true;
    });

    const themeMap = new Map(PARABLE_THEMES.map((t) => [t.id, t]));

    containerEl.innerHTML = `
      ${docked ? '' : buildControlsHtml()}

      <div id="vs-par-inline-host"></div>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Exibindo ${filtered.length} parábola(s)</span>
          ${docked && hasActiveFilters()
            ? '<button type="button" class="vs-chip-btn" id="vs-par-clear-inline">Limpar filtro</button>'
            : '<span style="color:var(--text-muted);">toque em Abrir para ler a passagem aqui</span>'}
        </div>
        <div class="vs-par-grid">
          ${filtered.map((p, idx) => {
            const th = themeMap.get(p.theme) || PARABLE_THEMES[0];
            const isSel = activeParableTitle === p.title;
            return `
              <article class="vs-par-card" style="border-top-color:${th.color};">
                <div class="vs-par-card-head">
                  <span style="font-size:12px;font-weight:700;text-transform:uppercase;color:${th.color};">${escapeHtml(th.label)}</span>
                  <button type="button" class="app-open-ref-btn${isSel ? ' is-active' : ''}" data-par-open="${idx}">Abrir</button>
                </div>
                <strong>${escapeHtml(p.title)}</strong>
                <div style="color:var(--text-muted);">${escapeHtml(p.lesson)}</div>
              </article>
            `;
          }).join('') || '<div style="padding:18px;text-align:center;color:var(--text-muted);">Nenhuma parábola encontrada para este filtro.</div>'}
        </div>
      </section>
    `;

    const activeObj = activeParableTitle
      ? filtered.find((p) => p.title === activeParableTitle) || null
      : null;
    if (activeObj) {
      const th = themeMap.get(activeObj.theme) || PARABLE_THEMES[0];
      paintInlineForParable(activeObj, th.label);
    }

    if (!docked) {
      bindControls(containerEl, { isDropdown: false });
    } else {
      containerEl.querySelector('#vs-par-clear-inline')?.addEventListener('click', () => {
        activeTheme = 'all';
        activeGospel = 'all';
        searchQuery = '';
        notifyTopControls(true);
        render();
      });
    }

    containerEl.querySelectorAll('[data-par-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-par-open'));
        const item = filtered[idx];
        if (!item) return;

        if (activeParableTitle === item.title) {
          activeParableTitle = '';
          paintInlineForParable(null, '');
          btn.classList.remove('is-active');
          return;
        }

        activeParableTitle = item.title;
        containerEl.querySelectorAll('[data-par-open]').forEach((b) => {
          b.classList.toggle('is-active', b === btn);
        });
        const th = themeMap.get(item.theme) || PARABLE_THEMES[0];
        paintInlineForParable(item, th.label);
      });
    });
  }

  render();
  return () => { destroyed = true; };
}

// FIM visual-studio-parables.js
