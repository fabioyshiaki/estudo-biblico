import { escapeHtml } from './visual-studio-renderers.js';

const STORAGE_KEY = 'estudo_biblico_trails_done_v1';

const THEMATIC_TRAILS = [
  {
    id: 'temple_presence',
    title: 'Trilha do Templo e da Presença de Deus',
    icon: '&#127963;&#65039;',
    color: '#2563eb',
    desc: 'Do Éden à Nova Jerusalém: como Deus habita com a humanidade ao longo da história da redenção.',
    steps: [
      { id: 'tp1', era: 'Criação', title: 'O Éden como santuário original', book: 1, ch: 2, v: 8, ref: 'Gn 2:8–15', note: 'Deus passeia com o ser humano no jardim; Adão é chamado a "cultivar e guardar" (mesmos verbos do serviço sacerdotal).' },
      { id: 'tp2', era: 'Êxodo', title: 'O Tabernáculo no deserto', book: 2, ch: 40, v: 34, ref: 'Êx 40:34–38', note: 'A glória do Senhor (Shekinah) enche a tenda móvel no centro do acampamento de Israel.' },
      { id: 'tp3', era: 'Monarquia', title: 'O Templo de Salomão', book: 11, ch: 8, v: 10, ref: '1Rs 8:10–13', note: 'A presença divina estabelece-se em Jerusalém, mas Salomão reconhece que nem os céus podem contê-la.' },
      { id: 'tp4', era: 'Exílio', title: 'A glória deixa o Templo e promete voltar', book: 26, ch: 10, v: 18, ref: 'Ez 10:18–19', note: 'Por causa da idolatria, a glória parte, mas Ezequiel 43 anuncia o retorno definitivo.' },
      { id: 'tp5', era: 'Evangelhos', title: 'Jesus "tabernacula" entre nós', book: 43, ch: 1, v: 14, ref: 'Jo 1:14', note: 'O Verbo se fez carne e armou tenda entre nós; em Jo 2:19–21, Jesus identifica seu corpo como o verdadeiro Templo.' },
      { id: 'tp6', era: 'Igreja', title: 'O crente e a Igreja como santuário do Espírito', book: 46, ch: 3, v: 16, ref: '1Co 3:16–17', note: 'Pelo Espírito Santo, a comunidade dos redimidos torna-se habitação de Deus.' },
      { id: 'tp7', era: 'Consumação', title: 'A Nova Jerusalém sem templo físico', book: 66, ch: 21, v: 22, ref: 'Ap 21:22', note: 'Não há templo na cidade, pois o Senhor Deus Todo-Poderoso e o Cordeiro são o seu santuário.' }
    ]
  },
  {
    id: 'covenants',
    title: 'Trilha das Grandes Alianças',
    icon: '&#128220;',
    color: '#0d9488',
    desc: 'A espinha dorsal da Bíblia: os pactos sucessivos pelos quais Deus revela e cumpre seu plano redentor.',
    steps: [
      { id: 'cv1', era: 'Dilúvio', title: 'Aliança com Noé (Preservação)', book: 1, ch: 9, v: 8, ref: 'Gn 9:8–17', note: 'Pacto universal com toda a criação; o arco nas nuvens como sinal de fidelidade.' },
      { id: 'cv2', era: 'Patriarcas', title: 'Aliança com Abraão (Promessa)', book: 1, ch: 12, v: 1, ref: 'Gn 12:1–3', note: 'Terra, descendência e bênção para todas as famílias da terra (confirmada em Gn 15 e 17).' },
      { id: 'cv3', era: 'Sinai', title: 'Aliança Mosaica (Lei e Sacerdócio)', book: 2, ch: 19, v: 5, ref: 'Êx 19:5–6', note: 'Israel constituído reino de sacerdotes e nação santa mediante a obediência à Lei.' },
      { id: 'cv4', era: 'Monarquia', title: 'Aliança Davídica (Reino Eterno)', book: 10, ch: 7, v: 12, ref: '2Sm 7:12–16', note: 'Promessa de um descendente de Davi cujo trono será estabelecido para sempre.' },
      { id: 'cv5', era: 'Profetas', title: 'Promessa da Nova Aliança', book: 24, ch: 31, v: 31, ref: 'Jr 31:31–34', note: 'A lei escrita no coração, perdão definitivo e conhecimento íntimo do Senhor.' },
      { id: 'cv6', era: 'Novo Testamento', title: 'Inauguração no sangue de Cristo', book: 42, ch: 22, v: 20, ref: 'Lc 22:20', note: 'Na Última Ceia, Jesus sela a Nova Aliança (exposta teologicamente em Hb 8–9).' }
    ]
  },
  {
    id: 'women_bible',
    title: 'Trilha das Mulheres na História da Redenção',
    icon: '&#127800;',
    color: '#7c3aed',
    desc: 'Personagens femininas decisivas na preservação do povo de Deus e no anúncio do Evangelho.',
    steps: [
      { id: 'wb1', era: 'Êxodo', title: 'Sifrá, Puá e Miriã', book: 2, ch: 1, v: 15, ref: 'Êx 1:15–21', note: 'Desobediência civil corajosa das parteiras hebreias para salvar os recém-nascidos.' },
      { id: 'wb2', era: 'Conquista', title: 'Raabe em Jericó', book: 6, ch: 2, v: 8, ref: 'Js 2:8–14', note: 'Fé de uma estrangeira que entra na genealogia do Messias (Mt 1:5).' },
      { id: 'wb3', era: 'Juízes', title: 'Débora, profetisa e juíza', book: 7, ch: 4, v: 4, ref: 'Jz 4:4–9', note: 'Liderança espiritual e estratégica de Israel no período dos juízes.' },
      { id: 'wb4', era: 'Juízes', title: 'Rute, a moabita fiel', book: 8, ch: 1, v: 16, ref: 'Rt 1:16–17', note: 'Lealdade sacrificial que preserva a linhagem de Davi.' },
      { id: 'wb5', era: 'Exílio', title: 'Ester diante do império persa', book: 17, ch: 4, v: 14, ref: 'Et 4:14–16', note: 'Coragem intercessória que livra o povo judeu da destruição.' },
      { id: 'wb6', era: 'Evangelhos', title: 'Maria de Nazaré (Magnificat)', book: 42, ch: 1, v: 46, ref: 'Lc 1:46–55', note: 'Submissão confiante e cântico teológico sobre a inversão dos valores do Reino.' },
      { id: 'wb7', era: 'Ressurreição', title: 'Maria Madalena, primeira testemunha', book: 43, ch: 20, v: 16, ref: 'Jo 20:16–18', note: 'Primeira a ver o Cristo ressurreto e enviada para anunciar aos apóstolos.' },
      { id: 'wb8', era: 'Igreja', title: 'Lídia, Priscila e Febe', book: 44, ch: 16, v: 14, ref: 'At 16:14–15', note: 'Pioneirismo missionário, ensino teológico (At 18:26) e serviço diaconal (Rm 16:1–2).' }
    ]
  },
  {
    id: 'great_prayers',
    title: 'Trilha das Grandes Orações da Bíblia',
    icon: '&#128591;',
    color: '#d97706',
    desc: 'Modelos bíblicos de intercessão, confissão, adoração e entrega em momentos decisivos.',
    steps: [
      { id: 'pr1', era: 'Patriarcas', title: 'Intercessão de Abraão por Sodoma', book: 1, ch: 18, v: 23, ref: 'Gn 18:23–33', note: 'Ousadia reverente apelando à justiça do Juiz de toda a terra.' },
      { id: 'pr2', era: 'Êxodo', title: 'Moisés intercede após o bezerro de ouro', book: 2, ch: 32, v: 11, ref: 'Êx 32:11–14', note: 'Oração baseada no caráter de Deus e nas promessas feitas aos patriarcas.' },
      { id: 'pr3', era: 'Monarquia', title: 'Oração de Ana em Siló', book: 9, ch: 1, v: 10, ref: '1Sm 1:10–18', note: 'Derramamento sincero da alma em angústia seguido do cântico de 1Sm 2.' },
      { id: 'pr4', era: 'Salmos', title: 'Confissão de Davi (Salmo 51)', book: 19, ch: 51, v: 1, ref: 'Sl 51:1–12', note: 'Arrependimento profundo buscando coração puro e espírito renovado.' },
      { id: 'pr5', era: 'Exílio', title: 'Confissão nacional de Daniel', book: 27, ch: 9, v: 3, ref: 'Dn 9:3–19', note: 'Oração motivada pela leitura das Escrituras (profecia de Jeremias).' },
      { id: 'pr6', era: 'Evangelhos', title: 'O Pai Nosso', book: 40, ch: 6, v: 9, ref: 'Mt 6:9–13', note: 'Estrutura modelo de oração: glória de Deus, Reino e necessidades diárias.' },
      { id: 'pr7', era: 'Paixão', title: 'Oração Sacerdotal de Jesus', book: 43, ch: 17, v: 1, ref: 'Jo 17:1–26', note: 'Jesus ora pela santificação, proteção e unidade dos discípulos de todas as gerações.' },
      { id: 'pr8', era: 'Epístolas', title: 'Oração de Paulo pela plenitude em Cristo', book: 49, ch: 3, v: 14, ref: 'Ef 3:14–21', note: 'Clamor para compreender a largura, o comprimento, a altura e a profundidade do amor de Cristo.' }
    ]
  }
];

