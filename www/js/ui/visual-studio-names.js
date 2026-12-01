import { escapeHtml } from './visual-studio-renderers.js';

const NAME_GROUPS = [
  { id: 'all', label: 'Todos', color: '#2561a0' },
  { id: 'ot_primary', label: 'Nomes de Deus (AT)', color: '#2563eb' },
  { id: 'ot_compound', label: 'Compostos de YHWH', color: '#0d9488' },
  { id: 'nt_christ', label: 'Títulos de Cristo (NT)', color: '#7c3aed' },
  { id: 'nt_iam', label: 'Os 7 "Eu Sou" (João)', color: '#e11d48' }
];

const NAMES_DATA = [
  { group: 'ot_primary', name: 'Elohim', orig: 'אֱלֹהִים', strong: 'H430', meaning: 'Deus Criador e Todo-Poderoso', note: 'Forma plural de majestade usada desde o primeiro versículo da Bíblia para destacar poder e soberania.', ref: { book: 1, ch: 1, v: 1, lbl: 'Gn 1:1' } },
  { group: 'ot_primary', name: 'YHWH (Yahweh / SENHOR)', orig: 'יְהוָה', strong: 'H3068', meaning: 'Eu Sou o que Sou (Eterno e Fiel)', note: 'Nome pessoal da Aliança revelado a Moisés na sarça ardente; expressa autoexistência e fidelidade.', ref: { book: 2, ch: 3, v: 14, lbl: 'Êx 3:14–15' } },
  { group: 'ot_primary', name: 'El Elyon', orig: 'אֵל עֶלְיוֹן', strong: 'H5945', meaning: 'Deus Altíssimo', note: 'Exalta a supremacia absoluta de Deus acima de todos os reinos e divindades pagãs.', ref: { book: 1, ch: 14, v: 18, lbl: 'Gn 14:18–20' } },
  { group: 'ot_primary', name: 'El Shaddai', orig: 'אֵל שַׁדַּי', strong: 'H7706', meaning: 'Deus Todo-Poderoso / Suficiente', note: 'Nome associado às promessas patriarcais de fecundidade e proteção.', ref: { book: 1, ch: 17, v: 1, lbl: 'Gn 17:1' } },
  { group: 'ot_primary', name: 'Adonai', orig: 'אֲדֹנָי', strong: 'H136', meaning: 'Senhor / Mestre Soberano', note: 'Destaca a autoridade e senhorio de Deus sobre o seu povo.', ref: { book: 23, ch: 6, v: 1, lbl: 'Is 6:1' } },
  { group: 'ot_primary', name: 'El Roi', orig: 'אֵל רֳאִי', strong: 'H7210', meaning: 'O Deus que me vê', note: 'Proclamado por Agar no deserto ao experimentar o cuidado pessoal de Deus.', ref: { book: 1, ch: 16, v: 13, lbl: 'Gn 16:13' } },

  { group: 'ot_compound', name: 'YHWH Jireh', orig: 'יְהוָה יִרְאֶה', strong: 'H3070', meaning: 'O Senhor Proverá', note: 'Nome dado por Abraão no monte Moriá quando Deus proveu o carneiro no lugar de Isaque.', ref: { book: 1, ch: 22, v: 14, lbl: 'Gn 22:14' } },
  { group: 'ot_compound', name: 'YHWH Rapha', orig: 'יְהוָה רֹפְאֶךָ', strong: 'H7495', meaning: 'O Senhor que Sara', note: 'Revelado nas águas amargas de Mara como garantia de restauração física e espiritual.', ref: { book: 2, ch: 15, v: 26, lbl: 'Êx 15:26' } },
  { group: 'ot_compound', name: 'YHWH Nissi', orig: 'יְהוָה נִסִּי', strong: 'H3071', meaning: 'O Senhor é a minha Bandeira', note: 'Altar erguido por Moisés após a vitória sobre Amaleque.', ref: { book: 2, ch: 17, v: 15, lbl: 'Êx 17:15' } },
  { group: 'ot_compound', name: 'YHWH Shalom', orig: 'יְהוָה שָׁלוֹם', strong: 'H3073', meaning: 'O Senhor é Paz', note: 'Altar construído por Gideão em Ofra após o encontro com o Anjo do Senhor.', ref: { book: 7, ch: 6, v: 24, lbl: 'Jz 6:24' } },
  { group: 'ot_compound', name: 'YHWH Rohi', orig: 'יְהוָה רֹעִי', strong: 'H7462', meaning: 'O Senhor é o meu Pastor', note: 'Expressa direção, provisão e cuidado íntimo de Deus pelo seu rebanho.', ref: { book: 19, ch: 23, v: 1, lbl: 'Sl 23:1' } },
  { group: 'ot_compound', name: 'YHWH Tsidkenu', orig: 'יְהוָה צִדְקֵנוּ', strong: 'H3072', meaning: 'O Senhor Justiça Nossa', note: 'Título messiânico do Renovo justo de Davi que trará salvação definitiva.', ref: { book: 24, ch: 23, v: 6, lbl: 'Jr 23:6' } },
  { group: 'ot_compound', name: 'YHWH Shammah', orig: 'יְהוָה שָׁמָּה', strong: 'H3074', meaning: 'O Senhor Está Ali', note: 'Nome final da cidade restaurada na visão de Ezequiel: a presença permanente de Deus.', ref: { book: 26, ch: 48, v: 35, lbl: 'Ez 48:35' } },
  { group: 'ot_compound', name: 'YHWH Sabaoth', orig: 'יְהוָה צְבָאוֹת', strong: 'H6635', meaning: 'Senhor dos Exércitos', note: 'Comandante supremo das hostes celestiais e da história.', ref: { book: 9, ch: 1, v: 3, lbl: '1Sm 1:3' } },

  { group: 'nt_christ', name: 'Christos (Messias)', orig: 'Χριστός', strong: 'G5547', meaning: 'O Ungido (Rei, Sacerdote e Profeta)', note: 'Tradução grega de Mashiach; identifica Jesus como o Libertador prometido no AT.', ref: { book: 40, ch: 16, v: 16, lbl: 'Mt 16:16' } },
  { group: 'nt_christ', name: 'Logos (Verbo)', orig: 'Λόγος', strong: 'G3056', meaning: 'A Palavra eterna de Deus', note: 'Revela a preexistência divina de Cristo como agente da criação e revelação plena do Pai.', ref: { book: 43, ch: 1, v: 1, lbl: 'Jo 1:1–14' } },
  { group: 'nt_christ', name: 'Kyrios (Senhor)', orig: 'Κύριος', strong: 'G2962', meaning: 'Senhor Soberano', note: 'Mesmo termo usado na Septuaginta para YHWH; confissão central da fé cristã primitiva.', ref: { book: 50, ch: 2, v: 11, lbl: 'Fp 2:9–11' } },
  { group: 'nt_christ', name: 'Filho do Homem', orig: 'Υἱὸς τοῦ ἀνθρώπου', strong: 'G5207', meaning: 'O Representante Celestial (Dn 7:13)', note: 'Título favorito de Jesus para si mesmo, unindo humildade humana e autoridade escatológica.', ref: { book: 41, ch: 10, v: 45, lbl: 'Mc 10:45' } },
  { group: 'nt_christ', name: 'Cordeiro de Deus', orig: 'Ἀμνὸς τοῦ Θεοῦ', strong: 'G286', meaning: 'Sacrifício perfeito que tira o pecado', note: 'Conecta Jesus ao cordeiro pascal (Êx 12) e ao Servo Sofredor (Is 53).', ref: { book: 43, ch: 1, v: 29, lbl: 'Jo 1:29' } },
  { group: 'nt_christ', name: 'Alfa e Ômega', orig: 'Τὸ Ἄλφα καὶ τὸ Ὦ', strong: 'G1', meaning: 'O Princípio e o Fim', note: 'Declaração de eternidade e soberania absoluta sobre o início e a consumação da história.', ref: { book: 66, ch: 22, v: 13, lbl: 'Ap 22:13' } },

  { group: 'nt_iam', name: 'Eu sou o Pão da Vida', orig: 'Ἐγώ εἰμι ὁ ἄρτος τῆς ζωῆς', strong: 'G740', meaning: 'Sustento espiritual pleno', note: 'Contrasta o maná temporário do deserto com a vida eterna que Jesus oferece.', ref: { book: 43, ch: 6, v: 35, lbl: 'Jo 6:35' } },
  { group: 'nt_iam', name: 'Eu sou a Luz do Mundo', orig: 'Τὸ φῶς τοῦ κόσμου', strong: 'G5457', meaning: 'Revelação e direção nas trevas', note: 'Proclamado durante a Festa dos Tabernáculos, quando grandes candelabros iluminavam o Templo.', ref: { book: 43, ch: 8, v: 12, lbl: 'Jo 8:12' } },
  { group: 'nt_iam', name: 'Eu sou a Porta', orig: 'Ἡ θύρα τῶν προβάτων', strong: 'G2374', meaning: 'Único acesso à salvação e segurança', note: 'O pastor dormia na entrada do aprisco, servindo literalmente de porta para as ovelhas.', ref: { book: 43, ch: 10, v: 9, lbl: 'Jo 10:7–9' } },
  { group: 'nt_iam', name: 'Eu sou o Bom Pastor', orig: 'Ὁ ποιμὴν ὁ καλός', strong: 'G4166', meaning: 'Cuidado sacrificial pelo rebanho', note: 'Cumpre Ez 34 e Sl 23: o bom pastor dá a própria vida pelas ovelhas.', ref: { book: 43, ch: 10, v: 11, lbl: 'Jo 10:11' } },
  { group: 'nt_iam', name: 'Eu sou a Ressurreição e a Vida', orig: 'Ἡ ἀνάστασις καὶ ἡ ζωή', strong: 'G386', meaning: 'Poder absoluto sobre a morte', note: 'Declarado a Marta antes de ressuscitar Lázaro em Betânia.', ref: { book: 43, ch: 11, v: 25, lbl: 'Jo 11:25' } },
  { group: 'nt_iam', name: 'Eu sou o Caminho, a Verdade e a Vida', orig: 'Ἡ ὁδὸς καὶ ἡ ἀλήθεια', strong: 'G3598', meaning: 'Mediação exclusiva até o Pai', note: 'Resposta consoladora a Tomé na noite anterior à crucificação.', ref: { book: 43, ch: 14, v: 6, lbl: 'Jo 14:6' } },
  { group: 'nt_iam', name: 'Eu sou a Videira Verdadeira', orig: 'Ἡ ἄμπελος ἡ ἀληθινή', strong: 'G288', meaning: 'Fonte vital de comunhão e fruto', note: 'Cumpre a metáfora de Israel como vinha (Is 5; Sl 80): permanecer em Cristo gera fruto.', ref: { book: 43, ch: 15, v: 1, lbl: 'Jo 15:1–5' } }
];

