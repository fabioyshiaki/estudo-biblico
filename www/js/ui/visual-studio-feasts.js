import { escapeHtml } from './visual-studio-renderers.js';

const JEWISH_MONTHS = [
  { num: 1, name: 'Nisã (Abibe)', modern: 'Mar–Abr', season: 'Primavera', agri: 'Colheita da cevada', color: '#059669', feasts: ['Páscoa (14)', 'Pães Asmos (15–21)', 'Primícias (16)'], ref: { book: 3, ch: 23, v: 5, label: 'Lv 23:5–14' } },
  { num: 2, name: 'Iar (Zive)', modern: 'Abr–Mai', season: 'Primavera', agri: 'Fim das chuvas tardias', color: '#10b981', feasts: ['Segunda Páscoa (14)'], ref: { book: 4, ch: 9, v: 11, label: 'Nm 9:11' } },
  { num: 3, name: 'Sivã', modern: 'Mai–Jun', season: 'Verão (seco)', agri: 'Colheita do trigo', color: '#0d9488', feasts: ['Pentecostes / Semanas (6)'], ref: { book: 3, ch: 23, v: 15, label: 'Lv 23:15–21' } },
  { num: 4, name: 'Tamuz', modern: 'Jun–Jul', season: 'Verão (seco)', agri: 'Primeiros figos e uvas', color: '#d97706', feasts: [], ref: { book: 26, ch: 8, v: 14, label: 'Ez 8:14' } },
  { num: 5, name: 'Abe', modern: 'Jul–Ago', season: 'Verão (seco)', agri: 'Vindima (uvas)', color: '#ea580c', feasts: [], ref: { book: 15, ch: 7, v: 9, label: 'Ed 7:9' } },
  { num: 6, name: 'Elul', modern: 'Ago–Set', season: 'Verão (seco)', agri: 'Colheita de tâmaras e figos', color: '#f59e0b', feasts: [], ref: { book: 16, ch: 6, v: 15, label: 'Ne 6:15' } },
  { num: 7, name: 'Tisri (Etanim)', modern: 'Set–Out', season: 'Outono', agri: 'Colheita de azeitonas; início da aragem', color: '#e11d48', feasts: ['Trombetas (1)', 'Dia da Expiação (10)', 'Tabernáculos (15–21)'], ref: { book: 3, ch: 23, v: 24, label: 'Lv 23:24–43' } },
  { num: 8, name: 'Hesvã (Bul)', modern: 'Out–Nov', season: 'Outono', agri: 'Chuvas temporãs; plantio de trigo', color: '#7c3aed', feasts: [], ref: { book: 11, ch: 6, v: 38, label: '1Rs 6:38' } },
  { num: 9, name: 'Quisleu', modern: 'Nov–Dez', season: 'Inverno (chuvoso)', agri: 'Chuvas de inverno', color: '#4f46e5', feasts: ['Dedicação / Hanukkah (25)'], ref: { book: 43, ch: 10, v: 22, label: 'Jo 10:22' } },
  { num: 10, name: 'Tebete', modern: 'Dez–Jan', season: 'Inverno (chuvoso)', agri: 'Mês mais frio; crescimento dos cereais', color: '#2563eb', feasts: [], ref: { book: 17, ch: 2, v: 16, label: 'Et 2:16' } },
  { num: 11, name: 'Sebate', modern: 'Jan–Fev', season: 'Inverno (chuvoso)', agri: 'Florescimento das amendoeiras', color: '#0284c7', feasts: [], ref: { book: 38, ch: 1, v: 7, label: 'Zc 1:7' } },
  { num: 12, name: 'Adar', modern: 'Fev–Mar', season: 'Inverno/Primavera', agri: 'Colheita do linho e cítricos', color: '#0891b2', feasts: ['Purim (14–15)'], ref: { book: 17, ch: 9, v: 21, label: 'Et 9:21' } }
];

