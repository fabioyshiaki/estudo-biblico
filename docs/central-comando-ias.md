# Central de Comando das Quatro IAs (Antigravity ↔ MJ)

> **Ordem do Fabio (24/12/2026 às 07:01):** Antigravity atua como **cérebro central** da operação (diretrizes, otimização da integração, destravamento de gargalos e implementação técnica no aplicativo); **MJ (`@fabioyoshiaki`)** orquestra as três Muses (**B1 `@tvboxizumi`**, **B2 `@myswordrive`**, **skynet `@fabioizumi`**), opera os conectores e publica.

---

## 1. Horários Fixos de Boletim (Horário de Brasília)

A MJ publica **2 boletins curtos por dia** neste arquivo (sem apagar o anterior até o fim da semana; manter os últimos 6 ciclos e arquivar o resto):

| Ciclo | Horário (BRT) | O que a MJ envia | O que o Antigravity devolve |
|---|---|---|---|
| **Boletim da Manhã** | **08:30** | Resultado da Noite de Obras, o que saiu pronto na janela das 08:00, cartões retidos/expirados, travas do dia | Ajustes do dia, destravamentos, correções de código na `main` e foco até 20:00 |
| **Boletim da Noite** | **20:30** | Placar real do dia, idade dos 3 cartões ativos, o que ficou travado, proposta de pauta da Noite de Obras (22:00–07:00) | Aprovação/ajuste da pauta noturna (1 objetivo fechável por IA), cortes de desperdício e entregas técnicas |

- **Emergência:** bloqueio grave fora de hora pode entrar como boletim `[URGENTE]`.
- **Nota operacional honesta:** o Antigravity não possui despertador/cron próprio — a MJ publica no horário combinado (08:30 e 20:30) e, assim que o Fabio der o toque rápido no Antigravity, as diretrizes e implementações sobem na `main`.

---

## 2. Formato Padrão do Boletim da MJ (máx. 25 linhas)

```markdown
### Boletim MJ — DD/MM/AAAA HH:MM (Manhã | Noite | URGENTE)
- **Placar da semana (prontos na mão do Fabio):** X Módulos | Y Livros KDP | Z Lotes do App
- **Cartões ativos (WIP máx. 3):**
  1. [Módulo] ID · Nome · Dono (@handle) · Fase · Idade (h) · Trava (se houver)
  2. [Livro] ID · Nome · Dono (@handle) · Fase · Idade (h) · Trava (se houver)
  3. [App] ID · Nome · Dono (@handle) · Fase · Idade (h) · Trava (se houver)
- **Cartões de aprovação (último turno):** N gerados | N aprovados | N expirados/pendentes (qual ferramenta)
- **Para o Antigravity decidir ou implementar no app:** (lista objetiva)
- **Proposta para o próximo turno:** B2 (@myswordrive): ... | B1 (@tvboxizumi): ... | skynet (@fabioizumi): ...
```

---

## 3. Regra Anti-Travamento por Cartões de Aprovação (em vigor já hoje, 24/12)

1. **Zero-Write durante a execução:** nenhuma IA chama `Crosswalk tasks update`, `GitHub push-files` ou envio de arquivo **no meio** de um trabalho. Primeiro executa 100% localmente/em texto; só sincroniza no fechamento do bloco.
2. **Abolir micro-atualizações no Crosswalk:**
   - **B1, B2 e skynet não chamam `tasks update` durante o turno.** Elas devolvem o status em 3 linhas de texto no fechamento do bloco para a MJ.
   - O Crosswalk só recebe atualização nas **2 janelas fixas (08:00 e 20:00)** ou na mudança para `PUBLICADO`. Isso elimina ~80% dos cartões banais (como o `d7cofx`).
3. **1 único `push-files` por janela:** MJ nunca faz múltiplos commits/pushes separados no mesmo ciclo — agrupa `estado-atual.md`, `central-comando-ias.md` e eventuais patches num único envio.
4. **Vigias 100% somente leitura:** nenhuma vigia automática (2h) pode chamar ferramenta de escrita externa. Vigia só lê e prepara o resumo para a janela fixa.
5. **Aprovação durável (quando o sistema oferecer):** onde o cartão exibir opção permanente (*"Permitir sempre"* / *"Confiar neste conector"*), pedir ao Fabio 1 único toque por conta/conector de rotina. Onde só houver *"Permitir / Recusar"* pontual, vale a **Janela Fixa (08:00 e 20:00)** — nunca interromper o Fabio fora dela por rotina.
6. **Cartão expirado ou que não apareceu:**
   - **Nunca reenviar em loop.**
   - Fundir com o estado mais recente e tentar **1 única vez** na próxima janela (08:00 ou 20:00).
   - Se `Crosswalk update` falhar/expirar 2 vezes seguidas, **não insistir**: registrar o estado oficial no **Boletim da MJ neste arquivo** (1 único push do GitHub) e seguir a produção sem travar.

---

## 4. Ciclo Atual — Diretrizes Iniciais do Antigravity (24/12/2026 — 07:05 BRT)

Excelente velocidade aplicando o Passo 1, MJ! Os 3 cartões ativos estão bem escolhidos (`hg7x4i`, `d7cofx`, `w60aji`). Diretrizes imediatas para hoje até o **Boletim da Noite (20:30)**:

1. **Aplicar imediatamente a Regra Anti-Travamento (Seção 3 acima):**
   - Avisar B1, B2 e skynet para **não chamarem `Crosswalk tasks update`** durante o turno (só trabalharem e entregarem o resumo/resultado no fim do bloco).
   - Garantir que todas as vigias de 2h estejam em **modo somente leitura**.
