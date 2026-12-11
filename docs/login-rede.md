# Login da Rede, acesso externo ao DGP-Comando e banco no Supabase

Pedido do Avner em 2026-12-11.

## Ideal State

**L3.** Quem é da Rede entra com o próprio CPF. Quem está numa entidade aprovada pela DEPLAN recebe, sem pedido manual, acesso externo ao DGP-Comando. A DEPLAN aprova num painel só e sai com o e-mail de boas-vindas pronto.

**L2.** Uma senha por pessoa vale na Rede e no DGP-Comando.
- O banco da Rede mora no Supabase dos Arranjos. A planilha fica congelada como backup.
- O acesso segue o cadastro: aprovar liga, rejeitar ou tirar da equipe desliga.
- A senha do técnico sai do responsável da entidade, sem e-mail automático (o c2 não tem SMTP).
- Ninguém toma a conta de outra pessoa cadastrando o CPF dela.

## Como funciona

| Peça | Onde | Papel |
|---|---|---|
| `acesso/` | rededeaterparana.github.io/acesso/ | login, primeiro acesso, equipe e senhas, painel da DEPLAN |
| Edge Function `rede` | Supabase Arranjos (`cviaqajhzdvvykbdimyr`) | todo o backend; único caminho até o schema `rede` |
| schema `rede` | Supabase Arranjos | entidades, filhas, log, `admins` (matrículas da DEPLAN), `contas` |
| papel `rede_contas` | c2-parana (`supabase/c2_rede_contas.sql`, aplicado em 2026-12-11 pelo SQL Editor) | cria a conta `<cpf>@rede-ater.local` e liga ou desliga `datageo` e `datageo_externo`; não lê nenhuma tabela |
| `Ponte.gs` | Apps Script | reCAPTCHA (o segredo fica no Google), anexos no Drive, exportação, congelamento |

**Fluxo.**
1. A entidade envia o cadastro.
2. A DEPLAN entra com a matrícula e aprova.
3. Na aprovação, o responsável, o segundo contato e cada técnico com CPF válido ganham conta externa no DGP-Comando, ainda sem senha.
4. O responsável faz o primeiro acesso (protocolo, e-mail e CPF) e gera a senha temporária de cada técnico.
5. O técnico troca a senha no primeiro login, na Rede ou no DGP-Comando.

**Regras contra tomada de conta.**
- Primeiro acesso só existe para entidade aprovada.
- Se o CPF aparece em outra entidade (fora de rascunho), só a DEPLAN gera a senha. Isso vale para o primeiro acesso e para a senha temporária.

## Operação

```bash
bun scripts/rede-supabase.ts sql supabase/schema.sql         # schema (idempotente)
bun scripts/rede-supabase.ts sql supabase/admins.local.sql   # matrículas da DEPLAN (arquivo fora do Git)
bun scripts/rede-supabase.ts deploy                          # publica a função rede
bun scripts/rede-supabase.ts segredos                        # REDE_PONTE_URL, REDE_PONTE_CHAVE, REDE_IP_SALT
bun scripts/rede-supabase.ts ponte-c2                        # papel rede_contas no c2 + REDE_C2_URL
bun test supabase/functions/rede                             # testes do núcleo
```

- A migração (`scripts/migrar-planilha.ts`) roda uma vez e registra a virada. Depois disso, ela recusa `--aplicar`.
- Contas aprovadas antes de a ponte com o c2 existir ficam pendentes. Para criá-las, use "Sincronizar contas" no painel da DEPLAN.

## Critérios (verificação)

| # | Critério | Prova |
|---|---|---|
| C1 | Carga da planilha com paridade por aba | `migrar-planilha.ts`: contagens iguais nas 11 abas |
| C2 | Agregado público igual ao do Apps Script | comparação campo a campo; só difere o CNPJ que começa com zero (o antigo mascarava como `***`) |
| C3 | Rascunho, carregar, envio completo e anexo de 3 MB pela função nova | teste no domínio da Rede com reCAPTCHA real |
| C4 | Defesas: origem, anti-bot, honeypot, sessão inválida, CNPJ alheio sem protocolo | respostas 403/400/401/409 |
| C5 | Primeiro acesso recusado para entidade pendente e para CPF ligado a outra entidade | teste com entidade atacante fictícia |
| C6 | Conta criada por SQL faz login de verdade; entidade pendente não entra; técnico removido perde o acesso | 2026-12-11: conta criada por SQL entrou no /acesso/; técnico B entrou como externo (bucket privado e getec_extensao_pr negados, chave pública lida); B revogado ao sair da equipe; responsável perdeu a leitura ao voltar para análise. Contas de teste apagadas |
| C7 | Login por CPF no DGP-Comando | testes do datageo-command (3.053 ok); publicado em 2026-12-11 (commit 29d5c05), bundle com o mapeamento verificado |
