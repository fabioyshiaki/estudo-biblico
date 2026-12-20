# Plano & Código Pronto — Barra Unificada de Canetas (Mural, Lousa e Marcações) + Correção do Botão Físico da Caneta Lenovo

**Autor (design, arquitetura e código-base):** Antigravity  
**Executor:** Zé (Muse)  
**Data:** 19/12/2026  
**Base verificada na `main`:** `fe8247f`  
**Pedido expresso do Fabio:**
1. Replicar a barra escura flutuante de 8 ferramentas (Caneta Ponta Fina, Lápis Grafite, Marca-texto Chanfrado, Fita de Estudo listrada, Borracha rosa, Laço de Seleção, Caneta Técnica/Seta e Ponteiro Laser + 10 cores 2×5 + Estrela de Favoritos + 3 espessuras `0,80 / 1,20 / 1,60` + alça de arrastar + canto listrado para recolher/expandir) no **Mural Visual**, na **Lousa Caneta** e nas **Marcações da Bíblia**.
2. **Corrigir os dois botões físicos da caneta stylus Lenovo nas Marcações (e padronizar também na Lousa e no Mural):** o botão que hoje ativa apagar está errado — usar o **outro botão** e apagar **estritamente enquanto o botão estiver pressionado (hold-to-erase)**; ao soltar o botão, volta imediatamente à ferramenta anterior!

> **Nota sobre a Lousa Caneta:** a pedido explícito do Fabio hoje (19/12/2026, com captura de referência enviada por ele), esta nova barra substitui a pílula anterior da Lousa Caneta, mantendo **Texto digitado (T)** acessível discretamente no topo (junto de Desfazer/Refazer/Salvar/`⋮`), rejeição de palma 600ms, modo "Só caneta" e exportação PNG.

---

## 1. Fila de Execução (`CAN-1` → `CAN-5`, máx. 3 arquivos por lote)

| Status | Lote | Escopo | Arq. | Commit |
| :---: | :---: | :--- | :---: | :---: |
| [ ] | **CAN-1** | **PRIORIDADE 1 — Botão da Caneta Lenovo (Hold-to-Erase):** ponte nativa em `MainActivity.java` + `stylus-hardware-buttons.js` + correção imediata em `exegesis-markup-engine.js` | 3 | — |
| [ ] | **CAN-2** | **Componentes Compartilhados:** `stylus-dock-component.js` (barra escura fiel à captura com SVGs, 10 cores, favoritos, 3 espessuras, arrastar e recolher) + `stylus-stroke-renderer.js` (8 ferramentas + Fita revelável + Laço + Laser efêmero) | 2 | — |
| [ ] | **CAN-3** | **Lousa Caneta:** integrar nova barra + 8 ferramentas + botão hold-to-erase em `stylus-canvas-store.js` e `exegesis-stylus-canvas.js` (mantendo Texto digitado e retrocompatibilidade total) | 2 | — |
| [ ] | **CAN-4** | **Mural Visual:** integrar nova barra + 8 ferramentas (incl. Laço para traços/cartões, Fita, Laser, Seta/Forma) + botão hold-to-erase em `study-mural-store.js` e `exegesis-mural-view.js` | 2 | — |
| [ ] | **CAN-5** | **Marcações na Bíblia:** integrar nova barra (arrastável e recolhível) + Fita de Memorização sobre versículos + Laço em lote + Laser efêmero em `exegesis-annotations-store.js` e `exegesis-markup-engine.js` | 2 | — |

---

## 2. Lote `CAN-1` — Botão Físico da Caneta Lenovo (`Hold-to-Erase`) — 3 arquivos

