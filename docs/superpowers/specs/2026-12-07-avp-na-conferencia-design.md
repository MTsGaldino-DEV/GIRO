# Avaliação psicológica (AVP) na sincronização e na conferência

07/12/2026 · aguardando aprovação de Matheus

## Por quê

A sincronização descarta todo arquivo com "PSIC", "AVP" ou "psicossocial" no
nome. Avaliações novas não chegam ao GIRO e a pessoa segue como vencida. Há 54
arquivos de AVP, de 39 pessoas, baixados desde 05/11 e descartados.

## Objetivo

Toda avaliação nova aparece para conferência e, confirmada, atualiza a AVP
(validade de 24 meses). O que o ASO registra como "Av. Psicológica" também pode
ser gravado, na mesma conferência.

Fora do escopo: gravar AVP sem conferência de uma pessoa; ler por modelo o campo
"Av. Psicológica" do ASO; API externa de leitura.

## Caminhos considerados (campo do ASO)

1. **Caixa de marcar na conferência. Escolhido por Matheus.** Um clique, sem
   depender de leitura automática.
2. Ollama lê o campo e marca a caixa: célula pequena, manuscrita, não medido.
3. Ignorar o campo: perde avaliações sem arquivo próprio.

## Como fica a linha na tela

```
NOME · matrícula
arquivo.pdf · Abrir
Tipo [ASO v]  Data [24/11/2026]  Resultado [Apto v]   Confirmar  Ignorar
[ ] Este ASO também registra a avaliação psicológica
```

- **Tipo** vem preenchido pelo nome do arquivo e pode ser trocado (arquivo com
  nome errado).
- **Caixa**: só quando o tipo é ASO, a pessoa exige AVP e o resultado não é
  inapto. Vem desmarcada. Marcada, grava também a AVP, como apta, com a mesma
  data e o mesmo arquivo.
- Cada requisito conclui o próprio item pelas regras que o ASO já segue (0028),
  inclusive o aviso para o QSMS cancelar agendamento.
- A aba passa a se chamar **Conferência de exames**.

## Sincronização

- Nome com PSIC, PISC, AVP, avaliação psicológica ou psicossocial é AVP, mesmo
  que também tenha "ASO" ("ASO -PSIC ..."). "Documentação inicial" segue fora.
- AVP só entra para quem exige AVP, e sempre como pendente.
- Mesmo conteúdo que reaparece com nome de AVP: se estava pendente como ASO, muda
  o tipo; se tinha sido ignorado como ASO, volta para a fila como AVP. Há um
  caso assim hoje.
- Data sugerida: primeiro o OCR (na AVP a data costuma ser impressa); o Ollama é
  a segunda tentativa. Antes de ligar a sugestão, medir contra as AVPs já
  registradas; abaixo de 80% de acerto, ou com muito erro, fica para digitar.

## Recuperação do que foi descartado

Uma rodada única sobre os 54 arquivos, primeiro em simulação. Eles entram na
fila; podem incluir documentos antigos, que você ignora.

## Restrições

- Migration 0029: coluna de tipo em `aso_arquivos` (padrão ASO) e confirmação
  que recebe tipo e a caixa. A chamada antiga precisa continuar funcionando até o
  app novo ser publicado.
- ASO e AVP passam a poder usar o mesmo arquivo: excluir um registro não pode
  apagar o documento do outro.
- Aplicar no banco, rodar a recuperação de verdade e publicar: só com o ok de
  Matheus em cada um.
- Nenhum CPF, nome ou imagem de documento em testes ou commits.

## A critério de quem implementar

Divisão das funções SQL, nomes internos, texto dos motivos na tela e testes.
