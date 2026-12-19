# Templates de artefatos

Templates portáteis para os artefatos de decisão do fluxo IA-First descrito em [`../harness/workflow.md`](../harness/workflow.md). Eles são compatíveis com os documentos já usados neste repositório e podem ser copiados para outro projeto trocando apenas os caminhos e o contexto.

| Template | Use quando | Destino sugerido neste repositório |
|---|---|---|
| [Brief](brief.md) | A ideia ainda é vaga e precisa virar problema, proposta e escopo. | `docs/project/brief.md` |
| [PRD](prd.md) | O brief está acordado e é preciso definir requisitos, prioridades e critérios de aceitação. | `docs/project/prd.md` |
| [HLD](hld.md) | Os requisitos exigem decisões de arquitetura, containers, fluxos e deployment. | `docs/architecture/hld.md` |
| [LLD](lld.md) | A arquitetura está definida e falta o contrato de implementação, dados, erros e testes. | `docs/architecture/lld.md` |
| [ADR](adr.md) | Uma decisão durável precisa de registro próprio, com alternativas e consequências. | `docs/adr/NNNN-titulo-curto.md` |

## Convenções

- **Ordem:** brief → PRD → HLD → ADRs → LLD → implementação → verificação → diário do milestone.
- **Idioma:** documentação principal em português; o README do projeto inclui resumo em inglês.
- **Rastreabilidade:** use IDs estáveis (`FR-01`, `NFR-01`, `AC1`, `ADR-0001`, cenários numerados) e referencie-os entre documentos, código e testes.
- **ADRs:** numeração sequencial com quatro dígitos; uma ADR `Accepted` não é reescrita para mudar de decisão — crie outra e marque a anterior como supersedida. Atualize o índice em `docs/adr/README.md`.
- **Placeholders:** substitua tudo entre `[colchetes]` e remova os comentários de orientação antes de considerar o documento final.
- **Decisões, não narrativa:** registre o que foi decidido, por quê, alternativas e consequências. Não inclua transcrições de conversas nem segredos.
- **Diário:** ao fechar um milestone, registre decisões, correções relevantes, evidências e revisões humanas em `docs/journal/NNNN-titulo-curto.md`.
