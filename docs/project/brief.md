# PRODUCT BRIEF: API de Controle de Estoque IA-First

> **Autor:** Ericles Ribeiro

## Resumo Executivo

Um repositório público de portfólio que demonstra uma metodologia de desenvolvimento IA-First, da concepção à verificação. Seu entregável principal é um harness portátil de agentes, apoiado por documentação de produto e arquitetura; uma API enxuta de controle de estoque exercita o método em problemas reais de consistência. O case é voltado primeiro a recrutadores e tech leads no Brasil, com documentação principal em português e resumo em inglês.

## Problema

Portfólios que usam IA podem mostrar o artefato final sem tornar visível o processo que o produziu: contexto e instruções não versionados, decisões não registradas e agentes sem critérios de verificação. Isso dificulta que recrutadores avaliem o critério de engenharia do candidato e que outros desenvolvedores reproduzam o método. [SUPOSIÇÃO: essa dor é relevante para o público-alvo e será validada pela apresentação e pelo feedback sobre o repositório.]

Como domínio demonstrador, controle de estoque expõe falhas que um CRUD simples não revela: retries podem duplicar baixas e duas compras simultâneas podem vender a última unidade duas vezes. A API será um caso concreto para demonstrar que o método trata correção e concorrência, não apenas geração de código.

## Solução

O projeto encadeia problema → decisão → harness → implementação → verificação:

- **Artefatos de decisão:** brief, PRD, HLD/LLD e ADRs que orientam o trabalho e mantêm rastreabilidade.
- **Harness portátil:** `AGENTS.md` como contrato do projeto; fluxo de trabalho; templates para artefatos; comando único de verificação usado também pela CI; e guardrails explícitos. Agentes não publicam/mesclam mudanças nem acessam segredos sem aprovação humana e não enfraquecem testes ou verificações sem decisão documentada. OpenCode será o ambiente principal, com adaptações específicas de ferramentas mantidas finas e opcionais.
- **API de estoque:** serviço enxuto em TypeScript/Node e PostgreSQL, com criação de produto, entrada de estoque, compra com baixa atômica e consulta de saldo.
- **Dogfooding público:** desenvolvimento desde o início com o próprio harness, histórico real de decisões e um diário curto por milestone, sem publicar transcrições brutas de sessões.

Escritas exigem `Idempotency-Key`: chave repetida com o mesmo conteúdo reproduz a resposta original sem repetir a alteração; a mesma chave com conteúdo diferente retorna conflito. Na compra, idempotência e baixa de estoque são tratadas transacionalmente no PostgreSQL. A baixa só ocorre se houver saldo suficiente, para impedir estoque negativo ou venda duplicada da última unidade. As chaves não expiram na v1.

## O Que Torna Isto Diferente

Não há um fosso técnico proprietário: o projeto combina práticas conhecidas de documentação orientada a decisões, harness de agentes e verificação automatizada. [SUPOSIÇÃO: essa descrição representa corretamente o estado das práticas relevantes.] Seu valor está em mostrar essas práticas integradas e aplicadas publicamente a um domínio com problemas reais de concorrência — com decisões, código e provas ligados entre si — em vez de apresentar apenas prompts ou o artefato final.

## Quem Isto Serve

- **Público primário — recrutadores técnicos e tech leads no Brasil:** avaliam candidatos a papéis de backend/engenharia e buscam evidências de como trabalham com agentes de IA, decisões técnicas e qualidade. [SUPOSIÇÃO: essas evidências influenciam a avaliação de candidatos.]
- **Público secundário — desenvolvedores e times adotando IA-First:** podem consultar e adaptar o harness e o fluxo documentado.

## Critérios de Sucesso

1. Repositório público, navegável a partir do README, publicado em um timebox de 3–4 semanas em tempo parcial.
2. Testes reproduzíveis com PostgreSQL real demonstram que duas compras simultâneas da última unidade resultam em apenas uma compra concluída e uma rejeitada; retries idempotentes não repetem alterações.
3. Decisões relevantes podem ser rastreadas entre documentação, implementação e verificações; o comando único de verificação funciona localmente e na CI.
4. O autor usa o projeto como peça central de portfólio e obtém pelo menos três feedbacks qualificados de tech leads ou recrutadores nos 30 dias após a publicação.

## Escopo

**Dentro (v1):**
- Documentação de produto e arquitetura, ADRs, README em português com resumo em inglês e diagrama/case study orientado à avaliação de portfólio.
- Harness reutilizável desde a v1, com núcleo portátil e OpenCode como ambiente principal: contrato do projeto, fluxo de trabalho, templates, verificação compartilhada com a CI e guardrails.
- API sem reservas: criar produto, dar entrada, comprar com baixa atômica e consultar saldo; idempotência nas escritas.
- Testes automatizados, integração com PostgreSQL real, CI e execução local reproduzível com um comando (ex.: Docker Compose).
- Licença MIT; issues abertas para feedback e PRs externos bem-vindos, sem compromisso de SLA.

**Fora (v1):**
- Front-end, app mobile ou painel — o foco é método e backend.
- Reservas, pagamentos, integrações fiscais/ERP, logística, multi-tenant e previsão de demanda — ampliam o domínio sem fortalecer a demonstração central.
- Deploy público como requisito — a experiência local reproduzível basta; publicação online pode ser considerada depois.
- Transcrições brutas de sessões, extração do harness como pacote independente e promessa de suporte contínuo a contribuições externas.

## Visão

Se der certo, o repositório se torna uma referência prática e adaptável para desenvolver com agentes de IA sob critérios de engenharia, além de uma peça de portfólio que evidencia como o autor conduz esse trabalho.

## Questões Abertas

- Bibliotecas específicas de TypeScript/Node, desenho interno e contratos detalhados das operações a decidir no LLD.