const FIVE_OFFERINGS = [
  { name: 'Holocausto (Olah)', type: 'Voluntária', meaning: 'Consagração total a Deus e expiação geral (queimada por inteiro).', ref: { book: 3, ch: 1, v: 3, label: 'Lv 1' } },
  { name: 'Oferta de Manjares (Minchah)', type: 'Voluntária', meaning: 'Gratidão e dedicação do fruto do trabalho (flor de farinha, azeite e incenso).', ref: { book: 3, ch: 2, v: 1, label: 'Lv 2' } },
  { name: 'Oferta Pacífica (Shelamim)', type: 'Voluntária', meaning: 'Comunhão, ação de graças e refeição sagrada diante de Deus.', ref: { book: 3, ch: 3, v: 1, label: 'Lv 3' } },
  { name: 'Oferta pelo Pecado (Chattat)', type: 'Obrigatória', meaning: 'Purificação de pecados involuntários e contaminação ritual.', ref: { book: 3, ch: 4, v: 2, label: 'Lv 4' } },
  { name: 'Oferta pela Culpa (Asham)', type: 'Obrigatória', meaning: 'Restituição e reparação de danos contra Deus ou o próximo (+20%).', ref: { book: 3, ch: 5, v: 15, label: 'Lv 5–6' } }
];

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function buildRingSegmentPath(cx, cy, rOuter, rInner, startDeg, endDeg) {
  const p1 = polarToCartesian(cx, cy, rOuter, endDeg);
  const p2 = polarToCartesian(cx, cy, rOuter, startDeg);
  const p3 = polarToCartesian(cx, cy, rInner, startDeg);
  const p4 = polarToCartesian(cx, cy, rInner, endDeg);
  return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} A ${rOuter} ${rOuter} 0 0 0 ${p2.x.toFixed(1)} ${p2.y.toFixed(1)} L ${p3.x.toFixed(1)} ${p3.y.toFixed(1)} A ${rInner} ${rInner} 0 0 1 ${p4.x.toFixed(1)} ${p4.y.toFixed(1)} Z`;
}

export function renderFeastsTab(containerEl, { onNavigateVerse = null } = {}) {
  if (!containerEl) return;

  let selectedMonthNum = 1;

  function render() {
    const sel = JEWISH_MONTHS.find((m) => m.num === selectedMonthNum) || JEWISH_MONTHS[0];
    const CX = 180;
    const CY = 180;

    const wedgesHtml = JEWISH_MONTHS.map((m, idx) => {
      const startDeg = idx * 30;
      const endDeg = startDeg + 29.2;
      const midDeg = startDeg + 14.6;
      const isSel = m.num === selectedMonthNum;
      const d = buildRingSegmentPath(CX, CY, isSel ? 162 : 154, 82, startDeg, endDeg);
      const lblPos = polarToCartesian(CX, CY, 120, midDeg);
      const hasFeast = m.feasts.length > 0;

      return `
        <g data-feast-month="${m.num}" style="cursor:pointer;">
          <path d="${d}" fill="${m.color}" fill-opacity="${isSel ? '1' : '0.72'}" stroke="var(--bg-surface, #fff)" stroke-width="${isSel ? '2.5' : '1'}"></path>
          <text x="${lblPos.x.toFixed(1)}" y="${(lblPos.y - 2).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="800" fill="#ffffff">${escapeHtml(m.name.split(' ')[0])}</text>
          <text x="${lblPos.x.toFixed(1)}" y="${(lblPos.y + 10).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="#ffffff" opacity="0.92">${hasFeast ? '★ Festa' : escapeHtml(m.modern)}</text>
        </g>
      `;
    }).join('');

    containerEl.innerHTML = `
      <section class="vs-card">
        <div class="vs-card-head">
          <span class="vs-card-title">Calendário Agrícola e Festas Judaicas (Lv 23)</span>
          <span style="font-size:11.5px;color:var(--text-muted);">toque num mês da roda</span>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:center;">
          <svg viewBox="0 0 360 360" style="width:100%;max-width:340px;height:auto;user-select:none;" role="img" aria-label="Roda do Calendário Bíblico">
            ${wedgesHtml}
            <circle cx="${CX}" cy="${CY}" r="74" fill="var(--bg-surface, #ffffff)" stroke="var(--border, rgba(0,0,0,0.12))" stroke-width="1.5"></circle>
            <text x="${CX}" y="${CY - 12}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text-muted, #626d7a)">MÊS ${sel.num}</text>
            <text x="${CX}" y="${CY + 6}" text-anchor="middle" font-size="14" font-weight="900" fill="${sel.color}">${escapeHtml(sel.name.split(' ')[0])}</text>
            <text x="${CX}" y="${CY + 22}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--text-muted, #626d7a)">${escapeHtml(sel.modern)}</text>
          </svg>

          <div style="flex:1;min-width:240px;display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:12px;border:1.5px solid ${sel.color};background:var(--bg-app, #f7f5f0);">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <strong style="font-size:16px;color:${sel.color};">${sel.num}º Mês — ${escapeHtml(sel.name)}</strong>
              <button type="button" class="vs-chip-btn is-active" data-feast-jump="${sel.ref.book}:${sel.ref.ch}:${sel.ref.v}" style="padding:3px 9px;font-size:11.5px;">${escapeHtml(sel.ref.label)}</button>
            </div>
            <div style="font-size:12.5px;"><strong>Equivalente moderno:</strong> ${escapeHtml(sel.modern)} (${escapeHtml(sel.season)})</div>
            <div style="font-size:12.5px;"><strong>Ciclo agrícola:</strong> ${escapeHtml(sel.agri)}</div>
            <div style="font-size:12.5px;">
              <strong>Festas neste mês:</strong>
              ${sel.feasts.length
                ? `<div class="vs-seg-row" style="margin-top:5px;">${sel.feasts.map((f) => `<span class="vs-chip-btn" style="padding:3px 8px;font-size:11.5px;border-color:${sel.color};">&#11088; ${escapeHtml(f)}</span>`).join('')}</div>`
                : '<span style="color:var(--text-muted);">Nenhuma festa solene principal.</span>'}
            </div>
          </div>
        </div>
      </section>

      <section class="vs-card">
        <div class="vs-card-title">Os 5 Sacrifícios e Ofertas de Levítico (Cap. 1–7)</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;">
          ${FIVE_OFFERINGS.map((of) => `
            <div style="padding:10px;border-radius:10px;border:1px solid var(--border,rgba(0,0,0,0.1));background:var(--bg-app,#f7f5f0);display:flex;flex-direction:column;gap:4px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                <strong style="font-size:13px;">${escapeHtml(of.name)}</strong>
                <button type="button" class="vs-chip-btn" data-feast-jump="${of.ref.book}:${of.ref.ch}:${of.ref.v}" style="padding:2px 7px;font-size:11px;">${escapeHtml(of.ref.label)}</button>
              </div>
              <span style="font-size:11px;font-weight:700;color:var(--accent);">${escapeHtml(of.type)}</span>
              <div style="font-size:12px;color:var(--text-muted);line-height:1.38;">${escapeHtml(of.meaning)}</div>
            </div>
          `).join('')}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('[data-feast-month]').forEach((el) => {
      el.addEventListener('click', () => {
        selectedMonthNum = Number(el.getAttribute('data-feast-month')) || 1;
        render();
      });
    });

    containerEl.querySelectorAll('[data-feast-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [book, chapter, verse] = (btn.getAttribute('data-feast-jump') || '').split(':').map(Number);
        if (book > 0 && chapter > 0 && typeof onNavigateVerse === 'function') {
          onNavigateVerse({ book, chapter, verse: verse || 1 });
        }
      });
    });
  }

  render();
}
