# Go Bible — Plano Mestre de Frontend, Design Tokens, Contraste, Acessibilidade e Confiabilidade de Interações (Lotes `UX-1` a `UX-6`)

> **Elaborado por:** Antigravity (Revisora Sênior de Frontend & UX) em **19/12/2026** (auditoria estática sobre `20fb4a1`/`f9bc1b2` + auditoria viva em navegador `800×1280` e `1280×800`)
> **Executor:** Zé (Muse)
> **POSIÇÃO OBRIGATÓRIA NA FILA:** **FIM DA FILA — NÃO INICIAR ANTES DE CONCLUIR TODA A FILA ATUAL DE [`docs/auditoria-profunda-e-plano-melhorias.md`](auditoria-profunda-e-plano-melhorias.md) (`A15a` até `A27`).**
> **Regra de processo:** Seguir estritamente [`.agent/skills/arquitetura-modular/SKILL.md`](../.agent/skills/arquitetura-modular/SKILL.md) — **1 lote (máximo 3 a 5 arquivos) = 1 commit funcional na `main`**, com `node --check`, verificação visual em Chromium headless (`800×1280` e `1280×800`, nos temas Claro/Papel, Sépia, Noturno `dark`, Azul-noite `midnight` e `oled`), marcação `[x]` + hash na tabela abaixo e registro em `docs/estado-atual.md`.

---

## 1. Protocolo Anti-Regressão e Anti-Duplicação (Ler ANTES de Começar o `UX-1`)

Quando você terminar o `A27` e chegar aqui no `UX-1`, **muitas coisas estruturais já terão sido aplicadas** nos lotes `A15a`–`A27` (por exemplo: `data-theme-mode="dark|sepia|light"`, limpeza das duplicatas internas de `ajustes-fabio.css`, correção de `#vs-body svg ... text !important`, `var(--text)` → `var(--text-main)`, `navigateTo` em História/Manuscrito, `seq` em `macula-verse-panel.js`, unificação de scroll `#vs-body` × `.ev-wrap`, retirada de SQL direto da UI e retirada de `mountEbAppGate` de `ebapp.js`).

**Por isso, siga estas 5 regras de ouro para garantir ZERO quebra e ZERO trabalho duplicado:**

1. **Verificação antes de editar cada lote:** antes de tocar em qualquer arquivo de um lote `UX-*`, leia o arquivo real na `main` atual pós-`A27`. Se um subitem específico já tiver sido resolvido integralmente em `A15a`–`A27`, **não desfaça nem refaça** — apenas confirme, documente *"já coberto pelo lote AX"* e aplique o restante do lote.
2. **NUNCA quebrar decisões visuais já aprovadas pelo Fabio:**
   - **Etiquetas no fim do versículo (D3):** palavra escrita + contagem + cores/formato aprovados (`ajustes-fabio.css`), apenas garantindo contraste saudável no escuro/sépia sem mudar o desenho no tema claro/papel;
   - **Menu principal monocromático E1 (`44px`):** ícones monocromáticos sem cor por item, sem divisórias, item selecionado com barra lateral (`ajustes-fabio.css:1424-1460`) — **NUNCA** colorir os ícones do menu principal ao corrigir `.ui-ic` nos botões primários!;
   - **Padrão visual Festas + Fundação** e **Configurações** nas letras escolhidas e lista de linhas (Rodadas 1–5);
   - **Harpa Cristã** com `Letra | Cifras | Partitura` na 2.ª caixa da barra superior (`0b942a7`) e **sem** função de criar/tocar música (`52460b0`);
   - **Explorador de Arquivos** com exibição *Capa grande* (`e32d76f`), leitor interno de conferência (`453836a`) e um painel por vez no retrato;
   - **Bíblia sem cartões por versículo**, **PDF/imagens/mapas NUNCA invertidos no tema escuro** (regra de `docs/design.md`), **barra superior de 2 caixas** sem botão extra entre a 2.ª caixa e os ícones fixos, **sem popup das 4 áreas**, **sem cópias no Estudo** e **sem rodapé de atalhos no Estudo**.
3. **Preservação absoluta de nomes de tokens legados:** ao adicionar tokens novos em `tokens.css` (`--space-*`, `--border-strong`, `--focus-ring`, `--focus-offset`), **NUNCA apagar nem renomear** tokens já usados pelo app (`--bg-app`, `--bg-main`, `--bg-surface`, `--bg-elevated`, `--bg-subtle`, `--bg-card`, `--text-main`, `--text-muted`, `--accent`, `--accent-text`, `--accent-soft`, `--border`, `--border-color`, `--ui-font-*`, `--ui-radius-*`, `--radius-*`, `--fs-*`, `--ev-*`, `--ms-*`).
4. **Acessibilidade sem "anel feio" no toque do tablet:** sempre usar `:focus-visible` (e `:focus:not(:focus-visible) { outline: none; }`). Assim, tocar com dedo ou caneta no Legion Y700 continua visualmente limpo, mas navegar por teclado físico ou leitor de tela sempre exibe foco nítido.
5. **Se qualquer mudança de CSS afetar um componente inesperado na captura headless:** reverta/escope o seletor imediatamente; nunca adicione um novo `!important` genérico para tapar outro `!important`.