export function renderNamesTab(containerEl, {
  onNavigateVerse = null,
  onLookupDictionary = null
} = {}) {
  if (!containerEl) return;

  let activeGroup = 'all';

  function render() {
    const filtered = NAMES_DATA.filter((n) => activeGroup === 'all' || n.group === activeGroup);
    const groupMap = new Map(NAME_GROUPS.map((g) => [g.id, g]));

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-title">Nomes e Títulos de Deus e de Cristo (${NAMES_DATA.length})</div>
        <div class="vs-seg-row">
          ${NAME_GROUPS.map((g) => `
            <button type="button" class="vs-chip-btn${activeGroup === g.id ? ' is-active' : ''}" data-name-grp="${g.id}" style="padding:4px 10px;font-size:11.8px;">
              ${escapeHtml(g.label)}
            </button>
          `).join('')}
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Exibindo ${filtered.length} título(s)</span>
          <span style="font-size:11.5px;color:var(--text-muted);">toque na referência ou no Strong para consultar</span>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(265px,1fr));gap:9px;">
          ${filtered.map((item) => {
            const grp = groupMap.get(item.group) || NAME_GROUPS[0];
            return `
              <article style="padding:11px;border-radius:11px;border:1px solid var(--border,rgba(0,0,0,0.11));border-top:3px solid ${grp.color};background:var(--bg-app,#f7f5f0);display:flex;flex-direction:column;gap:5px;">
                <div style="display:flex;align-items:baseline;justify-content:space-between;gap:6px;">
                  <strong style="font-size:14.2px;color:${grp.color};">${escapeHtml(item.name)}</strong>
                  <span style="font-size:13px;font-weight:700;opacity:0.85;">${escapeHtml(item.orig)}</span>
                </div>
                <div style="font-size:12.5px;font-weight:700;">${escapeHtml(item.meaning)}</div>
                <div style="font-size:12px;color:var(--text-muted);line-height:1.38;">${escapeHtml(item.note)}</div>
                <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:auto;padding-top:4px;">
                  <button type="button" class="vs-chip-btn is-active" data-name-jump="${item.ref.book}:${item.ref.ch}:${item.ref.v}" style="padding:3px 8px;font-size:11.2px;">
                    &#128214; ${escapeHtml(item.ref.lbl)}
                  </button>
                  <button type="button" class="vs-chip-btn" data-name-strong="${escapeHtml(item.strong)}" style="padding:3px 8px;font-size:11.2px;">
                    &#128292; ${escapeHtml(item.strong)}
                  </button>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-name-grp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeGroup = btn.getAttribute('data-name-grp') || 'all';
        render();
      });
    });

    containerEl.querySelectorAll('[data-name-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-name-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });

    containerEl.querySelectorAll('[data-name-strong]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = btn.getAttribute('data-name-strong') || '';
        if (code && typeof onLookupDictionary === 'function') {
          onLookupDictionary(code, { moduleHint: 'strong' });
        }
      });
    });
  }

  render();
}