### Por que o botão estava errado hoje
Em `www/js/ui/exegesis-markup-engine.js:1313-1318`:
```js
function isStylusBarrelOrEraserPressed(ev) {
  if (!ev || ev.pointerType !== 'pen') return false;
  const btns = Number(ev.buttons) || 0;
  const btn = Number(ev.button);
  return (btns & 32) !== 0 || (btns & 2) !== 0 || btn === 5 || btn === 2;
}
```
1. Ele aceitava **`(btns & 2)`** (botão primário da caneta / clique direito) junto com `(btns & 32)`, disparando borracha no botão errado da caneta Lenovo de 2 botões!
2. Em `onPointerMove` (`L1794-1799`), ao detectar o botão, ele trocava `penSession = { mode: 'eraser' }` e **nunca voltava** para a ferramenta anterior quando o Fabio soltava o botão!
3. Além disso, no Android 13 (Lenovo TB-9707F), o Chromium WebView às vezes suprime `MotionEvent.BUTTON_STYLUS_SECONDARY` ou dispara menu de contexto no `BUTTON_STYLUS_PRIMARY`.

### 2.1. Arquivo 1: `native-android/app/src/main/java/com/fabio/estudobiblico/MainActivity.java`
Adicionar import `android.view.MotionEvent;` e este bloco enxuto na classe `MainActivity` (sempre chamando `super.dispatch...`, nunca bloqueando toque algum):

```java
    private boolean lastStylusPrimary = false;
    private boolean lastStylusSecondary = false;
    private boolean lastStylusTailEraser = false;

    private void forwardStylusButtons(MotionEvent ev) {
        if (ev == null || ev.getPointerCount() < 1) return;
        int toolType = ev.getToolType(0);
        if (toolType != MotionEvent.TOOL_TYPE_STYLUS && toolType != MotionEvent.TOOL_TYPE_ERASER) {
            return;
        }
        int bs = ev.getButtonState();
        boolean primary = (bs & MotionEvent.BUTTON_STYLUS_PRIMARY) != 0;
        boolean secondary = (bs & MotionEvent.BUTTON_STYLUS_SECONDARY) != 0;
        boolean tailEraser = (toolType == MotionEvent.TOOL_TYPE_ERASER);
        if (primary == lastStylusPrimary && secondary == lastStylusSecondary && tailEraser == lastStylusTailEraser) {
            return;
        }
        lastStylusPrimary = primary;
        lastStylusSecondary = secondary;
        lastStylusTailEraser = tailEraser;
        final String js = "(function(){var s={primary:" + primary + ",secondary:" + secondary
            + ",tailEraser:" + tailEraser + ",raw:" + bs + ",ts:Date.now()};"
            + "window.__gobibleStylusHw=s;"
            + "try{window.dispatchEvent(new CustomEvent('gobible:stylus-hw',{detail:s}));}catch(e){}"
            + "try{var f=document.querySelector('iframe[name=\"eb-split-pane\"]');"
            + "if(f&&f.contentWindow){f.contentWindow.__gobibleStylusHw=s;"
            + "f.contentWindow.dispatchEvent(new f.contentWindow.CustomEvent('gobible:stylus-hw',{detail:s}));}}catch(e){}"
            + "})();";
        runOnUiThread(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(js, null);
                }
            } catch (Exception ignored) {}
        });
    }

    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        forwardStylusButtons(ev);
        return super.dispatchTouchEvent(ev);
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent ev) {
        forwardStylusButtons(ev);
        return super.dispatchGenericMotionEvent(ev);
    }
```

### 2.2. Arquivo 2 (NOVO): `www/js/ui/stylus-hardware-buttons.js`
Código completo pronto para usar na Bíblia (Marcações), Lousa e Mural:

