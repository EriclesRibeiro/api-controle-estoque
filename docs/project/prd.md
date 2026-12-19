# PRD: API de Controle de Estoque IA-First

> **Autor:** Ericles Ribeiro  
> **Status:** Aprovado  
> **Base:** `docs/project/brief.md`

## 1. Visão do Produto

Este projeto é um case público de portfólio cujo principal produto demonstrado é um método de desenvolvimento IA-First operacionalizado por um harness portátil. Uma API enxuta de estoque é o caso de uso para provar, com código e testes reproduzíveis, que o método lida com decisões, qualidade e concorrência — não apenas geração de código.

O público prioritário são recrutadores técnicos e tech leads no Brasil. Desenvolvedores e times que querem adaptar o harness são público secundário. O repositório será escrito principalmente em português, com resumo em inglês no README.

## 2. Problema e Oportunidade

Um repositório que mostra apenas o código final não evidencia como agentes foram orientados, quais decisões foram tomadas, quais limites foram aplicados nem como a correção foi verificada. Isso reduz seu valor como demonstração de engenharia IA-First.

O domínio de estoque torna visíveis dois problemas distintos: reenvios de uma escrita podem aplicar a alteração mais de uma vez; e produtos duplicados ou compras concorrentes podem produzir um estado incorreto. A solução deve demonstrar proteção contra repetição de operações, unicidade de produto por SKU e baixa concorrente segura.

## 3. Objetivos e Não Objetivos

### Objetivos da v1

1. Permitir que um avaliador entenda o problema, o método, as decisões e as evidências partindo do README, sem explicação oral.
2. Disponibilizar um harness portátil que guie agentes ao longo do ciclo documentado, mantenha verificações executáveis e estabeleça limites de autonomia.
3. Demonstrar idempotência e consistência de estoque sob concorrência usando PostgreSQL real.
4. Tornar o projeto reproduzível localmente e na CI e publicá-lo dentro de um timebox de 3–4 semanas em tempo parcial.
5. Usar o projeto como peça central de portfólio e buscar pelo menos três feedbacks qualificados de tech leads ou recrutadores nos 30 dias após a publicação.

### Não objetivos da v1

- Criar interface web/mobile, painel, pagamentos, pedidos completos, reservas ou integrações externas.
- Implementar autenticação, multi-tenancy, logística, previsão de demanda ou deploy público obrigatório. A API v1 é apenas para uso local e não deve ser exposta à internet.
- Publicar transcrições brutas de sessões de agentes ou oferecer suporte/SLA a contribuições externas.
- Extrair o harness como pacote independente.

## 4. Público e Necessidades

### Avaliador técnico (público primário)

Precisa identificar rapidamente o que foi construído, entender o papel da IA e avaliar se decisões e garantias são sustentadas por implementação e testes.

### Desenvolvedor adotando IA-First (público secundário)

Precisa encontrar instruções, templates e verificações que possa compreender e adaptar a outro projeto sem depender de um único fornecedor de agente.

## 5. Experiências Principais

1. **Avaliar o case:** a pessoa abre o README, entende o problema e a solução, navega pelo diagrama e pelos artefatos e encontra evidências executáveis das garantias.
2. **Reproduzir localmente:** a pessoa clona o repositório, inicia as dependências locais com um comando documentado e executa o mesmo comando de verificação usado pela CI.
3. **Usar o harness:** um agente recebe contexto e limites pelo contrato do projeto, segue o fluxo de trabalho e executa verificações; decisões e revisões humanas relevantes ficam registradas.
4. **Repetir uma escrita:** um cliente reenvia a mesma operação com a mesma chave idempotente e obtém a resposta original sem duplicar o efeito.
5. **Comprar o último item:** duas compras concorrentes disputam a última unidade; no máximo uma conclui, o saldo não fica negativo e a outra recebe uma rejeição de negócio.

## 6. Requisitos Funcionais

Prioridade: **M** = obrigatório para a v1; **D** = desejável.

### 6.1 Harness e documentação

- **M — FR-01:** O README deve apresentar o problema, a proposta, um diagrama, como o harness foi aplicado, provas, instruções locais, mapa do repositório e contato. Deve ser escrito em português e incluir resumo em inglês.
- **M — FR-02:** `AGENTS.md` deve ser o contrato canônico do projeto, contendo contexto, estrutura relevante, comandos, limites e critérios de conclusão, sem depender de sintaxe exclusiva de um agente.
- **M — FR-03:** O repositório deve documentar o fluxo de trabalho IA-First e fornecer templates para os artefatos de decisão usados pelo projeto (brief, PRD, HLD/LLD e ADR).
- **M — FR-04:** Um único comando de verificação deve executar as verificações obrigatórias do projeto e ser chamado tanto localmente quanto na CI.
- **M — FR-05:** O harness deve exigir aprovação humana antes de publicar/mesclar mudanças ou acessar segredos. Agentes não podem enfraquecer testes ou verificações sem decisão documentada.
- **M — FR-06:** Um diário curto por milestone deve registrar decisões, correções relevantes e revisões humanas do trabalho assistido por IA; transcrições brutas não fazem parte do produto.
- **D — FR-07:** O ambiente principal de uso será OpenCode. Adaptadores específicos de ferramenta podem ser fornecidos, mas não devem ser necessários para compreender o núcleo portátil.

### 6.2 API de estoque

