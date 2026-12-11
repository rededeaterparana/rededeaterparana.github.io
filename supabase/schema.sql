-- Rede Paranaense de ATER no Supabase do projeto Arranjos Regionais (cviaqajhzdvvykbdimyr). 2026-12-11.
-- Espelha as abas da planilha (apps-script/Sheets.gs: SCHEMA) e acrescenta aprovação e acessos.
-- Tudo no schema "rede", que NÃO é exposto pela Data API: o único caminho para os dados é a
-- Edge Function "rede" (supabase/functions/rede). Idempotente: pode rodar de novo.

create schema if not exists rede;
revoke all on schema rede from public, anon, authenticated;

create table if not exists rede.entidades (
  cnpj text primary key check (cnpj ~ '^\d{14}$'),
  razao_social text not null default '', nome_fantasia text not null default '',
  inscricao_estadual text not null default '', data_constituicao text not null default '',
  logradouro text not null default '', numero text not null default '', complemento text not null default '',
  bairro text not null default '', cep text not null default '', municipio text not null default '',
  uf text not null default '', tipo_endereco text not null default '', email text not null default '',
  site text not null default '',
  responsavel_nome text not null default '', responsavel_cpf text not null default '',
  responsavel_telefone text not null default '',
  contato2_nome text not null default '', contato2_cpf text not null default '',
  tipo_entidade text not null default '',
  protocolo text not null unique,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  status text not null default 'pendente_revisao'
    check (status in ('rascunho', 'pendente_revisao', 'aprovado', 'rejeitado')),
  -- Decisão da DEPLAN (painel de administração)
  decidido_em timestamptz, decidido_por text, decisao_obs text not null default ''
);

create table if not exists rede.telefones (
  cnpj text not null references rede.entidades on delete cascade, seq int not null,
  tipo text not null default '', codigo text not null default '', ddd text not null default '',
  numero text not null default '', ramal text not null default '', primary key (cnpj, seq));
create table if not exists rede.area_atuacao (
  cnpj text not null references rede.entidades on delete cascade, seq int not null,
  codigo_ibge text not null default '', municipio text not null default '', uf text not null default '',
  primary key (cnpj, seq));
create table if not exists rede.equipe (
  cnpj text not null references rede.entidades on delete cascade, seq int not null,
  nome text not null default '', cpf text not null default '', formacao text not null default '',
  registro_profissional text not null default '', vinculo text not null default '', primary key (cnpj, seq));
create index if not exists equipe_cpf on rede.equipe (cpf);
create table if not exists rede.imoveis (
  cnpj text not null references rede.entidades on delete cascade, seq int not null,
  tipo text not null default '', condicao_uso text not null default '', codigo_ibge text not null default '',
  municipio text not null default '', uf text not null default '', primary key (cnpj, seq));
do $$
declare t text;
begin
  foreach t in array array['veiculos', 'eq_informatica', 'eq_rede', 'eq_extensionista'] loop
    execute format('create table if not exists rede.%I (
      cnpj text not null references rede.entidades on delete cascade, seq int not null,
      tipo text not null default '''', ano int, quantidade int, primary key (cnpj, seq))', t);
  end loop;
end $$;
-- Os arquivos continuam no Drive (pasta privada); aqui só a referência. drive_file_id nunca sai da API pública.
create table if not exists rede.anexos (
  cnpj text not null references rede.entidades on delete cascade, seq int not null,
  tipo_documento text not null default '', nome_arquivo text not null default '', drive_file_id text not null default '',
  tamanho_bytes bigint, criado_em timestamptz, primary key (cnpj, seq));

create table if not exists rede.log (
  id bigint generated always as identity primary key,
  quando timestamptz not null default now(), ip_hash text not null default '', origin text not null default '',
  acao text not null default '', cnpj_mascarado text not null default '', detalhe text not null default '',
  quem text not null default ''
);

-- Quem administra (todos da DEPLAN). Matrícula do SISATER: entra com a mesma senha do DataGeo.
create table if not exists rede.admins (matricula text primary key check (matricula ~ '^\d{2,12}$'), nome text not null default '');

-- Contas de CPF que a Rede já sincronizou no Auth do DataGeo (c2-parana). Espelho, para o painel.
create table if not exists rede.contas (
  cpf text primary key check (cpf ~ '^\d{11}$'),
  ativo boolean not null default false,
  sincronizado_em timestamptz not null default now(),
  ultima_senha_temporaria_em timestamptz, ultima_senha_temporaria_por text
);

-- Limite de tentativas (protocolo + e-mail, primeiro acesso), contado no banco.
create table if not exists rede.tentativas (chave text not null, quando timestamptz not null default now());
create index if not exists tentativas_chave on rede.tentativas (chave, quando);

-- Parecer parcial da análise documental (Res. SEAB 47/2026, Anexo V). Histórico: cada emissão é uma linha nova.
-- Subsidia a homologação na reunião Seab/Cedraf; NÃO altera o status da entidade (isso é admin_decidir).
-- cadastro_em guarda o atualizado_em do cadastro analisado: se a entidade editar depois, o parecer fica desatualizado.
create table if not exists rede.pareceres (
  id bigint generated always as identity primary key,
  cnpj text not null references rede.entidades on delete cascade,
  emitido_em timestamptz not null default now(),
  emitido_por text not null, emitido_por_nome text not null default '',
  cadastro_em timestamptz not null,
  resultado text not null check (resultado in ('favoravel', 'pendencias', 'desfavoravel')),
  itens jsonb not null,
  consideracoes text not null default ''
);
create index if not exists pareceres_cnpj on rede.pareceres (cnpj, emitido_em desc);

do $$
declare t text;
begin
  foreach t in array array['entidades','telefones','area_atuacao','equipe','imoveis','veiculos','eq_informatica',
                           'eq_rede','eq_extensionista','anexos','log','admins','contas','tentativas','pareceres'] loop
    execute format('alter table rede.%I enable row level security', t);
    execute format('revoke all on rede.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- Administradores (DEPLAN): matrículas ficam fora do Git, em supabase/admins.local.sql.
