import { escapeHtml } from './visual-studio-renderers.js';

const ENIGMA_PASSAGES = [
  {
    id: 'gn6_sons_of_god',
    testament: 'AT',
    refLabel: 'Gn 6:1–4',
    book: 1,
    ch: 6,
    v: 1,
    title: 'Os "Filhos de Deus" e os Nefilins',
    question: 'Quem eram os "filhos de Deus" que tomaram as "filhas dos homens" antes do Dilúvio?',
    hypotheses: [
      { name: 'Visão dos Anjos Caídos', summary: 'Baseada no uso de "filhos de Deus" em Jó 1:6 e 38:7 e nos paralelos de 2Pe 2:4 e Jd 6–7; seres espirituais rebeldes que ultrapassaram seus limites.' },
      { name: 'Visão da Linhagem de Sete', summary: 'Propõe que "filhos de Deus" são os descendentes piedosos de Sete (Gn 4:26) que se misturaram com a linhagem ímpia de Caim.' },
      { name: 'Visão dos Governantes / Reis', summary: 'Interpreta "filhos de Deus" como reis ou nobres antigos que praticavam poligamia despótica e opressão.' }
    ]
  },
  {
    id: 'gn14_melchizedek',
    testament: 'AT',
    refLabel: 'Gn 14:18–20',
    book: 1,
    ch: 14,
    v: 18,
    title: 'Quem foi Melquisedeque?',
    question: 'O rei-sacerdote de Salém era um personagem histórico real ou uma aparição pré-encarnada de Cristo?',
    hypotheses: [
      { name: 'Rei-Sacerdote histórico (Tipo de Cristo)', summary: 'Um governante cananeu real adorador do Deus Altíssimo; Hebreus 7:3 diz que ele foi "feito semelhante ao Filho de Deus" pelo silêncio literário de Gênesis sobre sua genealogia.' },
      { name: 'Cristofania (Aparição do Filho)', summary: 'Interpreta a ausência de pai, mãe e fim de dias em Hb 7:3 de modo literal como manifestação pré-encarnada do próprio Cristo.' },
      { name: 'Tradição judaica (Sem, filho de Noé)', summary: 'Alguns targuns antigos identificaram Melquisedeque com Sem, que cronologicamente ainda vivia nos dias de Abraão.' }
    ]
  },
  {
    id: 'jz11_jephthah',
    testament: 'AT',
    refLabel: 'Jz 11:30–40',
    book: 7,
    ch: 11,
    v: 30,
    title: 'O Voto de Jefté',
    question: 'Jefté sacrificou literalmente sua filha ou a consagrou ao serviço perpétuo em virgindade?',
    hypotheses: [
      { name: 'Sacrifício literal (trágico e condenado)', summary: 'O texto não aprova o ato, mas registra o grau de decadência espiritual do período dos juízes, quando Jefté fez um voto precipitado sob influência pagã.' },
      { name: 'Consagração perpétua ao Tabernáculo', summary: 'Aponta que a filha lamentou especificamente sua virgindade (v. 37–38) e que o texto conclui dizendo que "ela jamais conheceu varão" (v. 39), e não que foi morta.' }
    ]
  },
  {
    id: '1co15_baptism_dead',
    testament: 'NT',
    refLabel: '1Co 15:29',
    book: 46,
    ch: 15,
    v: 29,
    title: 'O Batismo pelos Mortos',
    question: 'O que significa "batizar-se por causa dos mortos" no argumento de Paulo sobre a ressurreição?',
    hypotheses: [
      { name: 'Prática local de terceiros (sem endosso)', summary: 'Paulo usa o pronome "eles" (não "nós") para citar um costume conhecido em Corinto apenas como argumento ad hominem: até tal prática não faria sentido sem ressurreição.' },
      { name: 'Batismo em vista de crentes já falecidos', summary: 'Novos convertidos que se batizavam motivados pelo testemunho de cristãos falecidos, na esperança de reencontrá-los na ressurreição.' },
      { name: 'Batismo vicário literal', summary: 'Um batismo representativo em favor de catecúmenos que morreram antes de serem batizados.' }
    ]
  },
  {
    id: '2co12_thorn',
    testament: 'NT',
    refLabel: '2Co 12:7–9',
    book: 47,
    ch: 12,
    v: 7,
    title: 'O Espinho na Carne de Paulo',
    question: 'Qual era o "espinho na carne, mensageiro de Satanás" que Paulo pediu três vezes para ser removido?',
    hypotheses: [
      { name: 'Enfermidade física crônica', summary: 'Possível problema ocular (Gl 4:15; 6:11), malária recorrente ou epilepsia adquirida durante as viagens missionárias.' },
      { name: 'Oposição de falsos apóstolos / perseguição', summary: 'No AT (Nm 33:55; Ez 28:24), "espinho na carne" é metáfora para inimigos que atormentam o povo de Deus.' },
      { name: 'Provação espiritual ou tentação persistente', summary: 'Luta interior mantida por Deus para preservar a humildade de Paulo diante das revelações extraordinárias.' }
    ]
  },
  {
    id: 'hb6_falling_away',
    testament: 'NT',
    refLabel: 'Hb 6:4–6',
    book: 58,
    ch: 6,
    v: 4,
    title: 'A Impossibilidade de Renovação para Arrependimento',
    question: 'Hebreus 6 ensina que um crente verdadeiro pode perder a salvação definitivamente?',
    hypotheses: [
      { name: 'Advertência real a crentes (Arminiana)', summary: 'Descreve cristãos genuínos que podem apostatar deliberadamente de Cristo, rejeitando o único sacrifício capaz de salvar.' },
      { name: 'Membros da comunidade não regenerados (Reformada)', summary: 'Descreve pessoas expostas às bênçãos externas da igreja que nunca nasceram de novo; o autor conclui no v. 9 esperando "coisas melhores, concernentes à salvação".' },
      { name: 'Advertência hipotética como meio de perseverança', summary: 'O aviso severo é real e funciona como o próprio instrumento pelo qual Deus guarda os eleitos de caírem.' }
    ]
  },
  {
    id: '1pe3_spirits_prison',
    testament: 'NT',
    refLabel: '1Pe 3:18–20',
    book: 60,
    ch: 3,
    v: 19,
    title: 'Pregação aos Espíritos em Prisão',
    question: 'Quando e a quem Cristo proclamou sua mensagem "aos espíritos em prisão"?',
    hypotheses: [
      { name: 'Proclamação de vitória a anjos caídos', summary: 'Após a ressurreição/ascensão, Cristo proclamou (kerysso) seu triunfo sobre os poderes espirituais rebeldes ligados a Gn 6.' },
      { name: 'Pregação de Cristo por meio de Noé', summary: 'Visão de Agostinho: o Espírito de Cristo pregou através de Noé aos homens incrédulos daquela geração, cujos espíritos estão agora em prisão.' },
      { name: 'Descida ao Hades entre a morte e a ressurreição', summary: 'Tradição patrística de que Cristo anunciou a redenção aos justos do AT que aguardavam o Messias.' }
    ]
  },
  {
    id: 'rev20_millennium',
    testament: 'NT',
    refLabel: 'Ap 20:1–6',
    book: 66,
    ch: 20,
    v: 1,
    title: 'Os Mil Anos (Milênio)',
    question: 'Como interpretar o reinado de mil anos de Cristo e dos santos em Apocalipse 20?',
    hypotheses: [
      { name: 'Amilenismo', summary: 'Os "mil anos" são simbólicos e representam toda a era da Igreja entre a primeira e a segunda vinda de Cristo, quando Satanás está restrito de impedir o avanço global do Evangelho.' },
      { name: 'Pré-milenismo', summary: 'Cristo retorna antes do milênio para estabelecer um reinado terreno literal de mil anos antes do juízo final.' },
      { name: 'Pós-milenismo', summary: 'O Evangelho transformará progressivamente as nações produzindo uma era prolongada de paz e justiça, culminando na volta de Cristo.' }
    ]
  }
];

function ensureEnigmasStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-enigmas-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-enigmas-styles';
  style.textContent = `
    .vs-enig-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .vs-enig-card {
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
      background: var(--bg-surface, #ffffff);
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .vs-enig-hyp-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .vs-enig-hyp {
      padding: 8px 10px;
      border-radius: 9px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.08));
      border-left: 3px solid var(--accent, #2561a0);
      background: var(--bg-app, #f7f5f0);
      font-size: 12.2px;
      line-height: 1.42;
    }
  `;
  document.head.appendChild(style);
}

export function renderEnigmasTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;
  ensureEnigmasStyles();

  let filterTest = 'all'; // 'all' | 'AT' | 'NT'
  let expandedId = ENIGMA_PASSAGES[0].id;

  function render() {
    const list = ENIGMA_PASSAGES.filter((e) => filterTest === 'all' || e.testament === filterTest);

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Passagens Enigmáticas &amp; Questões em Aberto</span>
          <span style="font-size:11.5px;color:var(--text-muted);">visão neutra das principais linhas exegéticas</span>
        </div>
        <div class="vs-seg-row">
          <button type="button" class="vs-chip-btn${filterTest === 'all' ? ' is-active' : ''}" data-enig-test="all">Todas (${ENIGMA_PASSAGES.length})</button>
          <button type="button" class="vs-chip-btn${filterTest === 'AT' ? ' is-active' : ''}" data-enig-test="AT">Antigo Testamento</button>
          <button type="button" class="vs-chip-btn${filterTest === 'NT' ? ' is-active' : ''}" data-enig-test="NT">Novo Testamento</button>
        </div>
      </section>

      <div class="vs-enig-list">
        ${list.map((item) => {
          const isOpen = expandedId === item.id;
          return `
            <article class="vs-enig-card">
              <div class="vs-card-head">
                <div style="flex:1;min-width:180px;cursor:pointer;" data-enig-toggle="${escapeHtml(item.id)}">
                  <div style="font-size:14px;font-weight:900;">${escapeHtml(item.title)}</div>
                  <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">${escapeHtml(item.question)}</div>
                </div>
                <div class="vs-seg-row">
                  <button type="button" class="vs-chip-btn is-active" data-enig-jump="${item.book}:${item.ch}:${item.v}" style="padding:3px 9px;font-size:11.5px;">&#128214; ${escapeHtml(item.refLabel)}</button>
                  <button type="button" class="vs-chip-btn" data-enig-toggle="${escapeHtml(item.id)}" style="padding:3px 9px;font-size:11.5px;">${isOpen ? 'Ocultar' : `${item.hypotheses.length} hipóteses`}</button>
                </div>
              </div>
              ${isOpen ? `
                <div class="vs-enig-hyp-list">
                  ${item.hypotheses.map((h, idx) => `
                    <div class="vs-enig-hyp">
                      <strong style="color:var(--accent);">${idx + 1}. ${escapeHtml(h.name)}:</strong> ${escapeHtml(h.summary)}
                    </div>
                  `).join('')}
                </div>
              ` : ''}
            </article>
          `;
        }).join('')}
      </div>
    `;

    containerEl.querySelectorAll('[data-enig-test]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filterTest = btn.getAttribute('data-enig-test') || 'all';
        render();
      });
    });

    containerEl.querySelectorAll('[data-enig-toggle]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.getAttribute('data-enig-toggle') || '';
        expandedId = expandedId === id ? '' : id;
        render();
      });
    });

    containerEl.querySelectorAll('[data-enig-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-enig-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}
