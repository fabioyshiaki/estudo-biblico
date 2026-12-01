import { escapeHtml } from './visual-studio-renderers.js';

const CONCEPT_TRACKS = [
  {
    id: 'messiah',
    title: 'Messias / Redentor',
    color: '#2563eb',
    summary: 'Como a promessa do Libertador evolui de uma semente misteriosa no Éden até o Cordeiro glorificado em Apocalipse.',
    stages: [
      { era: 'Pentateuco', ref: 'Gn 3:15', book: 1, ch: 3, v: 15, shift: 'Semente da Mulher', note: 'Primeira promessa (Protoevangelho): um descendente ferirá a cabeça da serpente ao custo de ter o calcanhar ferido.' },
      { era: 'Patriarcas', ref: 'Gn 49:10', book: 1, ch: 49, v: 10, shift: 'Cetro de Judá', note: 'A linhagem real é estreitada para a tribo de Judá, a quem obedecerão os povos.' },
      { era: 'Monarquia', ref: '2Sm 7:12–16', book: 10, ch: 7, v: 12, shift: 'Filho de Davi', note: 'Aliança Davídica: o Messias será um rei da casa de Davi com trono eterno.' },
      { era: 'Profetas', ref: 'Is 53:4–10', book: 23, ch: 53, v: 4, shift: 'Servo Sofredor', note: 'Revelação surpreendente: o Libertador vencerá por meio do sofrimento vicário em favor dos pecadores.' },
      { era: 'Exílio', ref: 'Dn 7:13–14', book: 27, ch: 7, v: 13, shift: 'Filho do Homem', note: 'Figura celestial que vem nas nuvens e recebe domínio eterno sobre todas as nações.' },
      { era: 'Evangelhos', ref: 'Mt 16:16', book: 40, ch: 16, v: 16, shift: 'Cumprimento em Jesus', note: 'Jesus une todas as linhas anteriores: Cristo (Messias), Filho do Deus vivo, Servo e Rei.' },
      { era: 'Apocalipse', ref: 'Ap 5:5–6', book: 66, ch: 5, v: 5, shift: 'Leão e Cordeiro', note: 'Síntese final: o Leão da tribo de Judá reina como o Cordeiro que foi morto e venceu.' }
    ]
  },
  {
    id: 'resurrection',
    title: 'Ressurreição e Vida Eterna',
    color: '#0d9488',
    summary: 'A revelação progressiva sobre a vitória sobre a morte, desde vislumbres no AT até a certeza da ressurreição corporal em Cristo.',
    stages: [
      { era: 'Sabedoria', ref: 'Jó 19:25–27', book: 18, ch: 19, v: 25, shift: 'Vislumbre do Redentor', note: 'Mesmo em meio à morte iminente, Jó confia que verá a Deus com os próprios olhos.' },
      { era: 'Salmos', ref: 'Sl 16:10', book: 19, ch: 16, v: 10, shift: 'Preservação da corrupção', note: 'Confiança de que Deus não abandonará a alma no Sheol nem deixará seu Santo ver a decomposição.' },
      { era: 'Profetas', ref: 'Is 26:19', book: 23, ch: 26, v: 19, shift: 'Os mortos viverão', note: 'Anúncio poético de que os mortos do povo de Deus despertarão do pó da terra.' },
      { era: 'Exílio', ref: 'Dn 12:2', book: 27, ch: 12, v: 2, shift: 'Ressurreição explícita', note: 'Texto mais claro do AT: muitos que dormem no pó despertarão, uns para a vida eterna, outros para vergonha.' },
      { era: 'Evangelhos', ref: 'Jo 11:25–26', book: 43, ch: 11, v: 25, shift: 'Cristo é a Ressurreição', note: 'A ressurreição deixa de ser apenas um evento futuro e passa a ser uma Pessoa presente.' },
      { era: 'Epístolas', ref: '1Co 15:20–23', book: 46, ch: 15, v: 20, shift: 'Primícias e corpo glorificado', note: 'A ressurreição histórica de Jesus garante a ressurreição corporal de todos os que são dele.' },
      { era: 'Apocalipse', ref: 'Ap 21:4', book: 66, ch: 21, v: 4, shift: 'Abolição definitiva da morte', note: 'Na Nova Criação, a própria morte deixa de existir para sempre.' }
    ]
  },
  {
    id: 'holy_spirit',
    title: 'Espírito Santo',
    color: '#7c3aed',
    summary: 'De atuações pontuais sobre líderes específicos no AT até a habitação permanente em todo o povo de Deus no NT.',
    stages: [
      { era: 'Criação', ref: 'Gn 1:2', book: 1, ch: 1, v: 2, shift: 'Agente da Criação', note: 'O Espírito de Deus (Ruach) paira sobre as águas, trazendo ordem e vida ao cosmos.' },
      { era: 'Êxodo', ref: 'Êx 31:3', book: 2, ch: 31, v: 3, shift: 'Capacitação artística e técnica', note: 'Bezalel é cheio do Espírito para construir o Tabernáculo com sabedoria e habilidade.' },
      { era: 'Juízes/Reis', ref: 'Jz 14:6', book: 7, ch: 14, v: 6, shift: 'Unção temporária para liderança', note: 'O Espírito vem poderosamente sobre juízes, reis e profetas para missões específicas.' },
      { era: 'Profetas', ref: 'Ez 36:26–27', book: 26, ch: 36, v: 26, shift: 'Promessa de habitação interior', note: 'Deus promete pôr o seu Espírito dentro do povo, trocando o coração de pedra por um de carne.' },
      { era: 'Profetas', ref: 'Jl 2:28–29', book: 29, ch: 2, v: 28, shift: 'Derramamento universal', note: 'O Espírito não ficará restrito a poucos líderes, mas será derramado sobre toda a carne.' },
      { era: 'Evangelhos', ref: 'Jo 14:16–17', book: 43, ch: 14, v: 16, shift: 'O Consolador permanente', note: 'Jesus promete outro Consolador (Parakletos) que habitará nos discípulos para sempre.' },
      { era: 'Igreja', ref: 'At 2:1–4', book: 44, ch: 2, v: 1, shift: 'Pentecostes e corpo de Cristo', note: 'Cumprimento de Joel 2: o Espírito capacita a Igreja para a missão global e regenera cada crente (Rm 8:9).' }
    ]
  },
  {
    id: 'sacrifice',
    title: 'Sacrifício e Expiação',
    color: '#e11d48',
    summary: 'A trajetória dos sacrifícios substitutivos desde as vestes de pele no Éden até o sacrifício único e definitivo na cruz.',
    stages: [
      { era: 'Criação', ref: 'Gn 3:21', book: 1, ch: 3, v: 21, shift: 'Primeira cobertura', note: 'Deus veste Adão e Eva com túnicas de pele, apontando o princípio da substituição para cobrir a vergonha.' },
      { era: 'Patriarcas', ref: 'Gn 22:8', book: 1, ch: 22, v: 8, shift: 'Deus proverá o cordeiro', note: 'No monte Moriá, o carneiro substitui Isaque, antecipando a provisão divina.' },
      { era: 'Êxodo', ref: 'Êx 12:13', book: 2, ch: 12, v: 13, shift: 'O Cordeiro Pascal', note: 'O sangue aplicado nos umbrais livra Israel do juízo e inaugura a libertação do Egito.' },
      { era: 'Lei', ref: 'Lv 16:15–16', book: 3, ch: 16, v: 15, shift: 'Dia da Expiação (Yom Kippur)', note: 'Sistema ritual anual que ensina a gravidade do pecado e a necessidade de mediação sacerdotal.' },
      { era: 'Profetas', ref: 'Is 53:7–10', book: 23, ch: 53, v: 7, shift: 'Sacrifício humano voluntário', note: 'O próprio Servo é levado como cordeiro ao matadouro e faz da sua alma oferta pelo pecado.' },
      { era: 'Evangelhos', ref: 'Jo 1:29', book: 43, ch: 1, v: 29, shift: 'O Cordeiro de Deus', note: 'João Batista identifica Jesus como o Cordeiro que tira o pecado do mundo inteiro.' },
      { era: 'Epístolas', ref: 'Hb 10:10–14', book: 58, ch: 10, v: 10, shift: 'Uma vez por todas', note: 'O sacrifício perfeito de Cristo encerra definitivamente o sistema de sacrifícios repetitivos.' }
    ]
  },
  {
    id: 'nations',
    title: 'Missão às Nações (Gentios)',
    color: '#d97706',
    summary: 'Como o plano de Deus sempre teve alcance global, partindo de uma família escolhida até uma multidão de todas as tribos.',
    stages: [
      { era: 'Patriarcas', ref: 'Gn 12:3', book: 1, ch: 12, v: 3, shift: 'Bênção para todas as famílias', note: 'A eleição de Abraão já nasce com propósito missionário universal.' },
      { era: 'Sinai', ref: 'Êx 19:5–6', book: 2, ch: 19, v: 5, shift: 'Reino de sacerdotes', note: 'Israel é chamado para mediar o conhecimento de Deus diante de todas as nações.' },
      { era: 'Profetas', ref: 'Is 49:6', book: 23, ch: 49, v: 6, shift: 'Luz para os gentios', note: 'A missão do Servo vai além de restaurar Israel: levar salvação até os confins da terra.' },
      { era: 'Profetas', ref: 'Jn 4:11', book: 32, ch: 4, v: 11, shift: 'Compaixão por Nínive', note: 'Deus repreende o nacionalismo estreito de Jonas e demonstra misericórdia pela capital inimiga.' },
      { era: 'Evangelhos', ref: 'Mt 28:19', book: 40, ch: 28, v: 19, shift: 'Grande Comissão', note: 'Jesus transforma a missão centrípeta (atrair) em missão centrífuga (ir a todas as nações).' },
      { era: 'Igreja', ref: 'At 10:34–35', book: 44, ch: 10, v: 34, shift: 'Barreira derrubada', note: 'Na casa de Cornélio, Pedro reconhece que Deus não faz acepção de pessoas; Ef 2:14 celebra um só povo.' },
      { era: 'Apocalipse', ref: 'Ap 7:9', book: 66, ch: 7, v: 9, shift: 'Multidão de todas as tribos', note: 'Cumprimento pleno de Gn 12:3: povos, línguas e nações adorando juntos diante do trono.' }
    ]
  }
];

function ensureEvolutionStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-evolution-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-evolution-styles';
  style.textContent = `
    .vs-evo-timeline {
      position: relative;
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding-left: 18px;
    }
    .vs-evo-timeline::before {
      content: '';
      position: absolute;
      left: 6px;
      top: 10px;
      bottom: 10px;
      width: 3px;
      border-radius: 999px;
      background: var(--border, rgba(0, 0, 0, 0.16));
    }
    .vs-evo-step {
      position: relative;
      padding: 10px 12px;
      border-radius: 11px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .vs-evo-dot {
      position: absolute;
      left: -17px;
      top: 14px;
      width: 11px;
      height: 11px;
      border-radius: 999px;
      border: 2px solid var(--bg-surface, #ffffff);
      box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.08);
    }
    .vs-evo-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
  `;
  document.head.appendChild(style);
}

export function renderEvolutionTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;
  ensureEvolutionStyles();

  let activeConceptId = CONCEPT_TRACKS[0].id;

  function render() {
    const track = CONCEPT_TRACKS.find((t) => t.id === activeConceptId) || CONCEPT_TRACKS[0];

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-title">Rastreador de Evolução Conceitual (Teologia Bíblica)</div>
        <div class="vs-seg-row">
          ${CONCEPT_TRACKS.map((t) => `
            <button type="button" class="vs-chip-btn${t.id === track.id ? ' is-active' : ''}" data-evo-id="${escapeHtml(t.id)}">
              ${escapeHtml(t.title)}
            </button>
          `).join('')}
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-head">
          <div>
            <div style="font-size:15.5px;font-weight:900;color:${track.color};">${escapeHtml(track.title)}</div>
            <div style="font-size:12.2px;color:var(--text-muted);margin-top:2px;">${escapeHtml(track.summary)}</div>
          </div>
          <span class="vs-chip-btn" style="cursor:default;font-weight:800;">${track.stages.length} marcos</span>
        </div>

        <div class="vs-evo-timeline">
          ${track.stages.map((st, idx) => `
            <div class="vs-evo-step">
              <span class="vs-evo-dot" style="background:${track.color};"></span>
              <div class="vs-evo-head">
                <div>
                  <span style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:${track.color};">${idx + 1}. ${escapeHtml(st.era)}</span>
                  <div style="font-size:13.5px;font-weight:800;">${escapeHtml(st.shift)}</div>
                </div>
                <button type="button" class="vs-chip-btn is-active" data-evo-jump="${st.book}:${st.ch}:${st.v}" style="padding:3px 9px;font-size:11.5px;">
                  &#128214; ${escapeHtml(st.ref)}
                </button>
              </div>
              <div style="font-size:12.3px;line-height:1.42;color:var(--text-muted);">${escapeHtml(st.note)}</div>
            </div>
          `).join('')}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-evo-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeConceptId = btn.getAttribute('data-evo-id') || CONCEPT_TRACKS[0].id;
        render();
      });
    });

    containerEl.querySelectorAll('[data-evo-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-evo-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}
