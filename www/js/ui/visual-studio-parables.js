import { escapeHtml } from './visual-studio-renderers.js';

const PARABLE_THEMES = [
  { id: 'all', label: 'Todos os temas', color: '#2561a0' },
  { id: 'kingdom', label: 'Reino de Deus', color: '#0d9488' },
  { id: 'grace', label: 'Graça e Perdão', color: '#e11d48' },
  { id: 'stewardship', label: 'Mordomia e Serviço', color: '#d97706' },
  { id: 'watchfulness', label: 'Vigilância e Juízo', color: '#7c3aed' },
  { id: 'prayer', label: 'Oração e Humildade', color: '#2563eb' }
];

const PARABLES_DATA = [
  { theme: 'kingdom', title: 'O Semeador e os Quatro Solos', lesson: 'A resposta do coração humano determina a frutificação da Palavra do Reino.', mt: { ch: 13, v: 3, lbl: 'Mt 13:3–23' }, mc: { ch: 4, v: 3, lbl: 'Mc 4:3–20' }, lc: { ch: 8, v: 5, lbl: 'Lc 8:5–15' } },
  { theme: 'kingdom', title: 'O Joio e o Trigo', lesson: 'O bem e o mal crescem juntos até a colheita final no juízo de Deus.', mt: { ch: 13, v: 24, lbl: 'Mt 13:24–30' }, mc: null, lc: null },
  { theme: 'kingdom', title: 'O Grão de Mostarda', lesson: 'O Reino começa pequeno e discreto, mas cresce até alcançar amplitude global.', mt: { ch: 13, v: 31, lbl: 'Mt 13:31–32' }, mc: { ch: 4, v: 30, lbl: 'Mc 4:30–32' }, lc: { ch: 13, v: 18, lbl: 'Lc 13:18–19' } },
  { theme: 'kingdom', title: 'O Fermento na Massa', lesson: 'A ação transformadora do Reino permeia silenciosamente toda a realidade.', mt: { ch: 13, v: 33, lbl: 'Mt 13:33' }, mc: null, lc: { ch: 13, v: 20, lbl: 'Lc 13:20–21' } },
  { theme: 'kingdom', title: 'O Tesouro Escondido e a Pérola', lesson: 'O valor supremo do Reino justifica abrir mão de tudo com alegria.', mt: { ch: 13, v: 44, lbl: 'Mt 13:44–46' }, mc: null, lc: null },
  { theme: 'kingdom', title: 'A Rede Lançada ao Mar', lesson: 'O Evangelho alcança todos os povos, mas haverá separação final entre justos e ímpios.', mt: { ch: 13, v: 47, lbl: 'Mt 13:47–50' }, mc: null, lc: null },
  { theme: 'kingdom', title: 'A Semente que Cresce Sozinha', lesson: 'O crescimento espiritual é obra soberana de Deus, além do controle humano.', mt: null, mc: { ch: 4, v: 26, lbl: 'Mc 4:26–29' }, lc: null },

  { theme: 'grace', title: 'A Ovelha Perdida', lesson: 'Deus busca ativamente cada pecador e há alegria no céu pelo arrependimento.', mt: { ch: 18, v: 12, lbl: 'Mt 18:12–14' }, mc: null, lc: { ch: 15, v: 4, lbl: 'Lc 15:4–7' } },
  { theme: 'grace', title: 'A Dracma Perdida', lesson: 'O cuidado diligente de Deus em resgatar o que tem valor precioso para Ele.', mt: null, mc: null, lc: { ch: 15, v: 8, lbl: 'Lc 15:8–10' } },
  { theme: 'grace', title: 'O Filho Pródigo (e o Irmão Mais Velho)', lesson: 'A graça extravagante do Pai contrastada com a justiça própria do legalismo.', mt: null, mc: null, lc: { ch: 15, v: 11, lbl: 'Lc 15:11–32' } },
  { theme: 'grace', title: 'O Credor Incompassivo', lesson: 'Quem recebeu perdão imensurável de Deus deve perdoar de coração o próximo.', mt: { ch: 18, v: 23, lbl: 'Mt 18:23–35' }, mc: null, lc: null },
  { theme: 'grace', title: 'Os Trabalhadores da Vinha', lesson: 'A recompensa no Reino baseia-se na generosidade soberana de Deus, não em mérito.', mt: { ch: 20, v: 1, lbl: 'Mt 20:1–16' }, mc: null, lc: null },
  { theme: 'grace', title: 'Os Dois Devedores', lesson: 'Quem tem consciência da grandeza do perdão recebido ama mais profundamente.', mt: null, mc: null, lc: { ch: 7, v: 41, lbl: 'Lc 7:41–43' } },

  { theme: 'stewardship', title: 'O Bom Samaritano', lesson: 'O verdadeiro amor ao próximo ultrapassa barreiras étnicas, religiosas e sociais.', mt: null, mc: null, lc: { ch: 10, v: 30, lbl: 'Lc 10:30–37' } },
  { theme: 'stewardship', title: 'Os Talentos / As Minas', lesson: 'Fidelidade e iniciativa no uso dos dons confiados por Deus até a volta do Senhor.', mt: { ch: 25, v: 14, lbl: 'Mt 25:14–30' }, mc: null, lc: { ch: 19, v: 12, lbl: 'Lc 19:12–27' } },
  { theme: 'stewardship', title: 'O Rico Insensato', lesson: 'A vida não consiste na abundância de bens; tolice é acumular sem ser rico para com Deus.', mt: null, mc: null, lc: { ch: 12, v: 16, lbl: 'Lc 12:16–21' } },
  { theme: 'stewardship', title: 'O Administrador Infiel (Astuto)', lesson: 'Usar os recursos temporais com sabedoria em vista das realidades eternas.', mt: null, mc: null, lc: { ch: 16, v: 1, lbl: 'Lc 16:1–13' } },
  { theme: 'stewardship', title: 'Os Dois Filhos', lesson: 'A obediência prática vale mais do que promessas verbais vazias.', mt: { ch: 21, v: 28, lbl: 'Mt 21:28–32' }, mc: null, lc: null },

  { theme: 'watchfulness', title: 'As Dez Virgens', lesson: 'Preparo espiritual pessoal e vigilância constante aguardando o retorno do Noivo.', mt: { ch: 25, v: 1, lbl: 'Mt 25:1–13' }, mc: null, lc: null },
  { theme: 'watchfulness', title: 'Os Lavradores Maus', lesson: 'Rejeição dos mensageiros de Deus e do próprio Filho traz juízo sobre líderes infiéis.', mt: { ch: 21, v: 33, lbl: 'Mt 21:33–46' }, mc: { ch: 12, v: 1, lbl: 'Mc 12:1–12' }, lc: { ch: 20, v: 9, lbl: 'Lc 20:9–19' } },
  { theme: 'watchfulness', title: 'As Bodas do Filho do Rei', lesson: 'O convite da graça é amplo, mas exige a veste adequada (justiça de Cristo).', mt: { ch: 22, v: 1, lbl: 'Mt 22:1–14' }, mc: null, lc: { ch: 14, v: 16, lbl: 'Lc 14:16–24' } },
  { theme: 'watchfulness', title: 'O Rico e Lázaro', lesson: 'A indiferença diante da necessidade do próximo e a suficiência das Escrituras.', mt: null, mc: null, lc: { ch: 16, v: 19, lbl: 'Lc 16:19–31' } },
  { theme: 'watchfulness', title: 'A Figueira Estéril', lesson: 'A paciência misericordiosa de Deus concede tempo, mas espera frutos reais.', mt: null, mc: null, lc: { ch: 13, v: 6, lbl: 'Lc 13:6–9' } },

  { theme: 'prayer', title: 'O Amigo Importuno à Meia-Noite', lesson: 'Perseverança confiante na oração diante de um Pai muito mais generoso que qualquer amigo.', mt: null, mc: null, lc: { ch: 11, v: 5, lbl: 'Lc 11:5–13' } },
  { theme: 'prayer', title: 'A Viúva Persistente e o Juiz Iníquo', lesson: 'Orar sempre e nunca desanimar, confiando que Deus fará justiça aos seus escolhidos.', mt: null, mc: null, lc: { ch: 18, v: 1, lbl: 'Lc 18:1–8' } },
  { theme: 'prayer', title: 'O Fariseu e o Publicano', lesson: 'Deus justifica o pecador humilde que clama por misericórdia, não o orgulhoso.', mt: null, mc: null, lc: { ch: 18, v: 9, lbl: 'Lc 18:9–14' } }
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
      padding: 11px;
      border-radius: 11px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.11));
      border-top-width: 3px;
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .vs-par-refs {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin-top: auto;
      padding-top: 4px;
    }
  `;
  document.head.appendChild(style);
}

export function renderParablesTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;
  ensureParablesStyles();

  let activeTheme = 'all';
  let activeGospel = 'all'; // 'all' | 'mt' | 'mc' | 'lc'

  function render() {
    const filtered = PARABLES_DATA.filter((p) => {
      if (activeTheme !== 'all' && p.theme !== activeTheme) return false;
      if (activeGospel === 'mt' && !p.mt) return false;
      if (activeGospel === 'mc' && !p.mc) return false;
      if (activeGospel === 'lc' && !p.lc) return false;
      return true;
    });

    const themeMap = new Map(PARABLE_THEMES.map((t) => [t.id, t]));

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Mapa das Parábolas de Jesus (${PARABLES_DATA.length} principais)</span>
          <div class="vs-seg-row">
            <button type="button" class="vs-chip-btn${activeGospel === 'all' ? ' is-active' : ''}" data-par-g="all" style="padding:3px 8px;font-size:11.5px;">Todos</button>
            <button type="button" class="vs-chip-btn${activeGospel === 'mt' ? ' is-active' : ''}" data-par-g="mt" style="padding:3px 8px;font-size:11.5px;">Mt</button>
            <button type="button" class="vs-chip-btn${activeGospel === 'mc' ? ' is-active' : ''}" data-par-g="mc" style="padding:3px 8px;font-size:11.5px;">Mc</button>
            <button type="button" class="vs-chip-btn${activeGospel === 'lc' ? ' is-active' : ''}" data-par-g="lc" style="padding:3px 8px;font-size:11.5px;">Lc</button>
          </div>
        </div>
        <div class="vs-seg-row">
          ${PARABLE_THEMES.map((t) => `
            <button type="button" class="vs-chip-btn${activeTheme === t.id ? ' is-active' : ''}" data-par-theme="${t.id}" style="padding:4px 10px;font-size:11.8px;">
              ${escapeHtml(t.label)}
            </button>
          `).join('')}
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Exibindo ${filtered.length} parábola(s)</span>
          <span style="font-size:11.5px;color:var(--text-muted);">toque na referência para abrir no leitor</span>
        </div>
        <div class="vs-par-grid">
          ${filtered.map((p) => {
            const th = themeMap.get(p.theme) || PARABLE_THEMES[0];
            const refs = [
              p.mt ? { book: 40, ...p.mt } : null,
              p.mc ? { book: 41, ...p.mc } : null,
              p.lc ? { book: 42, ...p.lc } : null
            ].filter(Boolean);

            return `
              <article class="vs-par-card" style="border-top-color:${th.color};">
                <span style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:${th.color};">${escapeHtml(th.label)}</span>
                <div style="font-size:13.8px;font-weight:800;line-height:1.25;">${escapeHtml(p.title)}</div>
                <div style="font-size:12.2px;color:var(--text-muted);line-height:1.4;">${escapeHtml(p.lesson)}</div>
                <div class="vs-par-refs">
                  ${refs.map((r) => `
                    <button type="button" class="vs-chip-btn is-active" data-par-jump="${r.book}:${r.ch}:${r.v}" style="padding:3px 8px;font-size:11.2px;">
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

    containerEl.querySelectorAll('[data-par-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTheme = btn.getAttribute('data-par-theme') || 'all';
        render();
      });
    });

    containerEl.querySelectorAll('[data-par-g]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeGospel = btn.getAttribute('data-par-g') || 'all';
        render();
      });
    });

    containerEl.querySelectorAll('[data-par-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-par-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}
