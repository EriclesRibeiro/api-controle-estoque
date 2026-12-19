# Fluxo de trabalho IA-First

Este documento descreve como o trabalho assistido por IA é conduzido neste repositório: do problema à verificação, passando por decisões registradas, revisão humana e diário por milestone. O fluxo é portátil — não depende de um fornecedor de agente. O OpenCode é o cliente principal do autor, mas qualquer pessoa ou ferramenta pode segui-lo lendo [`AGENTS.md`](../../AGENTS.md) e os artefatos versionados.

## 1. Princípios

1. **Decisão antes de código.** Requisitos e decisões duráveis ficam versionados em documentos; o código os aplica e os testes os comprovam.
2. **Rastreabilidade ponta a ponta.** Requisito (FR/NFR/AC) → decisão (ADR/HLD/LLD) → implementação → teste/verificação → registro no diário.
3. **Verificação única e compartilhada.** O mesmo comando (`npm run verify`) roda localmente e na CI. Não existe caminho “só na CI” ou verificação manual que substitua a suíte.
4. **Autonomia com limites.** Agentes podem ler, propor, editar e verificar. Publicar/mesclar, acessar segredos e alterar verificações exigem aprovação humana e, quando for o caso, decisão documentada.
5. **Evidência em vez de narrativa.** O diário registra decisões, correções e revisões humanas em texto curto; não publica transcrições brutas de sessões.

## 2. Visão geral do fluxo

```mermaid
flowchart TD
  P[Problema ou oportunidade] --> B[Brief]
  B --> R[PRD: FR, NFR, AC]
  R --> H[HLD: arquitetura e fluxos]
  H --> A[ADRs: decisões duráveis]
  A --> L[LLD: contrato de implementação]
  L --> I[Implementação + testes]
  I --> V[npm run verify]
  V -- falha --> I
  V -- sucesso --> J[Diário do milestone]
  J --> C[Revisão humana]
  C -- mudança solicitada --> B
  C -- aprovado --> U[Publicação / merge humano]
```

Em projetos pequenos, algumas etapas podem ser combinadas no mesmo ciclo, desde que os artefatos finais existam e permaneçam coerentes entre si.

## 3. Etapas, artefatos e gates

| Etapa | Entrada | Saída (artefato) | Gate / revisão | Registro no diário |
|---|---|---|---|---|
| 1. Problema | Dor ou oportunidade | [`docs/project/brief.md`](../project/brief.md) usando o [template de brief](../templates/brief.md) | Revisão humana do escopo e dos critérios de sucesso | Contexto e escopo acordados |
| 2. Requisitos | Brief | [`docs/project/prd.md`](../project/prd.md) usando o [template de PRD](../templates/prd.md) | Aprovação humana dos requisitos M/D e AC | Requisitos aprovados e não objetivos |
| 3. Arquitetura | PRD | [`docs/architecture/hld.md`](../architecture/hld.md) usando o [template de HLD](../templates/hld.md) | Revisão humana de drivers, containers, fluxos, NFRs e deployment | Decisões de alto nível e trade-offs |
| 4. Decisões | HLD e questões abertas | ADRs em [`docs/adr/`](../adr/README.md) usando o [template de ADR](../templates/adr.md) | Decisão humana registrada com status (`Proposed` → `Accepted`) | ADRs criadas, aceitas ou supersedidas |
| 5. Design detalhado | PRD, HLD e ADRs | [`docs/architecture/lld.md`](../architecture/lld.md) usando o [template de LLD](../templates/lld.md) | Revisão humana de contratos, algoritmos, erros, concorrência, observabilidade e cenários | Contratos e cenários obrigatórios congelados |
| 6. Implementação | LLD e ADRs | Código em `src/`, schema/migrations em `prisma/`, testes em `test/` | Revisão incremental; mudanças de contrato regeneram `openapi/openapi.yaml` | Correções relevantes e desvios justificados |
| 7. Verificação | Implementação | Resultado de `npm run verify` (local e CI) | Comando inteiro verde; falhas bloqueiam a conclusão | Evidências: comandos, suítes e resultados |
| 8. Fechamento | Verificação verde | Entrada em `docs/journal/NNNN-milestone.md` + relatório para revisão | Revisão humana do diff e do diário | Decisões, correções e revisões humanas do milestone |
| 9. Publicação | Aprovação humana | Commit, push, PR, merge ou release | **Sempre humano** | Data e escopo publicados, se houver |