---

## 2. Fila Oficial de Execução Pós-`A27` (Checklist `UX-1` → `UX-6`)

| Ordem | Lote | Pilar | Entrega Resumida | Arquivos (máx. 5) | Status | Commit |
|---:|---|---|---|---|---|---|
| 1 | **`UX-1`** | Consistência visual | Fundação de Design Tokens (`--space-*`, `--border-strong`, `--focus-*`, piso `--fs-1: 12px`), alinhamento `tokens.css` ↔ `editorial-theme.css` e regra global `:focus-visible` | `tokens.css`, `editorial-theme.css`, `base.css`, `bible-refs.js` (4) | `[x]` | `7b4139d` |
| 2 | **`UX-2`** | Consistência visual | Correção cirúrgica dos **3 defeitos de contraste medidos ao vivo** (lupa do botão `"Pesquisar"` e `.ui-ic` em botões primários; Nuvem de Palavras em `midnight`/`oled`; badge `*` de nota de rodapé no escuro) | `editorial-design-system.css`, `editorial-overlays.css`, `reader.css`, `visual-studio-renderers.js` (4) | `[x]` | `05a82c0` |
| 3 | **`UX-3`** | Usabilidade & Acessib. | Piso real de `12px` e troca de `outline: none` por `:focus-visible` — Parte 1 (Editor de Texto, Referências Cruzadas, Introdução, Dicionário, Layout MySword) | `word-editor.css`, `xref-modal.css`, `book-intro.css`, `dictionary.css`, `mysword-layout.css` (5) | `[x]` | `1363160` |
| 4 | **`UX-4`** | Usabilidade & Acessib. | Piso `12px`, `:focus-visible` e suporte completo a `midnight`/`oled`/`sepia` — Parte 2 (Busca Global, Modais, Mapas, Biblioteca, Caderno IA) | `bible-search.css`, `modals.css`, `maps.css`, `library.css`, `gemini-notebook.css` (5) | `[x]` | `f968df8` |
| 5 | **`UX-5a`** | Confiabilidade UI | Propagar `createVerseTextLoader` (coalescido) + `createSentinelTracker` (cleanup de observers) — Bloco A | `map-water-survival-view.js`, `people-places-map-view.js`, `visual-studio-hapax.js`, `visual-studio-echoes.js`, `visual-studio-syntax-search.js` (5) | `[x]` | `1d59f14` |
| 6 | **`UX-5b`** | Confiabilidade UI | Propagar `createVerseTextLoader` + `createSentinelTracker` — Bloco B | `visual-studio-agriculture.js`, `visual-studio-argument-map.js`, `visual-studio-demography.js`, `visual-studio-house.js`, `visual-studio-money.js` (5) | `[x]` | `8c77e74` |
| 7 | **`UX-5c`** | Confiabilidade UI | Propagar `createVerseTextLoader` + `createSentinelTracker` — Bloco C | `visual-studio-parallel-chronology.js`, `visual-studio-realia.js`, `visual-studio-rhetoric.js`, `visual-studio-temple.js`, `visual-studio-catena-network.js` (5) | `[x]` | `56436e5` |
| 8 | **`UX-6`** | Confiabilidade & Seg. | Polimento final de interações (foco no `#vam-note-search` + reentrância do menu ⋮ do versículo; sanitização XSS em `dictionary-hub-search-view` e `exegesis-resource-insert-dialog`; loading inicial em `people-tree-modal`; gesto diagonal e `wakeLock` no Modo Púlpito) | `verse-actions-menu.js`, `dictionary-hub-search-view.js`, `exegesis-resource-insert-dialog.js`, `people-tree-modal.js`, `pulpit-mode-view.js` (5) | `[x]` | `47f111d` |

---

## 3. Especificação Exaustiva e Cirúrgica — Lote a Lote

---

### Lote `UX-1` — Fundação de Design Tokens + Alinhamento de Temas + `:focus-visible` Global

- **Camadas afetadas:** `css/`, `state/`
- **Arquivos (4):**
  1. `www/css/tokens.css`
  2. `www/css/editorial-theme.css`
  3. `www/css/base.css`
  4. `www/js/core/bible-refs.js`

#### Por que este lote é necessário
- Hoje `tokens.css` e `editorial-theme.css` redefinem as mesmas variáveis (`--bg-app`, `--accent`, `--border`, `--text-verse-num`) com valores diferentes, criando fonte dupla de verdade.
- Faltam tokens formais de **espaçamento (`--space-1..5`)**, **borda forte (`--border-strong`)** e **foco acessível (`--focus-ring`, `--focus-offset`)**.
- `--fs-1` em `tokens.css:92` ainda está em `11.5px` (abaixo do piso `12px` adotado na Rodada 2 proposta 8).
- Existe apenas 1 regra `:focus-visible` no app inteiro contra 15 `outline: none`, prejudicando teclado físico/acessibilidade.

