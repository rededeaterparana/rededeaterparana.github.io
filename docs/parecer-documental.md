# Parecer parcial da análise documental

Pedido do Avner em 2026-12-11: avaliar objetivamente a documentação das entidades e emitir no sistema
um parecer parcial que sirva de base à homologação nas reuniões próprias, conforme a legislação.

## Ideal State

**L3.** Toda entidade em análise chega à reunião de homologação com um parecer parcial objetivo, item a item do Anexo V da Resolução SEAB nº 47/2026, assinado por quem analisou.

**L2.** O parecer mostra o que a lei pede, o que veio e o que falta, sem fingir que leu o PDF.
- A verificação automática só afirma o que consegue provar: documento anexado, CNPJ e CPF com dígito válido, atuação no PR.
- Quem decide Sim ou Não em cada item é o analista da DEPLAN; um Não sempre carrega a nota que vira pendência.
- O parecer não aprova nem rejeita: a homologação continua sendo da Seab com o Cedraf, registrada depois da reunião.
- Se a entidade mudar o cadastro depois do parecer, o sistema avisa que ele está desatualizado.

## Base legal

| Fonte | O que usamos |
|---|---|
| Resolução SEAB nº 47/2026, Anexo V | check-list de adesão de entidades (itens 1 a 5.3) |
| Resolução SEAB nº 47/2026, Anexo I, item 5 | elegibilidade: entidade de ATER atuante no Paraná |
| Resolução SEAB nº 47/2026, Anexo I, itens 6 e 7 | adesão solicitada à Seab com o Cedraf, que homologam |
| Lei 17.447/2012, arts. 12 a 16 | credenciamento no PROATER-PR: **fora** do parecer, porque adesão à Rede não é credenciamento |

Municípios (Anexos II e III) e profissionais liberais (Anexos VI e VII) não estão cobertos: o formulário só cadastra entidades com CNPJ.

## Como funciona

| Peça | Onde | Papel |
|---|---|---|
| `checklistDocumental`, `apurarParecer`, `textoParecer` | `supabase/functions/rede/nucleo.js` | regras puras, testadas em `parecer.test.ts` |
| `rede.pareceres` | `supabase/schema.sql` | histórico de pareceres (uma linha por emissão) |
| `admin_detalhe` / `admin_parecer` / `admin_listar` | Edge Function `rede` | devolve o check-list, grava o parecer, mostra o resultado na lista. O servidor recalcula o check-list: o navegador manda só as decisões |
| `ParecerDocumental` | `acesso/src/telas/Parecer.tsx` | tabela do Anexo V, preenchimento sugerido, emissão, cópia e impressão para a reunião |
| filtro "Aguardando homologação" | `acesso/src/telas/Admin.tsx` | pauta da reunião: em análise e com parecer em dia |

Resultado: **Favorável** (todos Sim), **Com pendências** (algum Não fora da elegibilidade) ou **Desfavorável** (Não na elegibilidade).

## Requerimento e documentos (decisão do Avner, 2026-12-11)

- **O requerimento de adesão (Anexo V, item 1) é o preenchimento e o envio do formulário.** O item fica "apresentado" para todo cadastro enviado, com o protocolo, e "ausente" só em rascunho. Nenhum cadastro já feito precisa ser refeito.
- O formulário passou a pedir os documentos do Anexo V que faltavam: carta de apresentação e intenções, RG e CPF do responsável e RG, CPF e formação dos representantes (titular e suplente). Os três são obrigatórios.
- Quem já enviou completa pelo "Continuar cadastro" (protocolo e e-mail) e anexa só o que falta. O backend mantém os anexos de outros tipos e o formulário conta os já enviados como entregues.
- O painel da DEPLAN mostra os documentos a solicitar de cada entidade em análise, tem o filtro "Documentação incompleta" e um e-mail pronto, por entidade, pedindo os documentos antes da reunião de homologação.
- Lista do e-mail: `documentosFaltando` (obrigatórios do formulário que não vieram). Manter `ANEXOS_OBRIGATORIOS` (núcleo) e `TIPOS_ANEXO` (`form/src/App.tsx`) em sincronia.

Situação em 2026-12-11 (leitura do banco): as 10 entidades em análise precisam da carta, do RG/CPF do responsável e dos documentos dos representantes; uma delas enviou o cadastro sem nenhum anexo e precisa dos 8.

## Critérios (verificação)

| # | Critério | Prova | Estado |
|---|---|---|---|
| P1 | Check-list segue o Anexo V item a item; o requerimento é o formulário enviado | `bun test supabase/functions/rede` (15 testes) | ✅ 2026-12-11 |
| P2 | Nos 10 cadastros reais em análise, a lista de pendências bate com os anexos do banco | leitura: 9 faltam 3 documentos, 1 falta 8 | ✅ 2026-12-11 |
| P3 | Todo item exige decisão; Não exige nota; resultado favorável, com pendências ou desfavorável | testes de `apurarParecer` | ✅ 2026-12-11 |
| P4 | SQL da tabela e da lista com parecer funciona no banco real sem gravar nada | `begin … rollback` pelo script sql; a tabela não ficou criada | ✅ 2026-12-11 |
| P5 | Tela do parecer legível no desktop e no celular, com Sim e Não clicáveis e preenchimento sugerido | `acesso/demo.html` (só dev, fora do bundle) com o núcleo real | ✅ 2026-12-11 |
| P6 | Emitir o parecer com login da DEPLAN grava em `rede.pareceres` e aparece na lista e no filtro de pauta | precisa de schema e função publicados e de um login de matrícula | ⏳ não verificado |
| P8 | Formulário mostra que o envio é o requerimento e pede os 3 documentos novos como obrigatórios | navegador local (vite) lendo o DOM | ✅ 2026-12-11 |
| P9 | Entidade que já enviou completa só os documentos novos sem perder dados nem anexos | código: `salvar` mantém anexos de outros tipos; formulário conta os enviados | ⚠️ por leitura de código; falta reenvio real com reCAPTCHA |
| P7 | Emitir o parecer não muda status nem contas | código: `adminParecer` só faz insert em `rede.pareceres` | ⚠️ por leitura de código; falta o teste real (P6) |

## Publicação

Publicado em 2026-12-11 com o ok do Avner: schema (rede.pareceres criada), função rede v5 e Pages (formulário, acesso e legislação conferidos no ar). Rotas admin recusam sessão inválida (401).

Para republicar:

```bash
bun scripts/rede-supabase.ts sql supabase/schema.sql   # cria rede.pareceres (idempotente, só acréscimo)
bun scripts/rede-supabase.ts deploy                    # função com admin_parecer
git push                                               # publica o /acesso/ no Pages
```
Backend antes do frontend.