```js
/**
 * Controle unificado dos dois botões físicos da caneta stylus (Lenovo Legion Y700).
 * - Padrão: botão SECUNDÁRIO ('secondary' = BUTTON_STYLUS_SECONDARY / ev.buttons & 32 / ev.buttons & 4 / button 5),
 *   ignorando o botão primário ('primary' = BUTTON_STYLUS_PRIMARY / ev.buttons & 2) que disparava errado.
 * - Funciona estritamente no modo SEGURAR PARA APAGAR (hold-to-erase):
 *   enquanto o botão configurado estiver pressionado, isStylusEraserHeld(ev) retorna true;
 *   ao soltar o botão, retorna false imediatamente.
 * - Permite ao usuário alternar entre 'secondary' e 'primary' (ou detectar pressionando o botão físico)
 *   caso o firmware da caneta mapeie invertido, persistido em localStorage.
 */

const STORAGE_KEY = 'gobible_stylus_eraser_btn_v1';

export function getStylusEraserButtonPref() {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    if (v === 'primary' || v === 'secondary') return v;
  } catch (e) { /* padrão */ }
  return 'secondary';
}

export function setStylusEraserButtonPref(mode) {
  const safe = mode === 'primary' ? 'primary' : 'secondary';
  try { window.localStorage.setItem(STORAGE_KEY, safe); } catch (e) { /* noop */ }
  window.dispatchEvent(new CustomEvent('gobible:stylus-eraser-pref', { detail: { mode: safe } }));
  return safe;
}

/**
 * Retorna true ESTRITAMENTE enquanto o botão configurado para apagar estiver pressionado
 * (ou quando a ponta traseira física de borracha TOOL_TYPE_ERASER estiver encostada).
 */
export function isStylusEraserHeld(ev) {
  if (ev && ev.pointerType && ev.pointerType !== 'pen') return false;

  const pref = getStylusEraserButtonPref();
  const hw = (typeof window !== 'undefined' && window.__gobibleStylusHw) || null;
  // Usa o estado nativo do Android se recente (ou enquanto ativo) — mais confiável que WebView!
  if (hw && hw.tailEraser) return true;
  if (hw && (hw.primary || hw.secondary)) {
    return pref === 'secondary' ? Boolean(hw.secondary) : Boolean(hw.primary);
  }

  // Fallback PointerEvent da WebView (Chrome Android / desktop):
  if (!ev) return false;
  const btns = Number(ev.buttons) || 0;
  const btn = Number(ev.button);
  if (pref === 'secondary') {
    // Exclui explicitamente bit 2 (BUTTON_STYLUS_PRIMARY / clique direito)!
    return (btns & 32) !== 0 || (btns & 4) !== 0 || btn === 5 || btn === 1;
  }
  return (btns & 2) !== 0 || btn === 2;
}

/**
 * Ouve em tempo real alterações do botão físico da caneta (mesmo durante hover ou gesto)
 * e chama onChange(held: boolean). Retorna função cleanup().
 */
export function subscribeStylusEraserHold(onChange) {
  let lastHeld = false;
  const check = (ev) => {
    const next = isStylusEraserHeld(ev);
    if (next !== lastHeld) {
      lastHeld = next;
      onChange(next);
    }
  };
  const onHw = () => check(null);
  window.addEventListener('gobible:stylus-hw', onHw);
  window.addEventListener('gobible:stylus-eraser-pref', onHw);
  return () => {
    window.removeEventListener('gobible:stylus-hw', onHw);
    window.removeEventListener('gobible:stylus-eraser-pref', onHw);
  };
}

/**
 * Calibração em 1 toque: aguarda o próximo botão físico pressionado na caneta
 * e grava automaticamente como o botão de apagar. Retorna cancel().
 */
export function startStylusButtonDetect(onDetected) {
  let done = false;
  const finish = (detected) => {
    if (done) return;
    done = true;
    cleanup();
    setStylusEraserButtonPref(detected);
    onDetected(detected);
  };
  const onHw = (ev) => {
    const d = ev && ev.detail;
    if (!d) return;
    if (d.secondary) finish('secondary');
    else if (d.primary) finish('primary');
  };
  const onPtr = (ev) => {
    if (!ev || ev.pointerType !== 'pen') return;
    const btns = Number(ev.buttons) || 0;
    const btn = Number(ev.button);
    if ((btns & 32) !== 0 || (btns & 4) !== 0 || btn === 5 || btn === 1) finish('secondary');
    else if ((btns & 2) !== 0 || btn === 2) finish('primary');
  };
  window.addEventListener('gobible:stylus-hw', onHw);
  window.addEventListener('pointerdown', onPtr, true);
  window.addEventListener('pointermove', onPtr, true);
  const cleanup = () => {
    window.removeEventListener('gobible:stylus-hw', onHw);
    window.removeEventListener('pointerdown', onPtr, true);
    window.removeEventListener('pointermove', onPtr, true);
  };
  return cleanup;
}

/** Bloqueia menu de clique direito do Android quando o toque vem da caneta stylus. */
export function preventStylusContextMenu(el) {
  if (!el) return () => {};
  const handler = (ev) => {
    if (ev.pointerType === 'pen' || (window.__gobibleStylusHw && (window.__gobibleStylusHw.primary || window.__gobibleStylusHw.secondary))) {
      ev.preventDefault();
    }
  };
  el.addEventListener('contextmenu', handler);
  return () => el.removeEventListener('contextmenu', handler);
}
```