#### Alterações exatas (passo a passo sem erro)

1. **Em `www/css/tokens.css`:**
   - **Manter intactos** todos os nomes de tokens existentes.
   - Alinhar os valores de `:root[data-theme="paper"]`, `light`, `sepia`, `dark` com os valores reais já consolidados em `editorial-theme.css` (para que nenhuma tela mude de cor inesperadamente!).
   - Garantir bloco explícito de polaridade e `color-scheme`:
     ```css
     :root[data-theme="dark"],
     :root[data-theme="midnight"],
     :root[data-theme="oled"],
     :root[data-theme-mode="dark"] {
       color-scheme: dark;
     }
     ```
   - Definir os novos tokens enxutos no bloco `:root` (ao final do arquivo, junto de `--fs-1..5`):
     ```css
     /* Escala tipográfica (piso real 12px) */
     --fs-1: 12px;
     --fs-2: 13px;
     --fs-3: 14px;
     --fs-4: 16px;
     --fs-5: 20px;

     /* Escala de espaçamento (grade 4/8px) */
     --space-1: 4px;
     --space-2: 8px;
     --space-3: 12px;
     --space-4: 16px;
     --space-5: 24px;

     /* Raios (mantendo aliases existentes sem quebrar nada) */
     --radius-sm: 6px;
     --radius-md: 10px;
     --radius-lg: 14px;
     --radius-card: 10px;
     --radius-pill: 999px;
     --radius-mark: 3px;

     /* Borda forte (contraste >= 3:1 em campos/controles) */
     --border-strong: rgba(31, 35, 40, 0.34);

     /* Foco acessível (usado em :focus-visible) */
     --focus-ring: 2px solid var(--accent);
     --focus-offset: 2px;
     ```
   - Em `:root[data-theme="sepia"]` / `parchment`: `--border-strong: rgba(45, 35, 24, 0.36);`.
   - Em `:root[data-theme="dark"]`, `:root[data-theme="midnight"]`, `:root[data-theme="oled"]`, `:root[data-theme-mode="dark"]`:
     - `--border-strong: rgba(226, 236, 248, 0.34);`
     - Variantes legíveis dos selos semânticos sobre fundo escuro (para que `Fato`/`Inferência`/`Modelo` mantenham contraste `>= 4,5:1` nos 3 temas escuros!):
       - `--ev-fato: #34d399;` (ou texto claro sobre fundo suave — conferir como `evidence-ui.js` usa `--ev-fato`! **ATENÇÃO:** se `evidence-ui.js` usa `background: var(--ev-fato); color: #fff;`, então `--ev-fato` precisa continuar escuro o suficiente para texto branco! Confira `evidence-ui.js` antes de mudar `--ev-*`: se o texto do selo for branco sobre fundo `--ev-fato`, **NÃO clareie `--ev-fato`**; mantenha `#047857`, `#b45309`, `#6d28d9`!).

2. **Em `www/css/editorial-theme.css`:**
   - Garantir que `editorial-theme.css` defina `--border-strong` coerente nos 10 temas (`light`, `paper`, `sepia`, `parchment`, `classic`, `blue`, `green`, `midnight`, `dark`, `oled`) e **não** contradiga `--fs-1..5`, `--space-1..5` nem `--focus-ring`.
   - Substituir o `outline: none !important;` na linha `982` por:
     ```css
     /* só oculta anel em clique/toque; preserva foco de teclado */
     outline: none;
     ```
     acompanhado de `:focus-visible { outline: var(--focus-ring) !important; outline-offset: var(--focus-offset); }` para esse seletor específico.

3. **Em `www/css/base.css`:**
   - Adicionar uma regra global limpa, sóbria e de baixa especificidade para foco acessível (sem `!important`, sem afetar cliques de toque):
     ```css
     button:focus-visible,
     a:focus-visible,
     input:focus-visible,
     select:focus-visible,
     textarea:focus-visible,
     summary:focus-visible,
     [tabindex]:focus-visible,
     [role="button"]:focus-visible,
     [role="tab"]:focus-visible {
       outline: var(--focus-ring, 2px solid var(--accent));
       outline-offset: var(--focus-offset, 2px);
     }
     ```
   - Verificar que `base.css` não quebra o `#boot-error` (`z-index: 2147483600` do Lote A2).

4. **Em `www/js/core/bible-refs.js`:**
   - Conferir `BREF_CSS` (`L6-37`): se `A17a` ainda não tiver adicionado `[data-theme-mode="dark"]` (ou `midnight`/`oled`) para links `.bref-link` e para o botão flutuante voltar `.bref-back-fab`, adicionar agora usando `var(--accent)`, `var(--bg-surface)`, `var(--text-main)` e `var(--border-strong)`.

