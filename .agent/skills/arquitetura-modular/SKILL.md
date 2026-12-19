---
name: arquitetura-modular
description: >-
  Guia obrigatório de arquitetura modular para o repositório Go Bible (estudo-biblico).
  Use antes de criar, alterar ou refatorar qualquer funcionalidade, módulo, serviço ou tela
  para separar camadas, limitar o escopo a lotes pequenos (3–5 arquivos) e evitar acoplamento.
---

# Skill: Arquitetura Modular (`arquitetura-modular`)

Esta skill define o processo obrigatório antes de criar ou modificar qualquer código no aplicativo **Go Bible** (`estudo-biblico`). Respeita integralmente as regras do `AGENTS.md` (100% pt-BR na interface, "Texto Original" na UI, leitura estritamente read-only nos módulos originais, sem regressões na barra superior e na regra do painel).

---

## 1. Planejamento Sequencial Obrigatório (Antes de Editar Qualquer Arquivo)

Antes de escrever ou alterar código, execute um raciocínio sequencial (usando o servidor MCP `sequential-thinking` quando disponível, ou estruturado passo a passo) respondendo explicitamente a estes 3 itens:

### a) Qual camada é afetada?
Classifique cada mudança em uma das **5 camadas** abaixo (mesmo durante a convivência com a estrutura legada mapeada em `ARCHITECTURE.md`):

| Camada | Responsabilidade estrita | Dependências permitidas |
|---|---|---|
| **`domain/`** | Regras de negócio puras, cálculos, parsers, validadores, ordenações determinísticas | Apenas JS puro e `contracts/` (**nunca** DOM, Capacitor, SQLite, rede ou `localStorage`) |
| **`contracts/`** | Interfaces, formatos de entrada/saída, schemas, constantes e códigos de erro | Apenas JS puro |
| **`adapters/`** | Acesso a SQLite read-only, sistema de arquivos, IndexedDB, `localStorage`, APIs externas (Gemini, Google Cloud) e bridges nativas Android | `contracts/`, `domain/` e APIs da plataforma (`native-bridge.js`, `fetch`) |
| **`state/`** | Gerenciamento de estado global/de sessão, eventos (`eventBus`) e orquestração de casos de uso | `domain/`, `contracts/` e `adapters/` |
| **`ui/`** | Telas, modais, componentes visuais, temas (`tokens.css`) e interação com o usuário | `state/`, `contracts/` e utilitários visuais (**nunca** queries SQL, chamadas diretas de API externa ou regra de negócio embutida) |

> **Regra de direção de dependência:** `ui/` → `state/` → `domain/` ← `adapters/`, todos compartilhando `contracts/`. Nenhuma camada interna pode importar `ui/`.

### b) Quais arquivos serão tocados?
- Liste explicitamente os caminhos exatos dos arquivos a criar ou editar.
- **Teto rígido por lote: 3 a 5 arquivos.**
- **Quebra automática em lotes:** se a tarefa exigir mexer em **mais de 5 arquivos**, divida o trabalho automaticamente em lotes independentes de 3 a 5 arquivos, apresente o plano de lotes ao usuário e **peça confirmação antes de avançar para o próximo lote**.

### c) O que NÃO pode quebrar (Invariantes)?
Liste os invariantes afetados antes de começar, por exemplo:
- Arquivos originais do usuário (`.mybible`, `.ebapp`, PDFs, EPUBs) permanecem 100% **read-only**;
- Contratos consolidados do `AGENTS.md` (barra superior de 2 caixas, sem popup das 4 áreas, exclusão permanente de notas, versão de comparação escolhível, selos `Fato`/`Inferência`/`Modelo`, temas Claro/Sépia/Escuro);
- Compatibilidade com chaves de armazenamento e dados já salvos no tablet do usuário.

---

## 2. Proibições Explícitas

É **estritamente proibido**:
1. **UI chamando SQLite, bridge nativa bruta ou API externa diretamente:** nenhum arquivo em `ui/` pode conter queries SQL (`SELECT`/`INSERT`/`queryModule`), chamadas diretas a `callGeminiGenerateContent`/`fetch` de API externa ou lógica de persistência em banco. Tudo passa por `state/` ou `adapters/`.
2. **Arquivos monolíticos misturando responsabilidades:** não concentrar busca de dados, regra de negócio, geração de HTML gigante e coordenação de estado num mesmo arquivo. Novos arquivos devem ter responsabilidade única e tamanho contido; ao mexer em um monólito existente, extraia a nova lógica para um módulo dedicado em vez de engordar o monólito.
3. **Alterações fora do escopo pedido:** não renomeie, mova ou "limpe" arquivos não relacionados à tarefa atual sem autorização explícita.

---

## 3. Contrato Obrigatório para Toda Nova Função ou Ferramenta

Toda nova função pública, serviço ou ferramenta deve declarar claramente (em JSDoc conciso e na implementação):

1. **Nome claro:** verbo + substantivo descritivo da responsabilidade única (ex.: `validateHarpaScore`, `listBookAnnotations`).
2. **Entrada esperada:** parâmetros explícitos, tipos/estruturas aceitas e valores padrão/validação de entrada.
3. **Saída esperada:** estrutura determinística de retorno (sem retornar formas incompatíveis entre caminhos de código).
4. **Tratamento explícito de erro:**
   - Nunca engolir erros silenciosamente nem exibir exceção técnica crua ao usuário;
   - Retornar/propagar erro estruturado (código + mensagem amigável em **pt-BR** via `user-facing-error.js`, enviando detalhe técnico apenas para log/cópia de diagnóstico).

---

## 4. Checklist de Validação ao Final de Cada Lote

Antes de concluir um lote ou pedir aprovação para o próximo:
1. Conferir que o lote tocou **no máximo 5 arquivos** (ou foi previamente autorizado).
2. Rodar verificação de sintaxe (`node --check`) em todos os arquivos JS criados/editados.
3. Confirmar ausência de violações de camada (`ui/` sem SQL/API direta; `domain/` sem DOM/bridge).
4. Confirmar que nenhum invariante listado na etapa 1(c) foi quebrado.
5. Resumir o que foi entregue no lote e, havendo lotes pendentes, **parar e pedir confirmação** antes de iniciar o próximo.