function loadDoneSet() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (err) {
    return new Set();
  }
}

function saveDoneSet(set) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(set)));
  } catch (err) { /* noop */ }
}

function ensureTrailsStyles() {
  if (typeof document === 'undefined' || document.getElementById('vs-trails-styles')) return;
  const style = document.createElement('style');
  style.id = 'vs-trails-styles';
  style.textContent = `
    .vs-trail-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .vs-trail-step {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 10px 11px;
      border-radius: 11px;
      border: 1px solid var(--border, rgba(0, 0, 0, 0.1));
      border-left-width: 4px;
      background: var(--bg-app, #f7f5f0);
    }
    .vs-trail-step.is-done {
      opacity: 0.78;
    }
    .vs-trail-chk {
      width: 22px;
      height: 22px;
      border-radius: 999px;
      border: 2px solid var(--border, rgba(0, 0, 0, 0.28));
      background: var(--bg-surface, #ffffff);
      color: #ffffff;
      font-size: 12px;
      font-weight: 900;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
      margin-top: 2px;
    }
    .vs-trail-chk.is-done {
      border-color: #059669;
      background: #059669;
    }
    .vs-trail-content {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .vs-trail-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      flex-wrap: wrap;
    }
  `;
  document.head.appendChild(style);
}

export function renderTrailsTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;
  ensureTrailsStyles();

  let activeTrailId = THEMATIC_TRAILS[0].id;
  const doneSet = loadDoneSet();

  function render() {
    const trail = THEMATIC_TRAILS.find((t) => t.id === activeTrailId) || THEMATIC_TRAILS[0];
    const doneCount = trail.steps.filter((s) => doneSet.has(s.id)).length;
    const totalCount = trail.steps.length;
    const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-title">Trilhas Guiadas de Leitura Temática</div>
        <div class="vs-seg-row">
          ${THEMATIC_TRAILS.map((t) => `
            <button type="button" class="vs-chip-btn${t.id === trail.id ? ' is-active' : ''}" data-trail-id="${escapeHtml(t.id)}">
              ${t.icon} ${escapeHtml(t.title.replace(/^Trilha d[ao]s?\s+/i, ''))}
            </button>
          `).join('')}
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-head">
          <div>
            <div style="font-size:15px;font-weight:900;color:${trail.color};">${trail.icon} ${escapeHtml(trail.title)}</div>
            <div style="font-size:12.2px;color:var(--text-muted);margin-top:2px;">${escapeHtml(trail.desc)}</div>
          </div>
          <span class="vs-chip-btn" style="cursor:default;font-weight:800;">${doneCount}/${totalCount} (${pct}%)</span>
        </div>
        <div class="vs-progress-track" style="max-width:none;">
          <div class="vs-progress-fill" style="width:${pct}%;background:${trail.color};"></div>
        </div>

        <div class="vs-trail-list">
          ${trail.steps.map((st, idx) => {
            const isDone = doneSet.has(st.id);
            return `
              <div class="vs-trail-step${isDone ? ' is-done' : ''}" style="border-left-color:${trail.color};">
                <button type="button" class="vs-trail-chk${isDone ? ' is-done' : ''}" data-trail-toggle="${escapeHtml(st.id)}" title="Marcar etapa como concluída">
                  ${isDone ? '&#10003;' : idx + 1}
                </button>
                <div class="vs-trail-content">
                  <div class="vs-trail-head">
                    <div>
                      <span style="font-size:10.5px;font-weight:800;text-transform:uppercase;color:${trail.color};">${escapeHtml(st.era)}</span>
                      <div style="font-size:13.5px;font-weight:800;">${escapeHtml(st.title)}</div>
                    </div>
                    <button type="button" class="vs-chip-btn is-active" data-trail-jump="${st.book}:${st.ch}:${st.v}" style="padding:3px 9px;font-size:11.5px;">
                      &#128214; ${escapeHtml(st.ref)}
                    </button>
                  </div>
                  <div style="font-size:12.2px;line-height:1.4;color:var(--text-muted);">${escapeHtml(st.note)}</div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-trail-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTrailId = btn.getAttribute('data-trail-id') || THEMATIC_TRAILS[0].id;
        render();
      });
    });

    containerEl.querySelectorAll('[data-trail-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-trail-toggle') || '';
        if (!id) return;
        if (doneSet.has(id)) doneSet.delete(id);
        else doneSet.add(id);
        saveDoneSet(doneSet);
        render();
      });
    });

    containerEl.querySelectorAll('[data-trail-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-trail-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}