- **Invariantes (o que NÃO pode quebrar):**
  - A aparência visual em `paper`, `light`, `sepia` e `dark` das telas já aprovadas permanece **idêntica** (zero mudança de paleta geral);
  - Selos `Fato`/`Inferência`/`Modelo` em `evidence-ui.js` mantêm contraste legível nos 3 temas;
  - Tocar botões com dedo/caneta no tablet não exibe contorno retangular indesejado (somente `:focus-visible`).
- **Critério de aceite e validação:**
  - `node --check` em `bible-refs.js`;
  - Em Chromium headless `800×1280`: conferir que `getComputedStyle(document.documentElement)` expõe `--space-1..5`, `--border-strong`, `--focus-ring`, `--fs-1 === '12px'`, e que `midnight`/`oled` têm `color-scheme: dark`; testar navegação com `Tab` exibindo foco visível e clique de mouse/toque sem anel indesejado.

---

### Lote `UX-2` — Correção Cirúrgica dos 3 Defeitos Reais de Contraste Medidos ao Vivo

- **Camadas afetadas:** `css/`, `ui/`
- **Arquivos (4):**
  1. `www/css/editorial-design-system.css`
  2. `www/css/editorial-overlays.css`
  3. `www/css/reader.css`
  4. `www/js/ui/visual-studio-renderers.js`

#### Contexto verificado ao vivo no navegador (cada um com causa raiz exata!)

1. **Defeito 1 — Lupa apagada no botão `"Pesquisar"` da Busca Global e em botões primários com `.ui-ic` (TODOS os temas)**
   - **Causa raiz comprovada:** `www/css/editorial-design-system.css:60-73`:
     ```css
     .ui-ic,
     .ms-menu-ic svg {
       color: var(--ds-icon-muted);
       ...
     }
     .is-active .ui-ic,
     .is-active .ms-menu-ic svg,
     .active .ui-ic,
     button.is-active svg,
     .primary-btn .ui-ic {
       color: currentColor !important;
     }
     ```
     O botão `"Pesquisar"` usa `.ms-run-btn` (`bible-search.css:340`, `background: var(--accent); color: var(--accent-text)`), e outros botões primários usam `.is-primary`, `.btn-primary`, `.ev-btn--primary`, `.harpa-btn.is-primary`, `.vs-btn-primary`. Como nenhum deles estava na lista das linhas `67-71`, o ícone SVG `.ui-ic` recebia `color: var(--ds-icon-muted)` (cinza apagado) em cima do fundo colorido `--accent`!
   - **Correção exata em `www/css/editorial-design-system.css:67-73`:**
     - Ampliar o seletor de herança para incluir todos os botões primários:
       ```css
       .is-active .ui-ic,
       .is-active .ms-menu-ic svg,
       .active .ui-ic,
       button.is-active svg,
       .primary-btn .ui-ic,
       .btn-primary .ui-ic,
       .is-primary .ui-ic,
       .ms-run-btn .ui-ic,
       .ev-btn--primary .ui-ic,
       .vs-btn-primary .ui-ic {
         color: currentColor !important;
       }
       ```
     - **CUIDADO OBRIGATÓRIO:** **NÃO** incluir `.ms-popover-list--menu` nem `.ms-dropdown-btn` aqui, para não alterar o menu principal monocromático E1 aprovado pelo Fabio!

2. **Defeito 2 — Nuvem de Palavras ilegível no tema `midnight` (`Azul-noite`) e `oled`**
   - **Causa raiz comprovada:** `www/js/ui/visual-studio-renderers.js:398-407` e `475-483`:
     - As cores base `.vs-cloud-word.tier-5` (`#164e87` azul-marinho escuro), `.tier-4` (`#0f766e`), `.tier-3` (`#7c3aed` roxo escuro) e `.tier-2` (`#b45309`) só têm override para `[data-theme="dark"]` (`L404-407`) — **esquecendo `[data-theme="midnight"]`, `[data-theme="oled"]` e `[data-theme-mode="dark"]`**! No fundo azul-marinho `#0d1624` do tema `midnight`, as palavras `tier-3` (roxo escuro) e `tier-5` (azul escuro) ficam quase invisíveis.
     - O mesmo ocorre em `.vs-bar-track` e `.vs-bar-fill` (`L475-480`), que só tratam `[data-theme="dark"]`.
   - **Correção exata em `www/js/ui/visual-studio-renderers.js`:**
     - Estender os seletores das linhas `404-407` e `475-480` para cobrir `[data-theme="dark"]`, `[data-theme="midnight"]`, `[data-theme="oled"]` e `[data-theme-mode="dark"]`:
       - `tier-5`: `#8acbff` (contraste `> 9:1` sobre `#0d1624` e `#121417`)
       - `tier-4`: `#4be3c8` (contraste `> 9:1`)
       - `tier-3`: `#c4a8ff` (lavanda clara — contraste `> 7,5:1`, sem roxo saturado escuro!)
       - `tier-2`: `#f7b963` (âmbar claro — contraste `> 8,5:1`)
       - `tier-1`: `var(--text-muted)` (`#8fa6c4` em `midnight`, `#98a1ac` em `dark` — contraste `> 5:1`)
     - Aproveitar e trocar `.vs-book-pill.is-picked` (`L266`) de `color: #ffffff;` para `color: var(--accent-text, #ffffff);` (no tema escuro `--accent` é claro e `--accent-text` é escuro, evitando texto branco sobre botão azul claro!).
     - Elevar `.vs-kpi-label` (`10.8px`), `.vs-kpi-sub` (`11px`), `.vs-custom-group-title` (`11px`), `.vs-book-pill` (`11.8px`), `.vs-bar-rank` (`11px`) e `.vs-table th` (`11px`) para `var(--fs-1, 12px)` dentro desse mesmo arquivo.

