/**
 * Utilitário compartilhado de carregamento automático incremental ao rolar listas.
 * Substitui botões manuais "Carregar mais / Mostrar mais" por um sentinela discreto
 * observado via IntersectionObserver (com fallback de scroll), carregando o próximo
 * lote automaticamente conforme o usuário desce a lista, sem carregar tudo de uma vez.
 */

const AUTO_LOAD_STYLE_ID = 'app-auto-load-more-styles';

function ensureAutoLoadStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(AUTO_LOAD_STYLE_ID)) return;
  const st = document.createElement('style');
  st.id = AUTO_LOAD_STYLE_ID;
  st.textContent = `
    .app-auto-load-sentinel {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      width: 100%;
      min-height: 36px;
      padding: 8px 12px;
      margin-top: 4px;
      font-size: 12.2px;
      font-weight: 600;
      color: var(--text-muted, #64748b);
      text-align: center;
      user-select: none;
      box-sizing: border-box;
    }
    .app-auto-load-sentinel::before {
      content: '';
      width: 12px;
      height: 12px;
      border-radius: 50%;
      border: 2px solid var(--border, rgba(100, 116, 139, 0.35));
      border-top-color: var(--accent, #274c77);
      animation: appAutoLoadSpin 0.85s linear infinite;
      flex-shrink: 0;
    }
    @keyframes appAutoLoadSpin {
      to { transform: rotate(360deg); }
    }
  `;
  document.head.appendChild(st);
}

function escapeAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Gera o HTML do sentinela discreto de carregamento automático no final de uma lista.
 */
export function buildAutoLoadSentinelHtml({
  id = '',
  attrs = '',
  text = 'Carregando mais...',
  className = ''
} = {}) {
  ensureAutoLoadStyles();
  const idAttr = id ? ` id="${escapeAttr(id)}"` : '';
  const extraCls = className ? ` ${escapeAttr(className)}` : '';
  const extraAttrs = attrs ? ` ${attrs}` : '';
  return `<div class="app-auto-load-sentinel${extraCls}"${idAttr}${extraAttrs} aria-live="polite">${escapeAttr(text)}</div>`;
}

/**
 * Encontra o contêiner ancestral com rolagem vertical mais próximo.
 * Retorna `null` quando o scroll pertence ao próprio viewport/documento.
 */
export function findNearestScrollParent(el) {
  if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return null;
  }
  let cur = el.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const cs = window.getComputedStyle(cur);
    const oy = cs ? cs.overflowY : '';
    if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

/**
 * Observa um elemento sentinela no final de uma lista e dispara `onLoadMore()`
 * automaticamente quando o usuário se aproxima dele ao rolar.
 *
 * - Para listas que re-renderizam o DOM a cada lote (substituindo o sentinela),
 *   o padrão `once: true` evita disparos duplicados no mesmo sentinela.
 * - Para listas que apenas acrescentam itens mantendo o mesmo sentinela no DOM,
 *   passe `once: false` (e opcionalmente `canLoad: () => boolean`).
 *
 * Retorna uma função `cleanup()` para desconectar o observer.
 */