## 4. Pontos de decisão

- **Escopo:** algo novo só entra se estiver no PRD ou se o PRD for alterado com aprovação humana. O que está fora da v1 exige novo requisito e, provavelmente, novo HLD/ADR.
- **Decisão durável:** se a escolha afeta arquitetura, contrato, dados, segurança ou processo de verificação, registre uma ADR. ADRs `Accepted` não são editadas para mudar de ideia: crie uma nova ADR e marque a anterior como supersedida.
- **Divergência entre documentos:** pare e proponha a correção documental antes de “resolver no código”. O PRD define requisitos; HLD/LLD/ADRs definem o design.
- **Mudança de verificação:** remover, pular ou afrouxar testes/checks exige decisão documentada e aprovação humana. O agente deve explicar o motivo e o risco antes de qualquer alteração.
- **Falha de verificação:** diagnostique e corrija a causa. Não mascarar com retry infinito, sleep arbitrário, mock do caminho crítico ou exclusão de cenário.

## 5. Limites de autonomia e revisão humana

| Ação | Agente | Humano |
|---|---|---|
| Ler documentos, código e logs | Permitido | — |
| Editar código, testes e documentação dentro do escopo | Permitido, seguindo `AGENTS.md` | Revisa o resultado |
| Rodar `npm run verify` e Compose local | Permitido | — |
| Criar/alterar ADR | Pode propor e redigir | Aprova decisão e status |
| Acessar segredos ou credenciais reais | **Proibido sem aprovação** | Autoriza e fornece por canal seguro |
| Enfraquecer ou remover verificação | **Proibido sem decisão documentada + aprovação** | Aprova a decisão |
| Commit, push, PR, merge, release, publicação | **Proibido sem aprovação explícita** | Executa ou autoriza |
| Aceitar feedback externo e definir prioridades | Pode sugerir | Decide |

O autor mantém revisão humana do diff, das decisões e do diário antes de publicar. A CI reporta o status de `npm run verify`; ela não faz deploy, publicação nem merge.

## 6. Diário por milestone

- Um arquivo curto por milestone em `docs/journal/`, nomeado `NNNN-titulo-curto.md` (ex.: `0001-fundacao-e-api-v1.md`).
- Conteúdo esperado: objetivo do milestone, decisões e links, correções relevantes, evidências de verificação e revisões humanas realizadas ou pendentes.
- Não inclua transcrições de conversas, prompts completos, dados pessoais ou segredos. O diário é um registro curado para avaliadores e para o autor.

## 7. Como adaptar o harness a outro projeto

1. Copie `AGENTS.md`, `docs/harness/workflow.md`, `docs/templates/`, `docs/journal/` e `.github/workflows/verify.yml`.
2. Substitua o contexto e o mapa de estrutura em `AGENTS.md`; mantenha os limites de autonomia e os critérios de conclusão.
3. Defina um comando único de verificação no `package.json` (ou equivalente) e chame-o tanto localmente quanto na CI.
4. Use os templates na ordem brief → PRD → HLD → ADRs → LLD, adaptando a profundidade ao risco do projeto.
5. Mantenha uma fonte de verdade para o contrato (neste projeto, `openapi/openapi.yaml` gerado pela aplicação) e um teste que falhe se ela divergir da implementação.
6. Registre o primeiro milestone no diário no mesmo commit em que a verificação passar, deixando explícito o que foi revisado por humanos.

O núcleo é intencionalmente enxuto: texto versionado, templates e um comando de verificação. Adaptadores de ferramentas (por exemplo, o OpenCode) podem ser adicionados como arquivos finos e opcionais, sem alterar o contrato portátil.