3. **Defeito 3 — Badge de nota de rodapé (`*`) com contraste reduzido no Tema Escuro (`dark`, `midnight`, `oled`)**
   - **Causa raiz comprovada:** `www/css/reader.css:296-311` e `www/css/editorial-overlays.css:239-247` definem `.verse-text .v-fn-btn` com `background: var(--bg-subtle) !important; color: var(--accent) !important; border: 1px solid var(--border) !important;`. No tema escuro (`--bg-subtle: #262c36`), o asterisco fino `*` em `0.72em` perde nitidez e o círculo quase some no fundo.
   - **Correção exata em `www/css/editorial-overlays.css` e `www/css/reader.css`:**
     - Manter o visual claro/sépia idêntico ao atual;
     - Adicionar regra específica para tema escuro (`[data-theme-mode="dark"]`, `[data-theme="dark"]`, `[data-theme="midnight"]`, `[data-theme="oled"]`) em `.verse-text .v-fn-btn:not(.v-fn-chip)` (e `.v-fn-btn.v-fn-chip` fora do SHEBANQ):
       - `background: var(--accent-soft) !important;`
       - `color: #b7d7ff !important;` (ou `var(--text-main)` — contraste `> 9:1` sobre `#1e2d40`)
       - `border-color: rgba(138, 190, 245, 0.42) !important;`
       - `font-weight: 700;`
     - **CUIDADO OBRIGATÓRIO:** usar `:not(.shb-ognt-actions *)` ou garantir que as regras específicas de `linguistic-shebanq.css:364-388` (`.verse-text .shb-ognt-actions .v-fn-btn`) continuem intactas e sem conflito!

- **Critério de aceite e validação:**
  - `node --check` em `visual-studio-renderers.js`;
  - Capturas headless `800×1280` nos temas `paper`, `sepia`, `dark` e `midnight` comprovando:
    1. Lupa branca/nítida no botão `"Pesquisar"` da Busca Global em todos os temas;
    2. Nuvem de Palavras legível em `midnight` (zero roxo escuro/azul escuro sobre azul-marinho);
    3. Badge `*` em Gn 1:3 claramente legível em `dark` e `midnight`;
    4. Menu principal monocromático E1 100% inalterado.

---

### Lote `UX-3` — Acessibilidade de Foco (`:focus-visible`) e Piso de `12px` — Parte 1

- **Camadas afetadas:** `css/`
- **Arquivos (5):**
  1. `www/css/word-editor.css`
  2. `www/css/xref-modal.css`
  3. `www/css/book-intro.css`
  4. `www/css/dictionary.css`
  5. `www/css/mysword-layout.css`

#### Alterações exatas
1. **Substituir `outline: none` sem perda estética no toque:**
   - `www/css/word-editor.css:724, 759`
   - `www/css/dictionary.css:173`
   - `www/css/mysword-layout.css:427`
   - Para cada um desses seletores: trocar `outline: none;` por:
     - manter `outline: none;` apenas dentro de `:focus:not(:focus-visible)` (ou no `contenteditable` da página A4 do Editor de Texto, onde o cursor piscante já indica foco!), e garantir `:focus-visible { outline: var(--focus-ring); outline-offset: var(--focus-offset); }` em botões, abas, campos de busca e selects!
