import { escapeHtml } from './visual-studio-renderers.js';

const PANELS = {
  beatitudes: {
    label: 'Bem-Aventuranças (Mt 5)',
    color: '#2563eb',
    ref: { book: 40, ch: 5, v: 3, lbl: 'Mt 5:3–12' },
    items: [
      { title: 'Humildes de espírito', sub: 'Deles é o Reino dos céus', note: 'Reconhecimento total da dependência espiritual diante de Deus (Mt 5:3).', v: 3 },
      { title: 'Os que choram', sub: 'Serão consolados', note: 'Tristeza genuína pelo pecado e pelo quebrantamento do mundo (Mt 5:4).', v: 4 },
      { title: 'Os mansos', sub: 'Herdarão a terra', note: 'Força sob controle, submissão serena à vontade de Deus (Mt 5:5).', v: 5 },
      { title: 'Fome e sede de justiça', sub: 'Serão fartos', note: 'Desejo ardente por retidão pessoal e justiça do Reino (Mt 5:6).', v: 6 },
      { title: 'Os misericordiosos', sub: 'Alcançarão misericórdia', note: 'Compaixão ativa pelos que sofrem e disposição para perdoar (Mt 5:7).', v: 7 },
      { title: 'Os limpos de coração', sub: 'Verão a Deus', note: 'Integridade interior e devoção sem duplicidade (Mt 5:8).', v: 8 },
      { title: 'Os pacificadores', sub: 'Filhos de Deus', note: 'Agentes de reconciliação entre Deus e o próximo (Mt 5:9).', v: 9 },
      { title: 'Perseguidos por causa da justiça', sub: 'Deles é o Reino dos céus', note: 'Fidelidade a Cristo mesmo diante de oposição (Mt 5:10).', v: 10 }
    ]
  },
  fruit: {
    label: 'Fruto do Espírito (Gl 5)',
    color: '#0d9488',
    ref: { book: 48, ch: 5, v: 22, lbl: 'Gl 5:22–23' },
    items: [
      { title: 'Amor (Agape)', sub: 'Entrega sacrificial', note: 'Busca ativa pelo bem do outro independentemente de mérito.', v: 22 },
      { title: 'Alegria (Chara)', sub: 'Gozo profundo', note: 'Contentamento enraizado em Deus acima das circunstâncias.', v: 22 },
      { title: 'Paz (Eirene)', sub: 'Inteireza e calma', note: 'Tranquilidade interior fruto da reconciliação com Deus.', v: 22 },
      { title: 'Longanimidade (Makrothymia)', sub: 'Paciência resiliente', note: 'Capacidade de suportar provocações sem explodir ou desistir.', v: 22 },
      { title: 'Benignidade (Chrestotes)', sub: 'Bondade gentil', note: 'Disposição acolhedora e útil no trato diário.', v: 22 },
      { title: 'Bondade (Agathosyne)', sub: 'Retidão prática', note: 'Generosidade moral traduzida em ações concretas.', v: 22 },
      { title: 'Fidelidade (Pistis)', sub: 'Confiabilidade', note: 'Lealdade firme a Deus e à palavra empenhada.', v: 22 },
      { title: 'Mansidão (Prautes)', sub: 'Humildade forte', note: 'Gentileza respeitosa mesmo ao corrigir ou liderar.', v: 23 },
      { title: 'Domínio próprio (Enkrateia)', sub: 'Autocontrole', note: 'Governo sobre impulsos, palavras e desejos pelo Espírito.', v: 23 }
    ]
  },
  armor: {
    label: 'Armadura de Deus (Ef 6)',
    color: '#7c3aed',
    ref: { book: 49, ch: 6, v: 10, lbl: 'Ef 6:10–18' },
    items: [
      { title: 'Cinto da Verdade', sub: 'Sustentação', note: 'Integridade e firmeza na verdade revelada contra o engano (Ef 6:14).', v: 14 },
      { title: 'Couraça da Justiça', sub: 'Proteção do coração', note: 'Justiça imputada de Cristo e vida íntegra (Ef 6:14).', v: 14 },
      { title: 'Calçados do Evangelho da Paz', sub: 'Prontidão', note: 'Estabilidade firme para avançar anunciando a paz de Cristo (Ef 6:15).', v: 15 },
      { title: 'Escudo da Fé', sub: 'Defesa móvel', note: 'Confiança ativa em Deus que apaga os dardos inflamados (Ef 6:16).', v: 16 },
      { title: 'Capacete da Salvação', sub: 'Proteção da mente', note: 'Certeza da salvação guardando os pensamentos contra o desânimo (Ef 6:17).', v: 17 },
      { title: 'Espada do Espírito', sub: 'Palavra de Deus', note: 'Única arma ofensiva: aplicação precisa das Escrituras (Ef 6:17).', v: 17 }
    ]
  }
};

export function renderDiscipleshipTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;
  let activeKey = 'beatitudes';

  function render() {
    const panel = PANELS[activeKey] || PANELS.beatitudes;

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Quadros de Discipulado e Ética do NT</span>
          <button type="button" class="vs-chip-btn is-active" data-disc-jump="${panel.ref.book}:${panel.ref.ch}:${panel.ref.v}" style="padding:3px 9px;font-size:11.5px;">&#128214; ${escapeHtml(panel.ref.lbl)}</button>
        </div>
        <div class="vs-seg-row">
          ${Object.entries(PANELS).map(([k, p]) => `
            <button type="button" class="vs-chip-btn${activeKey === k ? ' is-active' : ''}" data-disc-key="${k}" style="padding:4px 10px;font-size:11.8px;">
              ${escapeHtml(p.label)}
            </button>
          `).join('')}
        </div>
      </section>

      <section class="vs-card">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:9px;">
          ${panel.items.map((it, idx) => `
            <article style="padding:11px;border-radius:11px;border:1px solid var(--border,rgba(0,0,0,0.11));border-top:3px solid ${panel.color};background:var(--bg-app,#f7f5f0);display:flex;flex-direction:column;gap:4px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                <strong style="font-size:13.6px;color:${panel.color};">${idx + 1}. ${escapeHtml(it.title)}</strong>
                <button type="button" class="vs-chip-btn" data-disc-jump="${panel.ref.book}:${panel.ref.ch}:${it.v}" style="padding:2px 7px;font-size:10.8px;">v.${it.v}</button>
              </div>
              <div style="font-size:11.8px;font-weight:700;">${escapeHtml(it.sub)}</div>
              <div style="font-size:12px;color:var(--text-muted);line-height:1.38;">${escapeHtml(it.note)}</div>
            </article>
          `).join('')}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-disc-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeKey = btn.getAttribute('data-disc-key') || 'beatitudes';
        render();
      });
    });

    containerEl.querySelectorAll('[data-disc-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-disc-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}
