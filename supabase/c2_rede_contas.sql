-- Ponte Rede ATER -> Auth do DataGeo (projeto c2-parana). Pedido do Avner em 2026-12-11.
-- Aplicada por scripts/ponte_rede_c2.mjs, que troca __VERIFICADOR__ pelo verificador SCRAM do papel.
--
-- O papel rede_contas só executa as funções abaixo e só mexe em contas <cpf>@rede-ater.local:
--   rede.sincronizar_conta : cria a conta do técnico/responsável e liga ou desliga o acesso externo do DataGeo
--   rede.definir_senha     : grava a senha (temporária, com troca obrigatória, ou definitiva)
--   rede.situacao_conta    : existe? tem acesso? precisa trocar a senha? último login
-- Senha sem prefixo: o login por CPF no DataGeo e na Rede manda a senha crua (datageoAuth.js credenciais()).
-- Conta de administrador do DataGeo nunca é mexida.
create schema if not exists rede;
revoke all on schema rede from public, anon, authenticated;

create or replace function rede.cpf_valido(p text) returns boolean language plpgsql immutable set search_path = '' as $$
declare s int; r int; i int;
begin
  if p is null or p !~ '^\d{11}$' or p ~ '^(\d)\1{10}$' then return false; end if;
  s := 0; for i in 1..9 loop s := s + substr(p, i, 1)::int * (11 - i); end loop;
  r := (s * 10) % 11; if r = 10 then r := 0; end if;
  if r <> substr(p, 10, 1)::int then return false; end if;
  s := 0; for i in 1..10 loop s := s + substr(p, i, 1)::int * (12 - i); end loop;
  r := (s * 10) % 11; if r = 10 then r := 0; end if;
  return r = substr(p, 11, 1)::int;
end $$;

-- p_ativo: acesso externo ao DataGeo; p_criar: cria a conta se faltar (com datageo = p_ativo).
-- Devolve: criada | ativada | desativada | inalterada | sem_conta | admin | invalido
create or replace function rede.sincronizar_conta(p_cpf text, p_nome text, p_entidades text, p_ativo boolean, p_criar boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_email text := p_cpf || '@rede-ater.local';
  v_id uuid;
  v_app jsonb;
  v_agora timestamptz := now();
begin
  if not rede.cpf_valido(p_cpf) then return 'invalido'; end if;
  select id, coalesce(raw_app_meta_data, '{}'::jsonb) into v_id, v_app from auth.users where email = v_email;

  if v_id is null then
    if not p_criar then return 'sem_conta'; end if;
    v_id := gen_random_uuid();
    -- Tokens como '' e não null: o GoTrue não lê null nessas colunas.
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
      email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token,
      reauthentication_token, is_sso_user, is_anonymous)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
      '', v_agora,
      jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'datageo', p_ativo,
        'datageo_externo', true, 'rede', true, 'origem', 'rede-ater'),
      jsonb_build_object('nome', left(coalesce(p_nome, ''), 120), 'entidade', left(coalesce(p_entidades, ''), 300),
        'must_change_password', true),
      v_agora, v_agora, '', '', '', '', '', '', '', '', false, false);
    insert into auth.identities (user_id, provider_id, provider, identity_data, created_at, updated_at)
    values (v_id, v_id::text, 'email',
      jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
      v_agora, v_agora);
    return 'criada';
  end if;

  if coalesce((v_app ->> 'datageo_admin')::boolean, false) then return 'admin'; end if;

  if p_ativo then
    if coalesce((v_app ->> 'datageo')::boolean, false) and coalesce((v_app ->> 'datageo_externo')::boolean, false)
       and v_app ? 'rede' then
      update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
          || jsonb_build_object('nome', left(coalesce(p_nome, ''), 120), 'entidade', left(coalesce(p_entidades, ''), 300))
        where id = v_id;
      return 'inalterada';
    end if;
    update auth.users
       set raw_app_meta_data = (v_app - 'revogado_em') || '{"datageo": true, "datageo_externo": true, "rede": true}'::jsonb,
           raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
             || jsonb_build_object('nome', left(coalesce(p_nome, ''), 120), 'entidade', left(coalesce(p_entidades, ''), 300)),
           updated_at = v_agora
     where id = v_id;
    return 'ativada';
  end if;

  if not coalesce((v_app ->> 'datageo')::boolean, false) then return 'inalterada'; end if;
  update auth.users
     set raw_app_meta_data = v_app || jsonb_build_object('datageo', false, 'revogado_em', v_agora),
         updated_at = v_agora
   where id = v_id;
  return 'desativada';
end $$;

-- Grava a senha. p_temporaria = true exige troca no primeiro acesso.
create or replace function rede.definir_senha(p_cpf text, p_senha text, p_temporaria boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not rede.cpf_valido(p_cpf) or length(coalesce(p_senha, '')) < 8 then return false; end if;
  update auth.users
     set encrypted_password = extensions.crypt(p_senha, extensions.gen_salt('bf', 10)),
         raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
           || jsonb_build_object('must_change_password', p_temporaria),
         updated_at = now()
   where email = p_cpf || '@rede-ater.local'
     and not coalesce((raw_app_meta_data ->> 'datageo_admin')::boolean, false);
  return found;
end $$;

create or replace function rede.situacao_conta(p_cpfs text[])
returns table (cpf text, datageo boolean, tem_senha boolean, trocar_senha boolean, ultimo_login timestamptz)
language sql security definer set search_path = '' as $$
  select split_part(u.email, '@', 1),
         coalesce((u.raw_app_meta_data ->> 'datageo')::boolean, false),
         coalesce(u.encrypted_password, '') <> '',
         coalesce((u.raw_user_meta_data ->> 'must_change_password')::boolean, false),
         u.last_sign_in_at
    from auth.users u
   where u.email = any (select c || '@rede-ater.local' from unnest(p_cpfs) c)
$$;

revoke all on function rede.cpf_valido(text) from public, anon, authenticated;
revoke all on function rede.sincronizar_conta(text, text, text, boolean, boolean) from public, anon, authenticated;
revoke all on function rede.definir_senha(text, text, boolean) from public, anon, authenticated;
revoke all on function rede.situacao_conta(text[]) from public, anon, authenticated;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'rede_contas') then
    create role rede_contas login noinherit;
  end if;
end $$;
alter role rede_contas password '__VERIFICADOR__';
alter role rede_contas set statement_timeout = '10s';
grant usage on schema rede to rede_contas;
grant execute on function rede.cpf_valido(text) to rede_contas;
grant execute on function rede.sincronizar_conta(text, text, text, boolean, boolean) to rede_contas;
grant execute on function rede.definir_senha(text, text, boolean) to rede_contas;
grant execute on function rede.situacao_conta(text[]) to rede_contas;