### 2.3. Arquivo 3: `www/js/ui/exegesis-markup-engine.js`
- Importar `{ isStylusEraserHeld, subscribeStylusEraserHold, preventStylusContextMenu }` de `./stylus-hardware-buttons.js`.
- Substituir `isStylusBarrelOrEraserPressed(ev)` por `isStylusEraserHeld(ev)`.
- **Corrigir `onPointerMove` (hold-to-erase de verdade!):**
  - Se `barrelNow` ficar `true` durante um gesto de escrita/marcação → cancelar preview de marcação e passar a apagar (`penSession = { mode: 'eraser', fromHold: true, undoRecorded: false }`).
  - **NOVO (fundamental!):** se `penSession.mode === 'eraser' && penSession.fromHold && !barrelNow` → **parar de apagar imediatamente** (`barrelEraserActive = false`, encerrar a sessão de borracha, `renderStatusPill()` volta a destacar a ferramenta anterior de escrita/marcação!).
  - No `finishPenGesture` (pointerup/pointercancel): sempre resetar `barrelEraserActive = isStylusEraserHeld(null)` e atualizar a barra (`renderStatusPill()`), garantindo que soltar o botão NUNCA deixa a borracha travada!
  - Registrar `subscribeStylusEraserHold` e `preventStylusContextMenu(scopeEl)` com cleanup em `destroy()`.

---

## 3. Lote `CAN-2` — Barra Flutuante Compartilhada + Motor de 8 Ferramentas (2 arquivos novos)

### 3.1. `www/js/ui/stylus-dock-component.js`
Componente reutilizável `mountStylusDock(opts)` usado no **Mural**, na **Lousa** e nas **Marcações**:
- **Visual fiel à captura `Screenshot_20261219-224916.png`:**
  - Cápsula escura `#26282c`, borda `rgba(255,255,255,0.10)`, raio `16px`, sombra suave, **alça superior arrastável** (persiste última posição por contexto em `localStorage` `gobible_stylus_dock_pos_v1`, sempre clamped dentro da área visível/painel dividido!) e **canto superior direito com listras diagonais + setinha azul** que recolhe/expande as cores e espessuras para economizar espaço no tablet.
  - **8 instrumentos ilustrados em SVG** (sobe `translateY(0)` + brilho azul na base quando ativo; anéis/pontas refletem a cor selecionada):
    1. `pen` — Caneta Ponta Fina
    2. `pencil` — Lápis Grafite
    3. `highlighter` — Marca-texto Chanfrado
    4. `tape` — Fita de Estudo Listrada (branco + azul-claro)
    5. `eraser` — Borracha Rosa (toque duplo ou toque quando já ativa abre minipopover: *Traço inteiro* / *Por área* + *Botão da caneta: Botão 2 / Botão 1 / Detectar pressionando*)
    6. `lasso` — Laço de Seleção (ponta listrada + ícone de laço no corpo)
    7. `precision` — Caneta Técnica / Seta & Formas (ponta fina + anel na cor ativa; toque quando já ativa permite alternar *Traço técnico + forma ao segurar* / *Seta direta*)
    8. `laser` — Ponteiro Laser metálico com feixe vermelho
  - **Divisor vertical tracejado**
  - **Grade 2×5 de 10 cores:**
    - `['#111827', '#2b3688', '#e02424', '#7f4f4f', '#7c3aed', '#0088ff', '#34d399', '#f5b800', '#f96b07', '#ffffff']`
    - Na cor `#111827` (Preto), em temas escuros (`dark`/`midnight`/`oled`) na Lousa/Mural ela se adapta automaticamente para tinta legível (`--text-main`) se o fundo for escuro (e continua preto sobre fundo papel/claro!).
    - A cor ativa exibe o ícone `⌄` contrastante; tocar novamente abre seletor nativo `<input type="color">` para cor personalizada.
  - **Estrela de Favoritos (`☆` / `★`):** salva até **5 combinações** `{ tool, color, size, label }` em `localStorage` (`gobible_stylus_favorites_v1`) compartilhadas entre Mural, Lousa e Marcações.
  - **3 Espessuras rápidas (`0,80` · `1,20` · `1,60`):** círculos com ponto interno colorido proporcional ao tamanho e aro azul `#1d8cf8` na ativa; tocar na espessura ativa abre slider fino (`0,40`–`4,00`).
