import { escapeHtml } from './visual-studio-renderers.js';

const THEOLOGICAL_AXES = [
  {
    id: 'sovereignty_responsibility',
    title: 'Soberania Divina × Responsabilidade Humana',
    leftLabel: 'Soberania de Deus',
    rightLabel: 'Responsabilidade Humana',
    leftColor: '#2563eb',
    rightColor: '#d97706',
    synthesis: 'A Escritura afirma sem contradição que Deus governa soberanamente a história e a salvação, enquanto chama o ser humano a decidir, arrepender-se e prestar contas de seus atos.',
    points: [
      { pos: 10, label: 'Ef 1:4–11', book: 49, ch: 1, v: 4, note: 'Eleitos antes da fundação do mundo segundo o propósito daquele que faz todas as coisas.' },
      { pos: 18, label: 'Rm 9:15–21', book: 45, ch: 9, v: 15, note: 'A misericórdia divina não depende de quem quer ou corre, mas de Deus.' },
      { pos: 35, label: 'Jo 6:37–44', book: 43, ch: 6, v: 37, note: 'Todo o que o Pai dá virá a Jesus, e o que vem jamais será lançado fora.' },
      { pos: 50, label: 'Fp 2:12–13', book: 50, ch: 2, v: 12, note: 'Ponto de síntese: desenvolvei a vossa salvação, porque Deus é quem efetua em vós o querer e o realizar.' },
      { pos: 55, label: 'At 2:23', book: 44, ch: 2, v: 23, note: 'Jesus foi entregue pelo determinado desígnio de Deus, mas morto por mãos humanas responsáveis.' },
      { pos: 78, label: 'Js 24:15', book: 6, ch: 24, v: 15, note: 'Escolhei hoje a quem sirvais.' },
      { pos: 90, label: 'Ap 22:17', book: 66, ch: 22, v: 17, note: 'Quem quiser, receba de graça a água da vida.' }
    ]
  },
  {
    id: 'faith_works',
    title: 'Fé Salvífica × Obras Frutíferas',
    leftLabel: 'Justificação pela Fé',
    rightLabel: 'Evidência pelas Obras',
    leftColor: '#0d9488',
    rightColor: '#7c3aed',
    synthesis: 'Paulo combate o legalismo (obras como mérito para ser salvo); Tiago combate a fé morta (crença meramente intelectual sem transformação prática). A raiz é a graça; o fruto são as obras.',
    points: [
      { pos: 10, label: 'Rm 3:28', book: 45, ch: 3, v: 28, note: 'O homem é justificado pela fé, independentemente das obras da lei.' },
      { pos: 20, label: 'Rm 4:5', book: 45, ch: 4, v: 5, note: 'Ao que não trabalha, mas crê naquele que justifica o ímpio, a sua fé lhe é atribuída como justiça.' },
      { pos: 45, label: 'Ef 2:8–10', book: 49, ch: 2, v: 8, note: 'Salvos pela graça, mediante a fé (não de obras), criados em Cristo Jesus para boas obras.' },
      { pos: 55, label: 'Gl 5:6', book: 48, ch: 5, v: 6, note: 'O que vale é a fé que atua pelo amor.' },
      { pos: 78, label: 'Tg 2:17–18', book: 59, ch: 2, v: 17, note: 'A fé, se não tiver obras, por si só está morta.' },
      { pos: 88, label: 'Mt 7:16–21', book: 40, ch: 7, v: 16, note: 'Pelos seus frutos os conhecereis.' }
    ]
  },
  {
    id: 'justice_mercy',
    title: 'Justiça e Santidade × Misericórdia e Graça',
    leftLabel: 'Justiça / Juízo',
    rightLabel: 'Misericórdia / Perdão',
    leftColor: '#e11d48',
    rightColor: '#059669',
    synthesis: 'Deus não anula sua justiça para perdoar nem suspende sua misericórdia para julgar: na cruz de Cristo, justiça e misericórdia se encontram plenamente.',
    points: [
      { pos: 14, label: 'Na 1:2–3', book: 34, ch: 1, v: 3, note: 'O Senhor é tardio em irar-se, mas jamais inocenta o culpado.' },
      { pos: 25, label: 'Hb 12:29', book: 58, ch: 12, v: 29, note: 'O nosso Deus é fogo consumidor.' },
      { pos: 48, label: 'Êx 34:6–7', book: 2, ch: 34, v: 6, note: 'Autodeclaração divina: compassivo e clemente, que perdoa a iniquidade, mas não inocenta o culpado.' },
      { pos: 52, label: 'Rm 3:25–26', book: 45, ch: 3, v: 26, note: 'Na cruz, Deus se mostra ao mesmo tempo justo e justificador daquele que tem fé em Jesus.' },
      { pos: 76, label: 'Sl 103:8–12', book: 19, ch: 103, v: 8, note: 'Não nos trata segundo os nossos pecados; afasta de nós as transgressões.' },
      { pos: 88, label: 'Mq 7:18–19', book: 33, ch: 7, v: 18, note: 'Deus tem prazer na misericórdia e lança os pecados nas profundezas do mar.' }
    ]
  },
  {
    id: 'already_notyet',
    title: 'Reino "Já" Presente × Reino "Ainda Não" Consumado',
    leftLabel: 'Já Inaugurado',
    rightLabel: 'Ainda Não Consumado',
    leftColor: '#0284c7',
    rightColor: '#9333ea',
    synthesis: 'Com a primeira vinda de Cristo, o Reino de Deus já irrompeu na história; porém, a eliminação definitiva do mal, da dor e da morte aguarda a sua volta.',
    points: [
      { pos: 14, label: 'Lc 11:20', book: 42, ch: 11, v: 20, note: 'Se expulso demônios pelo dedo de Deus, certamente é chegado o Reino de Deus sobre vós.' },
      { pos: 24, label: 'Cl 1:13', book: 51, ch: 1, v: 13, note: 'Ele já nos libertou do império das trevas e nos transportou para o Reino do Filho.' },
      { pos: 50, label: 'Rm 8:22–25', book: 45, ch: 8, v: 23, note: 'Já temos as primícias do Espírito, mas ainda gememos aguardando a redenção do nosso corpo.' },
      { pos: 56, label: '1Jo 3:2', book: 62, ch: 3, v: 2, note: 'Agora já somos filhos de Deus, mas ainda não se manifestou o que haveremos de ser.' },
      { pos: 80, label: '1Co 15:24–26', book: 46, ch: 15, v: 24, note: 'O último inimigo a ser destruído no fim é a morte.' },
      { pos: 90, label: 'Ap 21:1–4', book: 66, ch: 21, v: 4, note: 'Novo céu e nova terra, onde não haverá mais morte, luto nem dor.' }
    ]
  },
  {
    id: 'transcendence_immanence',
    title: 'Transcendência × Imanência de Deus',
    leftLabel: 'Deus Exaltado / Distinto',
    rightLabel: 'Deus Próximo / Presente',
    leftColor: '#4f46e5',
    rightColor: '#0d9488',
    synthesis: 'Deus é infinitamente acima da criação e inacessível em sua glória, mas escolhe habitar pessoalmente com o humilde e o contrito de espírito.',
    points: [
      { pos: 12, label: '1Tm 6:16', book: 54, ch: 6, v: 16, note: 'Habita em luz inacessível, a quem homem algum jamais viu.' },
      { pos: 22, label: 'Is 55:8–9', book: 23, ch: 55, v: 9, note: 'Assim como os céus são mais altos que a terra, assim são os meus caminhos.' },
      { pos: 50, label: 'Is 57:15', book: 23, ch: 57, v: 15, note: 'Habito no alto e santo lugar, mas habito também com o contrito e abatido de espírito.' },
      { pos: 54, label: 'Jr 23:23–24', book: 24, ch: 23, v: 23, note: 'Acaso sou Deus apenas de perto e não também de longe?' },
      { pos: 80, label: 'Sl 139:7–10', book: 19, ch: 139, v: 7, note: 'Para onde me ausentarei do teu Espírito? Mesmo nas extremidades, tua mão me guia.' },
      { pos: 88, label: 'Mt 28:20', book: 40, ch: 28, v: 20, note: 'Eis que estou convosco todos os dias até a consumação do século.' }
    ]
  },
  {
    id: 'law_grace',
    title: 'Lei de Moisés × Graça em Cristo',
    leftLabel: 'Continuidade / Valor da Lei',
    rightLabel: 'Liberdade na Graça',
    leftColor: '#b45309',
    rightColor: '#2563eb',
    synthesis: 'A Lei é santa, justa e boa como revelação do caráter de Deus e pedagogo que conduz a Cristo, mas incapaz de salvar; em Cristo, o crente cumpre a lei pelo Espírito.',
    points: [
      { pos: 15, label: 'Mt 5:17–18', book: 40, ch: 5, v: 17, note: 'Não vim revogar a Lei ou os Profetas, mas cumprir.' },
      { pos: 26, label: 'Rm 7:12', book: 45, ch: 7, v: 12, note: 'A lei em si mesma é santa, e o mandamento é santo, justo e bom.' },
      { pos: 48, label: 'Rm 8:3–4', book: 45, ch: 8, v: 4, note: 'O que era impossível à lei, Deus fez enviando seu Filho, para que a justiça da lei se cumprisse em nós.' },
      { pos: 55, label: 'Gl 3:24–25', book: 48, ch: 3, v: 24, note: 'A lei serviu de aio (pedagogo) para nos conduzir a Cristo.' },
      { pos: 78, label: 'Rm 6:14', book: 45, ch: 6, v: 14, note: 'Não estais debaixo da lei, e sim da graça.' },
      { pos: 88, label: 'Gl 5:1', book: 48, ch: 5, v: 1, note: 'Para a liberdade foi que Cristo nos libertou.' }
    ]
  }
];

function ensureCompassStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-compass-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-compass-styles';
  style.textContent = `
    .vs-comp-track-wrap {
      padding: 14px 10px 8px;
      border-radius: 12px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .vs-comp-poles {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      font-size: 12px;
      font-weight: 800;
    }
    .vs-comp-bar {
      position: relative;
      height: 14px;
      border-radius: 999px;
      margin: 14px 8px 18px;
    }
    .vs-comp-mid-mark {
      position: absolute;
      left: 50%;
      top: -6px;
      bottom: -6px;
      width: 2px;
      background: var(--text-muted, #64748b);
      opacity: 0.45;
      transform: translateX(-50%);
    }
    .vs-comp-pin {
      position: absolute;
      top: 50%;
      transform: translate(-50%, -50%);
      width: 20px;
      height: 20px;
      border-radius: 999px;
      border: 2.5px solid var(--bg-surface, #ffffff);
      background: var(--accent, #2561a0);
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.24);
      cursor: pointer;
      transition: transform 0.14s ease;
    }
    .vs-comp-pin.is-active {
      transform: translate(-50%, -50%) scale(1.28);
      z-index: 3;
    }
    .vs-comp-synthesis {
      padding: 10px 12px;
      border-radius: 10px;
      border-left: 4px solid var(--accent, #2561a0);
      background: var(--bg-app, #f7f5f0);
      font-size: 12.6px;
      line-height: 1.45;
    }
    .vs-comp-points-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
      gap: 8px;
    }
    .vs-comp-point-card {
      padding: 10px;
      border-radius: 10px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      background: var(--bg-app, #f7f5f0);
      display: flex;
      flex-direction: column;
      gap: 5px;
      cursor: pointer;
      text-align: left;
      color: var(--text-main, #1f242b);
    }
    .vs-comp-point-card.is-active {
      border-color: var(--accent, #2561a0);
      background: var(--bg-surface, #ffffff);
      box-shadow: 0 0 0 2px rgba(37, 97, 160, 0.2);
    }
  `;
  document.head.appendChild(style);
}