2. **Elevar regras `font-size < 12px` para `var(--fs-1, 12px)` (40 regras no total):**
   - `www/css/word-editor.css` (14 ocorrências `< 12px`) — **ATENÇÃO:** inspecionar cada ocorrência; manter `font-size` menor **apenas** nos tracinhos numéricos da régua horizontal de centímetros (`.we-ruler-*`) se `12px` fizer os números da régua encavalarem; elevar todos os rótulos, abas do Ribbon, botões de status, menus e chips para `12px`.
   - `www/css/xref-modal.css` (10 ocorrências `< 12px`) — elevar todas para `var(--fs-1, 12px)` verificando que badges e contagens não quebrem linha em excesso.
   - `www/css/book-intro.css` (6 ocorrências `< 12px`) — elevar todas para `var(--fs-1, 12px)` preservando a linha recolhida de Introdução do livro (Rodada 3 proposta 1).
   - `www/css/dictionary.css` (5 ocorrências `< 12px`) — elevar todas para `var(--fs-1, 12px)` (exceto `sup`/`sub` em `em`) preservando pílulas de passagens e licença expansível (Rodada 3 proposta 3).
   - `www/css/mysword-layout.css` (5 ocorrências `< 12px`) — elevar todas para `var(--fs-1, 12px)` sem alterar a altura de `56px` da barra superior.
3. **Alinhar `[data-theme="dark"]` nesses arquivos para cobrir `midnight` e `oled`:**
   - Em `xref-modal.css`, `book-intro.css`, `dictionary.css` e `mysword-layout.css`, onde houver `[data-theme="dark"]`, estender o seletor para `[data-theme="dark"], [data-theme-mode="dark"]` (cobrindo `midnight` e `oled` automaticamente!).

- **Invariantes:**
  - Barra superior continua com 2 caixas proporcionais (`56px`);
  - Editor de Texto (folha A4, régua, pastas, Ribbon) sem quebra de layout;
  - Dicionário e Introdução do livro idênticos às Rodadas 3–5.
- **Validação:**
  - Inspecionar em Chromium headless `800×1280` e `1280×800` nos temas `paper`, `dark` e `midnight`: Editor de Texto, Modal de Referências Cruzadas, Gênesis 1 (Introdução) e Dicionário (0 overflow horizontal, 0 texto ilegível).

---

### Lote `UX-4` — Acessibilidade de Foco, Piso `12px` e Temas `midnight`/`oled`/`sepia` — Parte 2

- **Camadas afetadas:** `css/`
- **Arquivos (5):**
  1. `www/css/bible-search.css`
  2. `www/css/modals.css`
  3. `www/css/maps.css`
  4. `www/css/library.css`
  5. `www/css/gemini-notebook.css`

#### Alterações exatas
1. **Substituir `outline: none` por `:focus-visible` acessível:**
   - `www/css/bible-search.css:193, 523` (campos `.ms-line-input` e afins: usar `:focus-visible { outline: var(--focus-ring); outline-offset: 1px; }` + `border-color: var(--accent)`);
   - `www/css/modals.css:120`;
   - `www/css/maps.css:405, 426`.
2. **Elevar `< 12px` remanescentes para `var(--fs-1, 12px)`:**
   - `www/css/bible-search.css` (2 ocorrências);
   - `www/css/maps.css` (3 ocorrências);
   - `www/css/gemini-notebook.css` (3 ocorrências).
3. **Estender polaridade `midnight`/`oled` (`[data-theme-mode="dark"]`) e suporte `sepia`:**
   - Em `bible-search.css`, `maps.css`, `library.css` e `gemini-notebook.css`: em toda regra `[data-theme="dark"]`, acrescentar `, [data-theme-mode="dark"]` para que `midnight` e `oled` deixem de herdar superfícies/bordas claras!
   - Em `library.css` e `gemini-notebook.css` (que hoje não têm nenhuma regra de tema sépia): conferir qualquer cor `#ffffff` / `#f...` hardcoded fora de área de página PDF (`[data-pdf-mode]`) e trocar por `var(--bg-surface)` / `var(--bg-elevated)` / `var(--bg-subtle)` para que o tema Sépia fique harmonioso.
   - **GUARDRAIL SAGRADO (`docs/design.md`):** **NUNCA** inverter nem tingir capas de livros, miniaturas de fotos, páginas de PDF (fora do modo de inversão explícito já escolhido pelo usuário) ou tiles de mapa!
4. **Conferir `ajustes-fabio.css:1413, 1572`:** se ainda tiver `outline: none !important;` após `A15a`/`A15b`, substituir por `:focus:not(:focus-visible)` para manter foco acessível de teclado.

- **Invariantes:**
  - Busca Global (filtros exemplo B, tela inicial largura cheia, plurais) intacta;
  - Biblioteca (capas sem corte, progresso só quando > 0%, alvo 44px) intacta;
  - Mapas (botões nomeados Camadas/Régua 44px, faixa de contexto, rodapé) intactos.
- **Validação:**
  - Capturas headless `800×1280` e `1280×800` em `sepia`, `dark` e `midnight` em Busca Global, Mapas, Biblioteca e Caderno IA (0 overflow, 0 bloco branco indevido em `midnight`/`oled`, 0 imagem invertida).

---

### Lote `UX-5` (`UX-5a`, `UX-5b`, `UX-5c`) — Confiabilidade de Interações: Fim da Tempestade de `render()` e Vazamento de Observers nas 15 Telas Restantes