- **Contrato de API:**
  ```js
  mountStylusDock({
    hostEl,
    context: 'mural' | 'lousa' | 'marcacoes',
    initialState: { tool, color, size, eraserMode, precisionMode },
    extraControlsHtml: '', // ex: toggle Seguir texto/Livre nas Marcações
    onStateChange(nextState),
    onAction(actionId, payload)
  }) -> { setState(partial), setHwEraserHeld(held), destroy() }
  ```

### 3.2. `www/js/ui/stylus-stroke-renderer.js`
Motor puro e compartilhado para desenhar, testar colisão e transformar os traços das 8 ferramentas:
- **`drawRichStroke(ctx, stroke, { inkCss, isDarkBg })`:**
  - `pen`: curva quadrática suavizada com espessura modulada por `pressure` (`0.65×` a `1.35×` de `widthMm`).
  - `pencil`: grafite texturizado (múltiplos micro-pontos/traços leves determinísticos a partir das coordenadas — sem `Math.random()` no render para não tremer ao redesenhar!).
  - `highlighter`: ponta chanfrada (`lineCap = 'butt'`, `lineWidth = widthMm * 12`, `globalAlpha = 0.34`).
  - `tape`: **Fita de Estudo listrada azul/branca** (retângulo arredondado rotacionado seguindo o eixo inicial→final, padrão listrado diagonal branco/azul-claro; quando `stroke.revealed === true`, desenha com `globalAlpha = 0.18` e borda tracejada suave para revelar o conteúdo embaixo!).
  - `precision`: se `stroke.shape === 'arrow'` desenha seta reta limpa com ponta triangular; se `'line'` linha reta; se `'rect'` retângulo; se `'ellipse'` elipse; senão traço técnico uniforme!
- **`detectAutoShape(points)`:** quando o usuário usa `precision` e segura a ponta parada por `380ms` no fim do traço:
  - Traço quase reto → `'line'` (ou `'arrow'` se `precisionMode === 'arrow'`);
  - Traço fechado com 4 cantos → `'rect'`;
  - Traço fechado arredondado → `'ellipse'`.
- **`createLaserOverlay(canvasEl)`:** anima rastro luminoso vermelho (`shadowBlur: 12`, fade linear em `1800ms`, zero escrita em IndexedDB, para o loop `rAF` automaticamente quando a fila esvazia para **0% de uso de CPU** em repouso!).
- **`selectItemsInLasso(lassoPoints, items, getBounds)`** e **`eraseStrokeByArea(strokes, pt, radius)`** (suporta tanto apagar traço inteiro quanto dividir/apagar por área!).

---

## 4. Lotes `CAN-3`, `CAN-4` e `CAN-5` — Integração nas 3 Áreas

### Lote `CAN-3` — Lousa Caneta (2 arquivos)
1. `www/js/formats/stylus-canvas-store.js`: aceitar os novos campos opcionais em `strokes` (`tool`, `widthMm`, `shape`, `revealed`, `hex`) mantendo 100% de compatibilidade com pranchas já salvas (`color: 'ink'|'blue'|...` e traços antigos continuam desenhando igual!).
2. `www/js/ui/exegesis-stylus-canvas.js`:
   - Montar `mountStylusDock({ context: 'lousa', ... })` no lugar da pílula anterior.
   - Manter botão discreto **`T Texto`** na barra superior direita (ao lado de Desfazer/Refazer/Salvar/`⋮`) para nunca perder textos digitados na Lousa!
   - Integrar `stylus-stroke-renderer.js` (as 8 ferramentas, toque na Fita para revelar/ocultar, Laço movendo/recolorindo/apagando traços e textos, Laser efêmero) e `stylus-hardware-buttons.js` (Botão 2 hold-to-erase!).
   - Manter rejeição de palma 600ms, modo "Só caneta", 4 fundos e exportação PNG (incluindo fitas e novas ferramentas no `drawStylusBoard`!).

