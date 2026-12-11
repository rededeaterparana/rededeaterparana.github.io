# Rede Paranaense de Assistência Técnica e Extensão Rural

Cadastro público das entidades prestadoras de Assistência Técnica e Extensão
Rural (ATER) que aderirem à rede, com painel de visualização agregada.

## Componentes

| Diretório | O que é | Onde roda |
|---|---|---|
| `landing/` | Landing page e página de legislação (HTML estático + `rede.css` compartilhado) | GitHub Pages |
| `form/` | SPA pública do formulário de adesão (Vite + React + TS + Zod) | GitHub Pages |
| `painel/` | Painel de visualização (Vite + React + TS + Recharts) | GitHub Pages |
| `acesso/` | Área de acesso: login por CPF (entidades) ou matrícula (DEPLAN), equipe e senhas, painel de aprovação da DEPLAN | GitHub Pages |
| `supabase/` | Banco (schema `rede`) e Edge Function `rede`, no projeto Supabase dos Arranjos Regionais | Supabase |
| `apps-script/` | Só a ponte (`Ponte.gs`): reCAPTCHA e anexos no Drive. A planilha ficou congelada como backup | script.google.com |

Banco de dados: Supabase (projeto dos Arranjos, schema `rede`, fora da Data API), desde 2026-12-11.
Anexos: pasta privada no Google Drive, gravados pela ponte do Apps Script.
Login: Auth do DGP-Comando (c2-parana); a mesma senha vale na Rede e no DGP-Comando.
Detalhes, fluxo de aprovação e operação: `docs/login-rede.md`.
Parecer parcial da análise documental (Res. SEAB 47/2026, Anexo V): `docs/parecer-documental.md`.

## Por que esta arquitetura

- **Sem servidor pago, sem container**: GitHub Pages + Apps Script + Sheets cobrem
  o volume esperado (centenas de entidades).
- **Continuidade com a stack atual**: o levantamento de capacidade já usa Google
  Forms + Sheets + Power BI; mantém familiaridade da Assessoria de Planejamento.
- **Auditável**: código todo público; o que é sensível (IDs de planilha, chaves de
  CAPTCHA) vive no `PropertiesService` do Apps Script, fora do Git.

## Segurança (resumo — detalhes em `docs/deploy.md`)

- Planilha e pasta do Drive **restritas** (não compartilhadas por link).
- IDs (`SHEET_ID`, `DRIVE_FOLDER_ID`, `RECAPTCHA_SECRET`, `ALLOWED_ORIGIN`)
  ficam no Script Properties, lidos via `cfg()` em `apps-script/Config.gs`.
- `doPost` valida reCAPTCHA v3 + Origin + rate limit por IP/CNPJ + MIME magic bytes.
- `doGet` retorna apenas campos não-pessoais (sem CPF, sem e-mail individual).
- LGPD: aviso e consentimento explícito no formulário.

## Desenvolvimento local

```bash
# Formulário
cd form && npm install && npm run dev

# Painel
cd painel && npm install && npm run dev
```

Variáveis necessárias (copie `.env.example` para `.env.local`):
- `VITE_API_URL` — URL pública do Web App do Apps Script
- `VITE_RECAPTCHA_SITE_KEY` — site key (pública) do reCAPTCHA v3