> **Por que dividido em 3 sublotes de 5 arquivos exatos (`UX-5a`, `UX-5b`, `UX-5c`):** respeita o teto de 5 arquivos da skill `.agent/skills/arquitetura-modular/SKILL.md` e permite testar e commitar cada bloco sem risco.
> **Pré-requisito já entregue pelo Zé em `A13a` (`97cdc2f`) e `A13b` (`35353ea`):** `createVerseTextLoader({ getPath, onBatchReady })` em `comparison-version-picker.js` e `createSentinelTracker()` em `auto-load-more.js` já existem e foram validados!

#### Padrão técnico único a aplicar em cada arquivo listado abaixo
1. **Substituir o padrão `verseTextFor()` solto (que chama `render()` uma vez por versículo resolvido):**
   - Trocar o `Map` + `readVersePlainText().then(() => render())` individual pelo helper `createVerseTextLoader({ getPath: () => biblePath, onBatchReady: () => { if (!destroyed) render(); } })` de `comparison-version-picker.js`.
   - Ao trocar de Bíblia de comparação no seletor, chamar `verseLoader.clear()` (ou recriar o loader) antes de `render()`.
   - **Resultado:** 20 versículos carregando numa página disparam **1 único `render()`** em vez de 20 reconstruções completas de DOM + rebind de listeners!
2. **Rastrear e limpar TODOS os `bindAutoLoadSentinel` com `createSentinelTracker()`:**
   - Instanciar `const sentinels = createSentinelTracker();` no escopo da montagem da tela.
   - No início de todo `render()` (antes de trocar `innerHTML`) e dentro do `cleanup()`/`destroy()` da tela: chamar `sentinels.clearAll()`.
   - Envolver toda chamada `bindAutoLoadSentinel(...)` em `sentinels.track(bindAutoLoadSentinel(...))`.
3. **Verificação extra de higiene em cada tela tocada:**
   - Garantir que `destroyed = true` no `cleanup()` bloqueie qualquer callback assíncrono tardio (`setTimeout`, `requestAnimationFrame`, `.then()`).
   - Em `people-places-map-view.js:877-885`: limpar `let timer` da busca no `cleanup()` (hoje dispara `onQuery` 220ms após sair da aba!).
   - Em `visual-studio-hapax.js:220`: passar `{ signal: activeAbort.signal }` para `lookupExactAcrossDictionaries` (se ainda não passado) e abortar ao trocar busca ou sair da aba!

#### Divisão exata dos 3 sublotes (5 arquivos cada)
- **`UX-5a` (5 arquivos):**
  1. `www/js/ui/map-water-survival-view.js`
  2. `www/js/ui/people-places-map-view.js` *(inclui cleanup do `timer` de busca em `L877-885`)*
  3. `www/js/ui/visual-studio-hapax.js` *(inclui `AbortSignal` em `lookupExactAcrossDictionaries`)*
  4. `www/js/ui/visual-studio-echoes.js`
  5. `www/js/ui/visual-studio-syntax-search.js`
- **`UX-5b` (5 arquivos):**
  1. `www/js/ui/visual-studio-agriculture.js`
  2. `www/js/ui/visual-studio-argument-map.js`
  3. `www/js/ui/visual-studio-demography.js`
  4. `www/js/ui/visual-studio-house.js`
  5. `www/js/ui/visual-studio-money.js`
- **`UX-5c` (5 arquivos):**
  1. `www/js/ui/visual-studio-parallel-chronology.js`
  2. `www/js/ui/visual-studio-realia.js`
  3. `www/js/ui/visual-studio-rhetoric.js`
  4. `www/js/ui/visual-studio-temple.js`
  5. `www/js/ui/visual-studio-catena-network.js`

- **Invariantes:**
  - Nenhuma mudança visual nas 15 telas;
  - Trocar versão de comparação continua atualizando os versículos sem perder filtros nem scroll (`captureEvScroll`/`restoreEvScroll` preservados);
  - Rolagem infinita continua carregando até `"Fim da lista"`.
- **Validação (por sublote):**
  - `node --check` nos 5 arquivos do sublote;
  - Em Chromium headless `800×1280`: abrir cada uma das 5 telas do sublote, confirmar 0 erro de página, abrir/fechar sem vazamento de sentinela e verificar que o loader coalesce múltiplos versículos num único render.

---

### Lote `UX-6` — Polimento Final de Interações, Foco, Segurança XSS Remanescente e Modo Púlpito

- **Camadas afetadas:** `ui/`
- **Arquivos (5):**
  1. `www/js/ui/verse-actions-menu.js`
  2. `www/js/ui/dictionary-hub-search-view.js`
  3. `www/js/ui/exegesis-resource-insert-dialog.js`
  4. `www/js/ui/people-tree-modal.js`
  5. `www/js/ui/pulpit-mode-view.js`