### Lote `CAN-4` — Mural Visual (2 arquivos)
1. `www/js/formats/study-mural-store.js`: aceitar `pencil`, `highlighter`, `tape` (`revealed`), `precision` (`shape`) e `widthMm` nos `strokes`, mantendo retrocompatibilidade total com `arrows` e `cards` já salvos e no backup consolidado.
2. `www/js/ui/exegesis-mural-view.js`:
   - Substituir a barra inferior branca antiga pela nova `mountStylusDock({ context: 'mural', ... })`.
   - Mover os controles específicos do Mural (**Mover**, **+ Cartão**, **Zoom − / % / +**, **Ajustar**) para uma pílula limpa no topo (ou compacta no canto superior esquerdo/direito junto de Desfazer/Refazer/`⋮`), deixando o palco 100% limpo e a barra de canetas idêntica à captura!
   - **Laço no Mural:** além de traços e fitas, também seleciona **cartões** dentro do laço para mover ou apagar em grupo!
   - **Botão 2 da caneta Lenovo:** segurar apaga traços/setas/fitas sem sair da ferramenta ativa; soltar volta na hora!

### Lote `CAN-5` — Marcações na Bíblia (2 arquivos)
1. `www/js/formats/exegesis-annotations-store.js`: aceitar novos estilos de traço livre e fita (`pen`, `pencil`, `highlighter`, `tape` com `revealed`, `precision`, `widthMm`, `hex`) preservando todas as marcações de texto e traços já salvos pelo Fabio.
2. `www/js/ui/exegesis-markup-engine.js`:
   - Substituir a pílula antiga de marcações pela nova `mountStylusDock({ context: 'marcacoes', ... })` quando o modo Caneta estiver ativo (com toggle discreto *Seguir texto* / *Livre*, Desfazer e `×` Fechar).
   - **Fita de Estudo na Bíblia:** permite cobrir palavras/trechos com a fita listrada e **tocar sobre a fita para revelar/esconder** (excelente para memorização bíblica e ensino!).
   - **Laço na Bíblia:** circula marcações/traços livres na tela para trocar cor ou apagar vários de uma vez.
   - **Ponteiro Laser na Bíblia:** rastro vermelho temporário sobre os versículos sem salvar nada no banco.
   - **Botão 2 da caneta Lenovo (já corrigido no `CAN-1`):** segurar o botão 2 apaga marcações/traços (respeitando *Traço inteiro* ou *Onde tocar*) e ao soltar volta na hora para a ferramenta selecionada na barra!

---

## 5. Checklist de Validação por Lote (Zé)
- `node --check` em todos os arquivos JS tocados + conferência de sintaxe Java do `MainActivity.java` (imports, assinatura `dispatchTouchEvent`/`dispatchGenericMotionEvent`, retorno `super...`).
- Render headless `800×1280` e `1280×800` nos 5 temas (`paper`, `sepia`, `dark`, `midnight`, `oled`):
  - Conferir a barra flutuante nos 3 contextos (Mural, Lousa e Marcações): 0 overflow horizontal, arrastar pela alça, recolher/expandir pelo canto listrado, 8 ferramentas + 10 cores + favoritos + 3 espessuras funcionando.
  - Simular `gobible:stylus-hw` (`secondary: true` → apaga; `secondary: false` → volta imediatamente para ferramenta anterior; `primary: true` → NÃO apaga no padrão!).
  - Conferir que `preflight.js` passa com 0 erros e que pranchas/murais/marcações antigas continuam abrindo normalmente.
- Marcar `[x]` + hash na tabela acima e registrar resumo em `docs/estado-atual.md`.