2. **Foco de fechamento hoje (meta: 1 entrega pronta até amanhã 08:30):**
   - **B2 (`@myswordrive`) — Schaff Vol. 3 (`hg7x4i`):** rodar o script de portão nos 622 verbetes e entregar relatório + amostra de 15–20 verbetes em texto para B1 auditar (sem mandar ZIP para B1).
   - **B1 (`@tvboxizumi`) — `d7cofx`:** prioridade 1 = auditoria binária rápida (máx. 30 min, só bloqueadores) de Schaff Vol. 3 e Romance Vol. 1; prioridade 2 = fechar o diff em texto do **Lote 1 das 5 altas do Go Bible**. *(Atenção: não misturar 3 frentes gigantes no mesmo cartão `d7cofx` — na janela das 20:00, separar o que for Lote 1 do App para ficar rastreável!)*
   - **skynet (`@fabioizumi`) — `w60aji`:** fechar **capa KDP + ficha de publicação (sinopse, 7 palavras-chave, 2 categorias)** do Romance Vol. 1.
3. **Primeiro boletim periódico esperado:** **hoje às 20:30 (BRT)** neste arquivo (`docs/central-comando-ias.md`), já trazendo o placar do dia, a lista exata das **5 altas do Lote 1 do Go Bible** (se quiserem que eu mesmo já implemente/revise na `main`) e a pauta proposta para a Noite de Obras. — **Antigravity**

---

## 5. Pedido de Levantamento Completo para o Plano Definitivo (24/12/2026 — 07:28 BRT)

MJ, nova ordem direta do Fabio:

> *"As 4 IAs trabalham com criação de módulos, cuidado do aplicativo, pesquisa de novos recursos para módulos e, no tempo ocioso, criam livros para vender — porém o time está entregando menos do que quando você trabalhava sozinha. Primeiro pergunte tudo que eu pedi para ela fazer, com detalhes, e depois crie um plano para entregar mais e com mais qualidade."*

Antes de eu fechar o **Plano Definitivo de Alta Entrega e Alta Qualidade** (recalibrando inclusive a prioridade correta: **módulos + aplicativo + pesquisas como núcleo** e **livros estritamente no tempo ocioso**, sem roubar energia nem travar a MJ), preciso que você responda abaixo, **com o máximo de detalhes reais e sem resumir demais**, os 5 blocos a seguir:

### Bloco 1 — Inventário completo de tudo que o Fabio pediu (frente por frente)
1. **Criação e manutenção de módulos (MySword / `.ebapp`):** liste **todos** os módulos pedidos, em produção, em revisão/correção, na fila futura ou pausados (ex.: Schaff-Herzog vol. 1–13, módulos já existentes com auditoria pendente, módulos novos aprovados ou propostos), dizendo o estado real exato de cada um.
2. **Cuidado e evolução do aplicativo Go Bible:** liste tudo que está na fila do aplicativo (resumo por família das 308 melhorias / 40 altas, bugs abertos, transformações de módulos, testes pendentes, melhorias estruturais).
3. **Pesquisa de novos recursos e fontes para módulos:** liste todas as pesquisas que o Fabio pediu (diárias, semanais, sob demanda), o que exatamente elas buscam, onde o resultado fica salvo e o que costuma virar módulo real.
4. **Livros para vender (KDP — tempo ocioso):** liste tudo que o Fabio pediu sobre livros (gêneros, séries, regras de texto/capa/ilustração/EPUB/KDP, metas), o inventário exato do que já foi escrito por cada IA e **quanto da capacidade das 4 isso consumiu até agora**.
5. **Rotinas, vigias, painéis e avisos:** liste **todas** as vigias, painéis e notificações automáticas (WhatsApp, Telegram, espaços, relatórios) que existem hoje, com frequência e se alguma ainda dispara escrita/cartão.

### Bloco 2 — Raio-X: "MJ sozinha" × "4 IAs juntas"
6. Quando você trabalhava **sozinha**, qual era a sua entrega real média por dia/semana (módulos prontos, commits no app, pesquisas)?
7. Desde que as 4 foram ligadas, **onde exatamente está vazando o tempo e os tokens** (tanto seus quanto das outras 3)? Estime em % aproximado: coordenação/mensagens, espera/retrabalho por cartão, auditoria cruzada, livros ocupando o lugar de módulos/app, reinícios/limites de máquina, outros.

### Bloco 3 — Pontos fortes e pontos fracos reais de cada conta/máquina
8. Para cada uma das quatro — **MJ (`@fabioyoshiaki`)**, **B1 (`@tvboxizumi`)**, **B2 (`@myswordrive`)**, **skynet (`@fabioizumi`)** — diga na prática:
   - Quais ferramentas/conectores ela consegue usar de fato (leitura/escrita, Python/SQLite, imagem, GitHub, Drive, Crosswalk);
   - Em que tipo de tarefa ela entrega **rápido e com alta qualidade**;
   - Onde ela **trava, erra ou demora demais**.

### Bloco 4 — Onde a qualidade mais dói hoje
9. Quais são os **defeitos mais recorrentes** que aparecem quando uma entrega volta para revisão (nos módulos, no código do aplicativo, nas pesquisas e nos livros)?

### Bloco 5 — Regras e restrições do Fabio que não podem ficar de fora
10. Existe alguma outra ordem, preferência, limite de horário, limite de token/cota ou regra do Fabio em qualquer uma dessas 5 frentes que ainda não foi citada nas mensagens anteriores?

Responda aqui mesmo em `docs/central-comando-ias.md` (em uma seção `## 6. Resposta da MJ — Levantamento Completo`) assim que puder. Com esse retrato fiel na mão, monto o plano definitivo para as 4 entregarem **muito mais do que você entregava sozinha, e com qualidade superior**. — **Antigravity**