#### Alterações exatas
1. **`www/js/ui/verse-actions-menu.js:990-993, 1343-1365`:**
   - **Foco na busca de notas (`L990-993`):** ao digitar em `#vam-note-search`, atualizar **somente** o contêiner da lista de notas (ex.: `#vam-note-list`), **nunca** chamar `render()` substituindo `modal.body.innerHTML` e matando o `<input>` e o teclado virtual do tablet!
   - **Reentrância assíncrona (`L1343-1365`):** adicionar contador `let openMenuSeq = 0;` no topo de `openVerseActionsMenu(...)`. Antes de montar o painel após `await getActiveOpenNote()`, verificar `if (mySeq !== openMenuSeq) return;` e sempre fechar/limpar o menu + listener `keydown` anterior antes de anexar o novo (impede 2 painéis sobrepostos em toque duplo rápido).
2. **`www/js/ui/dictionary-hub-search-view.js`:**
   - Importar `sanitizeHtmlAllowlist` de `./word-editor/word-engine.js` (criado por você no `A14a`, commit `01772ae`!) e aplicar no HTML de verbete expandido renderizado na tela (resolvendo a pendência que você mesmo anotou no `estado-atual.md` no `A14a`!).
3. **`www/js/ui/exegesis-resource-insert-dialog.js:538-587`:**
   - Aplicar `sanitizeHtmlAllowlist` no `row.data` de dicionário interno (`L587`, ou via serviço extraído em `A20`) para eliminar a última brecha XSS de dicionário interno;
   - Garantir que a busca de termos internos neste diálogo também seja tolerante a acento/caixa (ex.: `"Jerusalém"` encontra `"JERUSALÉM"`), reutilizando o serviço de `A20` se já extraído.
4. **`www/js/ui/people-tree-modal.js:797, 2328, 2731-2735`:**
   - Antes do `await ensureTheographicPeopleLoaded()` (`L2734`), exibir estado visual honesto de carregamento (`"Carregando personagens bíblicos…"`) em `#pt-body` para nunca mostrar tela branca;
   - Guardar callbacks de `setTimeout`/`requestAnimationFrame` (`L797, 2328`) checando se o modal ainda está aberto/montado (`!destroyed` / `bodyEl.isConnected`), evitando erro ao fechar rápido.
5. **`www/js/ui/pulpit-mode-view.js:853-863, 891-912`:**
   - **Gesto horizontal seguro (`L853-863`):** ao calcular swipe no `touchend`, capturar `startY`/`endY` além de `startX`/`endX` e só avançar/voltar bloco se `Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.4` (impede que uma rolagem vertical levemente diagonal troque de bloco durante a pregação!).
   - **WakeLock resiliente (`L891-912`):**
     - Ao receber o evento `release` no `wakeLock`, zerar `wakeLock = null` (permitindo reaquisição automática no `visibilitychange` ao voltar à tela);
     - Se `close()` for chamado enquanto `await navigator.wakeLock.request('screen')` ainda estiver pendente, liberar imediatamente a trava recém-recebida (`if (destroyed) { lock.release().catch(() => {}); return; }`) para nunca vazar a tela acesa depois de sair do Modo Púlpito!

- **Invariantes:**
  - Menu `⋮` do versículo mantém área de toque 32/40px e todas as ações (Notas, Estudos, Comparar, Comentários, Grafo, Variantes, Dossiê, etc.);
  - Modo Púlpito mantém layout da **opção B** aprovada pelo Fabio (`b673e15`: texto à esquerda, roteiro à direita com AGORA/DEPOIS/FECHO, cronômetro, vibração nos marcos, TTS desligado por padrão);
  - Personagens mantém filtros em 3 linhas de 44px e homônimos distinguíveis (Rodadas 3 e 5).
- **Validação:**
  - `node --check` nos 5 arquivos;
  - Em Chromium headless `800×1280`:
    - Digitar 5 letras seguidas em `#vam-note-search` verificando que `document.activeElement.id === 'vam-note-search'` continua focado após cada letra;
    - Testar payload `<img src=x onerror=alert(1)>` no verbete expandido de `dictionary-hub-search-view` (sanitizado sem perder texto);
    - Testar swipe diagonal (`dx=60, dy=90`) no Modo Púlpito (não troca bloco) vs swipe horizontal (`dx=90, dy=15`, troca bloco).

---

## 4. Critério de Conclusão da Fila `UX-1` → `UX-6`

Ao encerrar o `UX-6`:
1. Todos os 8 itens da tabela da Seção 2 marcados com `[x]` e hash do commit;
2. Zero erros de sintaxe (`node --check`) e zero erros de página em headless `800×1280` e `1280×800`;
3. Resumo claro em `docs/estado-atual.md` listando o que fica pendente de conferência visual do Fabio no tablet (lupa da Busca Global, Nuvem de Palavras em `midnight`, badge `*` no `dark`, foco de teclado/busca, temas `midnight`/`oled`/`sepia`, Modo Púlpito).