export function attachAutoLoadMore(sentinelEl, onLoadMore, {
  root = undefined,
  rootMargin = '280px 0px',
  once = true,
  canLoad = null
} = {}) {
  if (!sentinelEl || typeof onLoadMore !== 'function') {
    return () => {};
  }

  ensureAutoLoadStyles();

  // Desconecta eventual observer anterior no mesmo elemento
  if (typeof sentinelEl.__appAutoLoadCleanup === 'function') {
    try { sentinelEl.__appAutoLoadCleanup(); } catch {}
  }

  let disposed = false;
  let inFlight = false;
  let observer = null;
  let scrollHost = null;
  let onScrollFallback = null;
  let rafId = 0;

  const resolvedRoot = root === undefined ? findNearestScrollParent(sentinelEl) : root;

  const isNearViewport = () => {
    if (disposed || !sentinelEl.isConnected) return false;
    const rect = sentinelEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    if (resolvedRoot && typeof resolvedRoot.getBoundingClientRect === 'function') {
      const rr = resolvedRoot.getBoundingClientRect();
      return rect.top <= rr.bottom + 280 && rect.bottom >= rr.top - 100;
    }
    const vh = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 800;
    return rect.top <= vh + 280 && rect.bottom >= -100;
  };

  const trigger = () => {
    if (disposed || inFlight || !sentinelEl.isConnected) return;
    if (typeof canLoad === 'function' && !canLoad()) return;
    inFlight = true;
    if (once) cleanup();

    let res;
    try {
      res = onLoadMore();
    } catch {
      inFlight = false;
      return;
    }

    if (!once) {
      if (res && typeof res.then === 'function') {
        // Lote A13b: .catch() antes do .finally() — rejeição do
        // carregamento não vira erro não tratado no console nem
        // trava o sentinela; quem chamou declara o erro na tela.
        // Falha NÃO re-dispara sozinha (sentinela visível + erro
        // instantâneo viraria loop de tentativas); sucesso com o
        // sentinela ainda visível busca o lote seguinte.
        let failed = false;
        res.catch(() => { failed = true; }).finally(() => {
          inFlight = false;
          if (!failed && !disposed && sentinelEl.isConnected) {
            rafId = window.requestAnimationFrame(() => {
              if (!disposed && isNearViewport()) trigger();
            });
          }
        });
      } else {
        // Lote A13b: guardar o rafId também no ramo síncrono, para
        // o cleanup conseguir cancelar o quadro pendente.
        rafId = window.requestAnimationFrame(() => {
          inFlight = false;
          if (!disposed && sentinelEl.isConnected && isNearViewport()) {
            // Evita loop infinito síncrono: só re-dispara no próximo frame se ainda visível
            trigger();
          }
        });
      }
    }
  };

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    if (observer) {
      try { observer.disconnect(); } catch {}
      observer = null;
    }
    if (scrollHost && onScrollFallback) {
      try { scrollHost.removeEventListener('scroll', onScrollFallback); } catch {}
      scrollHost = null;
      onScrollFallback = null;
    }
    if (rafId && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (sentinelEl.__appAutoLoadCleanup === cleanup) {
      delete sentinelEl.__appAutoLoadCleanup;
    }
  };

  sentinelEl.__appAutoLoadCleanup = cleanup;

  if (typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver((entries) => {
      if (disposed) return;
      for (const entry of entries) {
        if (entry.isIntersecting) {
          trigger();
          break;
        }
      }
    }, {
      root: resolvedRoot || null,
      rootMargin
    });
    observer.observe(sentinelEl);
  } else if (typeof window !== 'undefined') {
    scrollHost = resolvedRoot || window;
    onScrollFallback = () => {
      if (isNearViewport()) trigger();
    };
    scrollHost.addEventListener('scroll', onScrollFallback, { passive: true });
    rafId = window.requestAnimationFrame(onScrollFallback);
  }

  return cleanup;
}

/**
 * Atalho conveniente: encontra o sentinela dentro de `container` por seletor
 * e liga o carregamento automático.
 */
export function bindAutoLoadSentinel(container, selector, onLoadMore, options = {}) {
  if (!container || !selector) return () => {};
  // Assinatura tolerante: bindAutoLoadSentinel(sentinela, callback) também
  // funciona — passar o elemento e o callback direto era o defeito que
  // lançava SyntaxError no querySelector e deixava o spinner eterno
  // (Citação Disfarçada, 19/12/2026). Nunca lançar daqui.
  if (typeof selector === 'function') {
    return attachAutoLoadMore(container, selector, onLoadMore || {});
  }
  let el = null;
  try { el = container.querySelector(selector); } catch { return () => {}; }
  if (!el) return () => {};
  return attachAutoLoadMore(el, onLoadMore, options);
}

/**
 * Rastreador de sentinelas de uma tela (lote A13b).
 * Entrada: nenhuma. Saída: { track(cleanup), clearAll() }.
 * track registra a função de limpeza devolvida por
 * attachAutoLoadMore/bindAutoLoadSentinel e a devolve; clearAll
 * desliga todos os observers registrados de uma vez (troca de
 * aba/fechamento da tela), sem vazar IntersectionObserver.
 */
export function createSentinelTracker() {
  const cleanups = new Set();
  return {
    track(cleanup) {
      if (typeof cleanup === 'function') cleanups.add(cleanup);
      return cleanup;
    },
    clearAll() {
      for (const cleanup of cleanups) {
        try { cleanup(); } catch (err) { /* observer já desligado */ }
      }
      cleanups.clear();
    }
  };
}

// FIM auto-load-more.js
