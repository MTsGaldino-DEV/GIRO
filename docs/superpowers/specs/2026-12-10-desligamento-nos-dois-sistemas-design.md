# Desligar e reativar valem no GIRO e na NEO

Aprovado por Matheus em 10/12/2026.

## Intenção
Desligar em qualquer um dos dois sistemas vale nos dois. NEO → GIRO já existe
(sincronização). Faltava GIRO → NEO, e por isso a sincronização reativava quem
tinha sido desligado no GIRO.

## Desenho
- "Desligar" no GIRO grava primeiro na NEO (`ativo = false`, data de hoje) e só
  depois no GIRO. "Reativar" faz o inverso e apaga a data.
- Se a NEO falhar, nada muda no GIRO e a tela mostra o erro.
- Quem não tem `neo_id` muda só no GIRO, com aviso na tela.
- Não objetivos: criar ou corrigir cadastro na NEO; excluir na NEO.

## Abordagens
- **Escolhida:** duas ações fechadas (`desligar`, `reativar`) na função
  `giro-colaboradores` da NEO.
- Recusada: chave de serviço da NEO no GIRO (um erro alcança o banco inteiro).
- Recusada: desligamento do GIRO prevalecer sem escrever na NEO (os dois
  sistemas continuariam diferentes).
- Sem histórico novo na NEO: a trilha do GIRO registra quem desligou.
