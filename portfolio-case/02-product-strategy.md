# 02 — Estratégia do produto

Raciocínio: **Contexto → Problema → Consequência → Oportunidade → Solução.** Cada afirmação traz o status de confiabilidade.

## 1. Público-alvo

| Papel | O que faz no GIRO | Status |
|---|---|---|
| **QSMS** (segurança, saúde e meio ambiente) | Opera a fila: pede a data de liberação ao supervisor, agenda na clínica, acompanha o documento, lança o ASO no GESET. Enxerga a UEN inteira. | CONFIRMADO (`lib/dominio.ts`, migration 0025, `components/sidebar.tsx`) |
| **Supervisor de campo** | Informa quando o colaborador pode ser liberado para o exame, garante o comparecimento e registra o resultado com o ASO anexado. Abre o Radar já filtrado na própria equipe. | CONFIRMADO (decisões de 13/11 e 17/11/2026 refletidas no código) |
| **Admin** | Tudo do QSMS mais gestão de usuários, fila de Tratamento e exclusão de cadastros. | CONFIRMADO (`app/(app)/admin/`) |

Contexto organizacional: UEN 211 da Engelmig, com comunicação à CEMIG como etapa opcional do fluxo (campo de data que não bloqueia). INFERIDO que a Engelmig atua em serviços de rede para a CEMIG; citar nomes de empresas em publicação exige autorização (ver `08-verification-report.md`).

Fato operacional usado pelo projeto: o supervisor acessa pelo celular, em campo, às vezes de luva (por isso botões e campos com no mínimo 42 px, em `docs/identidade-visual.md`). CONFIRMADO como decisão de design; frequência real de uso mobile NÃO VERIFICADA.

## 2. A dor central

**Contexto.** Colaboradores de campo precisam de ASO periódico válido (12 meses) e, para parte deles, de avaliação psicossocial. A validade é uma obrigação recorrente que depende de várias pessoas: quem controla os vencimentos (QSMS), quem libera o colaborador da escala (supervisor), a clínica e o documento final. CONFIRMADO como desenho do fluxo.

**Problema.** Segundo o README, o acompanhamento era feito por e-mail, e a "tarefa" de cada ASO a vencer não tinha dono nem prazo registrados. O próprio documento propõe inverter: o e-mail passa a ser só notificação. O funcionamento detalhado do processo anterior não consta do repositório. CONFIRMADO (intenção declarada) / processo anterior NÃO VERIFICADO.

**Consequência.** Um ASO vencido tira o colaborador de campo ("o colaborador não sobe em poste amanhã", `docs/identidade-visual.md`); e quem nunca teve data registrada é um ponto cego: o texto do projeto o chama de "maior ponto cego da operação" (README, seção do `cross join`). CONFIRMADO como diagnóstico do projeto; magnitude NÃO VERIFICADA.

**Oportunidade.** Transformar cada vencimento futuro numa tarefa com dono, etapa e prazo, visível a todos, e fazer o sistema, e não a disciplina das pessoas, garantir que as regras sejam seguidas.

**Solução.** O GIRO. Ver seção 4.

## 3. Proposta de valor

> **Cada ASO com dono, prazo e caminho até o fim.**

Essa frase já aparece na tela de login do produto (`components/casca-login.tsx`), o que a torna a proposta de valor mais fiel ao próprio projeto. CONFIRMADO.

Versão de portfólio, em uma frase: *O GIRO transforma o vencimento de cada exame ocupacional em uma tarefa com responsável, prazo e histórico, e mostra a qualquer momento quem não pode trabalhar amanhã.*

## 4. Solução e posicionamento

Princípios que organizam o produto (todos CONFIRMADOS no código ou na documentação):

1. **O semáforo é a linguagem.** Seis estados de conformidade; verde, âmbar, coral e vermelho só existem para isso.
2. **Ausência de registro pesa como vencido.** `sem_registro` e `vencido` têm o mesmo tratamento visual.
3. **Comparecimento não é conformidade.** O ciclo só fecha com o documento de resultado apto anexado; o relógio de 12 meses parte da data do exame lida no documento.
4. **A regra mora no banco.** Transições, SLA e histórico são garantidos por funções e triggers, valendo até para um `UPDATE` manual.
5. **Quem tem a bola está sempre visível.** Cada etapa tem um dono (QSMS ou Supervisão); a interface destaca a "sua vez".

Posicionamento: sistema interno e especializado, de fluxo curto e densidade alta de informação, não um software genérico de SST. A memória compara o GIRO com uma plataforma comercial de SST e decide que ele "segue só com ASO"; o diferencial a preservar é "pendência com dono, etapa e prazo, supervisor liberando colaborador e 'onde está a bola'". CONFIRMADO (memória, 04/11/2026).

## 5. Natureza do projeto e motivação

- Iniciativa própria ou encomenda de cliente? NÃO VERIFICADO. A documentação fala em "decisões do responsável" e em requisitos de QSMS, o que sugere um desenvolvedor trabalhando com um cliente interno; a relação contratual não consta. É a primeira pergunta do `08-verification-report.md`.
- Evidência de requisitos vindos do usuário: pendências de negócio numeradas (P1 a P11 no README), por exemplo "como o vencimento é calculado hoje" e "clínicas por polo", tratadas como perguntas ao QSMS. CONFIRMADO.

## 6. Benefícios esperados (não medidos)

Marcados como esperados, não como resultados:

- Menos alternância entre e-mail, planilhas e pastas para saber o estado de um ASO (a base carregou ASOs e AVPs em PDF para consulta no próprio sistema).
- Visão única, por papel, do que depende de cada pessoa.
- Trilha de quem fez o quê e quando, para auditoria interna.

Nenhum indicador de produtividade, redução de vencidos ou economia de tempo está comprovado no repositório. O Dashboard calcula uma "antecedência média na regularização" (CONFIRMADO no código, `lib/regras-dashboard.ts`), mas o repositório não traz o valor medido de forma verificável (a memória cita 13 dias numa consulta de 19/11/2026: NÃO VERIFICADO e não deve ser publicado sem confirmação).