export function renderCompassTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;
  ensureCompassStyles();

  let activeAxisId = THEOLOGICAL_AXES[0].id;
  let activePointIdx = 3;

  function render() {
    const axis = THEOLOGICAL_AXES.find((a) => a.id === activeAxisId) || THEOLOGICAL_AXES[0];
    if (activePointIdx >= axis.points.length) activePointIdx = 0;
    const selPt = axis.points[activePointIdx] || axis.points[0];

    const pinsHtml = axis.points.map((pt, idx) => {
      const isAct = idx === activePointIdx;
      const bg = pt.pos <= 35 ? axis.leftColor : (pt.pos >= 65 ? axis.rightColor : '#0f766e');
      return `<button type="button" class="vs-comp-pin${isAct ? ' is-active' : ''}" data-comp-pt="${idx}" style="left:${pt.pos}%;background:${bg};" title="${escapeHtml(pt.label)}"></button>`;
    }).join('');

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-title">Bússola de Tensões Teológicas</div>
        <div class="vs-seg-row">
          ${THEOLOGICAL_AXES.map((a) => `
            <button type="button" class="vs-chip-btn${a.id === axis.id ? ' is-active' : ''}" data-comp-axis="${escapeHtml(a.id)}" style="padding:4px 10px;font-size:11.8px;">
              ${escapeHtml(a.title)}
            </button>
          `).join('')}
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-title">${escapeHtml(axis.title)}</div>

        <div class="vs-comp-track-wrap">
          <div class="vs-comp-poles">
            <span style="color:${axis.leftColor};">&larr; ${escapeHtml(axis.leftLabel)}</span>
            <span style="font-size:11px;color:var(--text-muted);">Síntese</span>
            <span style="color:${axis.rightColor};">${escapeHtml(axis.rightLabel)} &rarr;</span>
          </div>
          <div class="vs-comp-bar" style="background:linear-gradient(90deg, ${axis.leftColor}, #0f766e 50%, ${axis.rightColor});">
            <span class="vs-comp-mid-mark"></span>
            ${pinsHtml}
          </div>
          ${selPt ? `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:4px;border-top:1px solid var(--border,rgba(0,0,0,0.08));">
              <div style="font-size:12.6px;line-height:1.4;flex:1;min-width:200px;">
                <strong style="color:var(--accent);">${escapeHtml(selPt.label)}:</strong> ${escapeHtml(selPt.note)}
              </div>
              <button type="button" class="vs-chip-btn is-active" data-comp-jump="${selPt.book}:${selPt.ch}:${selPt.v}">
                &#128214; Ler ${escapeHtml(selPt.label)}
              </button>
            </div>
          ` : ''}
        </div>

        <div class="vs-comp-synthesis">
          <strong>Equilíbrio bíblico:</strong> ${escapeHtml(axis.synthesis)}
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-title">Versículos-Chave no Espectro (${axis.points.length})</div>
        <div class="vs-comp-points-grid">
          ${axis.points.map((pt, idx) => {
            const isAct = idx === activePointIdx;
            const zone = pt.pos <= 35 ? axis.leftLabel : (pt.pos >= 65 ? axis.rightLabel : 'Síntese / Equilíbrio');
            return `
              <div class="vs-comp-point-card${isAct ? ' is-active' : ''}" data-comp-pt="${idx}">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                  <strong style="font-size:13px;color:var(--accent);">${escapeHtml(pt.label)}</strong>
                  <button type="button" class="vs-chip-btn" data-comp-jump="${pt.book}:${pt.ch}:${pt.v}" style="padding:2px 7px;font-size:11px;">Abrir</button>
                </div>
                <span style="font-size:10.8px;font-weight:700;color:var(--text-muted);">${escapeHtml(zone)}</span>
                <div style="font-size:12px;line-height:1.38;">${escapeHtml(pt.note)}</div>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-comp-axis]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeAxisId = btn.getAttribute('data-comp-axis') || THEOLOGICAL_AXES[0].id;
        activePointIdx = 0;
        render();
      });
    });

    containerEl.querySelectorAll('[data-comp-pt]').forEach((el) => {
      el.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-comp-jump]')) return;
        activePointIdx = Number(el.getAttribute('data-comp-pt')) || 0;
        render();
      });
    });

    containerEl.querySelectorAll('[data-comp-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-comp-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}