- **M — FR-08:** A API deve permitir criar produto (com saldo inicial zero), registrar entrada de estoque, registrar compra com baixa e consultar saldo.
- **M — FR-09:** Produtos devem ter SKU único após remover espaços externos e comparar sem distinção entre maiúsculas/minúsculas. Tentar cadastrar um SKU já existente deve ser rejeitado sem criar um segundo produto.
- **M — FR-10:** Toda escrita deve exigir `Idempotency-Key`. Para a mesma operação e conteúdo, a chave deve reproduzir o resultado original sem reaplicar efeitos. Reutilizar a chave com conteúdo diferente deve ser rejeitado como conflito. Chaves não expiram na v1.
- **M — FR-11:** Entradas e compras devem aceitar somente quantidades inteiras positivas.
- **M — FR-12:** Uma compra deve reduzir o estoque somente quando houver saldo suficiente. Uma compra sem saldo suficiente deve ser rejeitada sem alterar o saldo.
- **M — FR-13:** Operação idempotente e alteração correspondente de estoque devem respeitar uma fronteira transacional, de modo que retries ou falhas não deixem efeitos duplicados ou estado parcial.
- **M — FR-14:** O escopo de compra limita-se à baixa de estoque; não inclui pagamento, cliente, expedição ou ciclo de vida de pedido.

## 7. Requisitos Não Funcionais

- **M — NFR-01 (correção):** A API nunca deve permitir saldo negativo, mesmo sob compras concorrentes.
- **M — NFR-02 (verificabilidade):** Testes de integração devem usar PostgreSQL real, não apenas mocks, e provar concorrência, idempotência, SKU único e ausência de efeitos em operações rejeitadas.
- **M — NFR-03 (reprodutibilidade):** Um colaborador deve conseguir executar a aplicação e as verificações localmente com instruções concisas e um comando de inicialização (ex.: Docker Compose).
- **M — NFR-04 (CI):** A CI deve executar o mesmo comando de verificação disponibilizado localmente.
- **M — NFR-05 (rastreabilidade):** Decisões relevantes devem ligar os artefatos, a implementação e as verificações correspondentes.
- **M — NFR-06 (portabilidade):** O contrato e os artefatos centrais do harness não devem depender de um único fornecedor de agente; OpenCode é o cliente principal, não o formato exclusivo do método.
- **M — NFR-07 (idioma):** A documentação principal deve ser em português e o README deve incluir resumo em inglês.
- **M — NFR-08 (licença):** O repositório público deve usar licença MIT; issues ficam abertas para feedback e PRs externos são bem-vindos, sem SLA.

## 8. Critérios de Aceitação

1. Partindo do README, um avaliador consegue localizar o propósito, fluxo do harness, decisões, comandos e provas.
2. Com PostgreSQL real, duas compras simultâneas da última unidade resultam em exatamente uma compra concluída, uma rejeitada e saldo final zero.
3. Repetir uma escrita com a mesma chave e conteúdo reproduz a resposta original e não altera novamente o estado; reutilizar a chave com conteúdo diferente é rejeitado.
4. A criação de dois produtos com o mesmo SKU não resulta em dois registros.
5. Compra sem saldo suficiente e entrada/compra com quantidade inválida não alteram o saldo.
6. O comando de verificação passa localmente e é executado pela CI; os passos locais estão documentados e reproduzíveis.
7. Uma mudança assistida por agente não pode publicar/mesclar ou acessar segredos sem aprovação humana; alterações em verificações exigem decisão documentada.
8. A v1 é publicada dentro do timebox de 3–4 semanas; o autor usa o case em candidaturas e busca três feedbacks qualificados nos 30 dias seguintes.

## 9. Métricas

- **Compreensão:** avaliador percorre o README até as provas sem explicação oral.
- **Correção:** todos os testes de aceitação de idempotência, SKU único e concorrência passam com PostgreSQL real.
- **Reprodutibilidade:** comando único funciona em ambiente local limpo e na CI.
- **Resultado de portfólio:** publicação dentro do timebox, uso em candidaturas e três feedbacks qualificados em até 30 dias.

Estrelas e forks não são critérios de sucesso da v1.

## 10. Escopo de Publicação

- Repositório público chamado `api-controle-estoque`, licenciado sob MIT.
- Issues abertas para feedback; contribuições externas são bem-vindas, sem compromisso de resposta ou prazo.
- Sem requisito de deploy público. A experiência principal é local-first.
- Sem publicar segredos, dados pessoais ou transcrições brutas de agentes.

## 11. Riscos e Mitigações

| Risco | Mitigação |
|---|---|
| O escopo de harness, API e documentação excede o timebox. | Priorizar os requisitos M; manter UI, reservas e integrações fora da v1. |
| A API demonstra apenas um CRUD comum. | Tornar idempotência, SKU único e concorrência critérios de aceitação com testes de integração reais. |
| O harness fica portátil apenas no nome. | Manter o núcleo sem sintaxe de fornecedor e documentar OpenCode como cliente principal/adaptador. |
| O avaliador não distingue trabalho de engenharia de código gerado. | Registrar decisões e revisões humanas por milestone e ligar documentos a testes e implementação. |
| Requisitos de segurança de produção são confundidos com a demo local. | Declarar explicitamente os limites e não apresentar a API como serviço pronto para produção. |

## 12. Decisões em Aberto para LLD e Execução

- Rotas, payloads, códigos de resposta e detalhes de validação do contrato OpenAPI.
- ORM/acesso a dados, migrations e estratégia concreta de transação/baixa atômica.
- Representação do resultado idempotente e tratamento de retries concorrentes; a retenção é indefinida na v1. A normalização sem distinção de caixa e sem espaços externos está definida, mas sua implementação fica para o LLD.
- Definição operacional de “feedback qualificado” para medir a meta de portfólio.
