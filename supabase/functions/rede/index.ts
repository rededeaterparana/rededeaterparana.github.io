// Edge Function "rede": backend da Rede Paranaense de ATER (substitui o doPost/doGet do Apps Script).
// Publicar com verify_jwt = false: o público (formulário, painel) não tem sessão; quem confere o token é esta função.
//
// Público (contrato antigo do Apps Script, para o form e o painel mudarem só a URL):
//   GET  ?action=listar                         -> agregado público do painel
//   POST { ...cadastro }                        -> salva (rascunho ou envio)
//   POST { acao: 'carregar', protocolo, email } -> devolve o cadastro para continuar
//   POST { fn: 'primeiro_acesso', protocolo, email, cpf, senha } -> responsável cria a própria senha
// Com sessão (access token do Auth do c2-parana, o mesmo do DGP-Comando), POST { fn, token, ... }:
//   eu | equipe | senha_temporaria | admin_listar | admin_detalhe | admin_decidir | admin_email
//
// Segredos: SUPABASE_DB_URL (automático), REDE_C2_URL (papel rede_contas no c2, supabase/c2_rede_contas.sql),
// REDE_PONTE_URL + REDE_PONTE_CHAVE (Apps Script: reCAPTCHA e anexos no Drive), REDE_IP_SALT.
import postgres from 'npm:postgres@3.4.5';
import {
  COLUNAS, FILHAS, ORIGENS, STATUS_DECISAO, digitos, emailBoasVindas, gerarProtocolo, gestores, identidadeDoEmail,
  mascararCNPJ, normalizarEmail, protocoloValido, senhaTemporaria, texto, validarCPF, validarCadastro,
  apurarParecer, checklistDocumental, documentosFaltando, emailPendencias, textoParecer,
} from './nucleo.js';

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 3 });
const c2Ligado = () => Boolean(Deno.env.get('REDE_C2_URL'));

/** Situação das contas no c2; vazia enquanto a ponte não existe. */
async function situacao(cpfs: string[]): Promise<{ cpf: string; datageo: boolean; tem_senha: boolean; trocar_senha: boolean; ultimo_login: string | null }[]> {
  if (!cpfs.length || !c2Ligado()) return [];
  return await c2`select * from rede.situacao_conta(${cpfs})`;
}

// Conexão com o c2 aberta só quando uma rota precisa (o cadastro público funciona sem ela).
let _c2: ReturnType<typeof postgres> | null = null;
function c2(strings: TemplateStringsArray, ...valores: unknown[]) {
  const url = Deno.env.get('REDE_C2_URL');
  if (!url) throw new Falha(503, 'As contas de acesso ainda não estão ligadas ao DGP-Comando. Fale com a DEPLAN.');
  _c2 ??= postgres(url, { prepare: false, max: 2, ssl: 'require' });
  // deno-lint-ignore no-explicit-any
  return (_c2 as any)(strings, ...valores);
}
const PONTE_URL = Deno.env.get('REDE_PONTE_URL')!;
const PONTE_CHAVE = Deno.env.get('REDE_PONTE_CHAVE')!;
const IP_SALT = Deno.env.get('REDE_IP_SALT') ?? '';
// Auth do c2-parana (DGP-Comando): URL e anon key são públicas (estão no front do DataGeo).
const C2_URL = 'https://fialxjcsgywvvuxjxcly.supabase.co';
const C2_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZpYWx4amNzZ3l3dnZ1eGp4Y2x5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzIzNjczNTMsImV4cCI6MjA4Nzk0MzM1M30.e3X-LSPVUbxl-P9KLB9TuGB0nkmZ4OrNyHL9SuxaRgM';  // gitleaks:allow (anon key pública do c2)
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;

class Falha extends Error {
  constructor(public status: number, msg: string, public extra: Record<string, unknown> = {}) { super(msg); }
}

function cors(req: Request): Record<string, string> {
  const o = req.headers.get('Origin') || '';
  const ok = ORIGENS.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(o);
  return {
    'Access-Control-Allow-Origin': ok ? o : ORIGENS[0], 'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type',
  };
}

async function sha(s: string): Promise<string> {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function log(acao: string, cnpj: string, detalhe: string, extra: { ip?: string; origin?: string; quem?: string } = {}) {
  try {
    await sql`insert into rede.log (ip_hash, origin, acao, cnpj_mascarado, detalhe, quem) values
      (${extra.ip ?? ''}, ${extra.origin ?? ''}, ${acao}, ${cnpj ? mascararCNPJ(cnpj) : ''}, ${texto(detalhe, 300)}, ${extra.quem ?? ''})`;
  } catch (e) { console.error('log', e); }
}

/** Limite de tentativas: no máximo `max` na janela de `seg` segundos para a chave. Conta esta tentativa. */
async function limitar(chave: string, max: number, seg: number) {
  const [{ n }] = await sql`select count(*)::int as n from rede.tentativas
    where chave = ${chave} and quando > now() - make_interval(secs => ${seg})`;
  if (n >= max) throw new Falha(429, 'muitas tentativas, tente novamente mais tarde');
  await sql`insert into rede.tentativas (chave) values (${chave})`;
  if (Math.random() < 0.02) await sql`delete from rede.tentativas where quando < now() - interval '2 days'`;
}

// ─── Ponte com o Apps Script (reCAPTCHA e anexos no Drive) ─────────────────────────────────────────
async function ponte(op: string, dados: Record<string, unknown>) {
  const r = await fetch(PONTE_URL, {
    method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ acao: 'ponte', op, chave: PONTE_CHAVE, ...dados }),
  });
  const t = await r.text();
  let j: Record<string, unknown>;
  try { j = JSON.parse(t); } catch { throw new Error(`ponte ${op}: resposta inválida (HTTP ${r.status})`); }
  if (j._status !== 200) throw new Falha(Number(j._status) || 502, String(j.erro || `falha na ponte (${op})`));
  return j;
}

async function exigirCaptcha(token: unknown, acao: string) {
  if (!token) throw new Falha(403, 'verificação anti-bot falhou');
  const r = await ponte('captcha', { token, action: acao });
  if (!r.ok) throw new Falha(403, 'verificação anti-bot falhou', { score: r.score });
}

// ─── Contas no Auth do c2 (papel rede_contas) ─────────────────────────────────────────────────────

/** Liga ou desliga o acesso de cada CPF conforme haja entidade APROVADA que o tenha na equipe ou como gestor. */
async function sincronizarCpfs(cpfs: string[], quem: string) {
  const lista = [...new Set(cpfs.filter(validarCPF))];
  if (!lista.length) return {};
  if (!c2Ligado()) {
    // Sem a ponte com o c2 ainda: a decisão vale; as contas entram depois com admin_sincronizar.
    await log('contas_pendentes', '', `${lista.length} CPF(s) sem sincronizar`, { quem });
    return { pendente: lista.length };
  }
  const vinculos = await sql<{ cpf: string; nome: string; entidade: string; aprovado: boolean; gestor: boolean }[]>`
    with v as (
      select q.cpf, q.nome, e.nome_fantasia as entidade, e.status = 'aprovado' as aprovado, false as gestor
        from rede.equipe q join rede.entidades e using (cnpj) where q.cpf = any(${lista})
      union all
      select e.responsavel_cpf, e.responsavel_nome, e.nome_fantasia, e.status = 'aprovado', true
        from rede.entidades e where e.responsavel_cpf = any(${lista})
      union all
      select e.contato2_cpf, e.contato2_nome, e.nome_fantasia, e.status = 'aprovado', true
        from rede.entidades e where e.contato2_cpf = any(${lista}) and e.status <> 'rascunho'
    ) select * from v`;
  const resumo: Record<string, number> = {};
  for (const cpf of lista) {
    const vs = vinculos.filter((v) => v.cpf === cpf);
    const aprov = vs.filter((v) => v.aprovado);
    const ativo = aprov.length > 0;
    const nome = (aprov[0] ?? vs[0])?.nome ?? '';
    const entidades = [...new Set(aprov.map((v) => v.entidade))].join('; ');
    const [{ r }] = await c2`select rede.sincronizar_conta(${cpf}, ${nome}, ${entidades}, ${ativo}, ${ativo}) as r`;
    resumo[r] = (resumo[r] ?? 0) + 1;
    await sql`insert into rede.contas (cpf, ativo, sincronizado_em) values (${cpf}, ${ativo}, now())
      on conflict (cpf) do update set ativo = excluded.ativo, sincronizado_em = now()`;
  }
  await log('contas_sincronizadas', '', JSON.stringify(resumo), { quem });
  return resumo;
}

/** O CPF aparece (como gestor ou na equipe) em alguma entidade fora de rascunho que não seja esta? */
async function vinculadoForaDe(cpf: string, cnpj: string): Promise<boolean> {
  const [{ fora }] = await sql`select exists (
    select 1 from rede.entidades e where e.cnpj <> ${cnpj} and e.status <> 'rascunho' and ${cpf} in (e.responsavel_cpf, e.contato2_cpf)
    union all
    select 1 from rede.equipe q join rede.entidades e using (cnpj) where e.cnpj <> ${cnpj} and e.status <> 'rascunho' and q.cpf = ${cpf}
  ) as fora`;
  return fora;
}

async function cpfsDaEntidade(cnpj: string): Promise<string[]> {
  const eq = await sql<{ cpf: string }[]>`select cpf from rede.equipe where cnpj = ${cnpj}`;
  const [e] = await sql`select responsavel_cpf, contato2_cpf from rede.entidades where cnpj = ${cnpj}`;
  return [...eq.map((x) => x.cpf), ...(e ? gestores(e) : [])];
}

// ─── Leitura ──────────────────────────────────────────────────────────────────────────────────────
async function cadastroCompleto(cnpj: string) {
  const [ent] = await sql`select * from rede.entidades where cnpj = ${cnpj}`;
  if (!ent) return null;
  const out: Record<string, unknown> = { ...ent };
  for (const aba of FILHAS) {
    const cols = COLUNAS[aba as keyof typeof COLUNAS];
    out[aba] = await sql`select ${sql(cols)} from ${sql('rede.' + aba)} where cnpj = ${cnpj} order by seq`;
  }
  out.anexos_enviados = await sql`select tipo_documento, nome_arquivo from rede.anexos where cnpj = ${cnpj} order by seq`;
  return out;
}

let cacheListar: { quando: number; dados: unknown } | null = null;
async function listarPublico() {
  if (cacheListar && Date.now() - cacheListar.quando < 60_000) return cacheListar.dados;
  const linhas = await sql`
    select e.cnpj, e.razao_social, e.nome_fantasia, e.municipio, e.uf, e.tipo_entidade, e.criado_em,
      (select count(*)::int from rede.area_atuacao a where a.cnpj = e.cnpj) as area_atuacao,
      (select coalesce(json_agg(json_build_object('codigo_ibge', a.codigo_ibge, 'municipio', a.municipio) order by a.seq), '[]')
         from rede.area_atuacao a where a.cnpj = e.cnpj) as municipios_atuacao,
      (select count(*)::int from rede.equipe q where q.cnpj = e.cnpj) as equipe_total,
      (select coalesce(sum(quantidade), 0)::int from rede.veiculos x where x.cnpj = e.cnpj) as veiculos_total,
      (select coalesce(sum(quantidade), 0)::int from rede.eq_informatica x where x.cnpj = e.cnpj) as eq_informatica_total,
      (select coalesce(sum(quantidade), 0)::int from rede.eq_rede x where x.cnpj = e.cnpj) as eq_rede_total,
      (select coalesce(sum(quantidade), 0)::int from rede.eq_extensionista x where x.cnpj = e.cnpj) as eq_extensionista_total,
      (select count(*)::int from rede.imoveis x where x.cnpj = e.cnpj) as imoveis_total
    from rede.entidades e where e.status not in ('rejeitado', 'rascunho') order by e.criado_em`;
  const entidades = linhas.map(({ cnpj, ...r }) => ({ cnpj_mascarado: mascararCNPJ(cnpj), ...r }));
  const dados = { entidades, total: entidades.length, gerado_em: new Date().toISOString() };
  cacheListar = { quando: Date.now(), dados };
  return dados;
}

// ─── Cadastro público ─────────────────────────────────────────────────────────────────────────────
type Ctx = { ip: string; origin: string };

async function carregar(corpo: Record<string, unknown>, ctx: Ctx) {
  await exigirCaptcha(corpo.recaptcha_token, 'carregar_cadastro');
  const protocolo = String(corpo.protocolo ?? '').trim().toUpperCase();
  const email = normalizarEmail(corpo.email);
  if (!protocoloValido(protocolo) || !email) throw new Falha(400, 'informe um protocolo válido e o e-mail');
  await limitar('carregar:' + protocolo, 10, 3600);
  const [ent] = await sql`select cnpj from rede.entidades where protocolo = ${protocolo} and lower(email) = ${email}`;
  if (!ent) { await log('carregar_negado', '', protocolo, ctx); throw new Falha(404, 'protocolo ou e-mail não conferem'); }
  const c = await cadastroCompleto(ent.cnpj);
  for (const k of ['criado_em', 'atualizado_em', 'protocolo', 'status', 'decidido_em', 'decidido_por', 'decisao_obs']) delete c![k];
  await log('carregar_ok', ent.cnpj, protocolo, ctx);
  return { ok: true, protocolo, cadastro: c };
}

async function salvar(corpo: Record<string, unknown>, ctx: Ctx) {
  const parcial = corpo.parcial === true;
  await exigirCaptcha(corpo.recaptcha_token, 'cadastro_entidade');
  const v = validarCadastro(corpo, parcial);
  if ('erro' in v) throw new Falha(400, v.erro as string, v);
  const { registro, filhas } = v;
  const cnpj = registro.cnpj;
  await limitar('salvar:cnpj:' + cnpj, 1, 60).catch(() => { throw new Falha(429, 'aguarde um minuto antes de salvar de novo'); });
  if (ctx.ip) await limitar('salvar:ip:' + ctx.ip, 30, 3600);

  const anexos = Array.isArray(corpo.anexos) ? corpo.anexos as Record<string, unknown>[] : [];
  const total = anexos.reduce((a, x) => a + Math.floor(String(x?.base64 ?? '').length * 3 / 4), 0);
  if (total > MAX_TOTAL_BYTES) throw new Falha(413, 'tamanho total dos anexos excede o limite');

  // CNPJ já cadastrado: só sobrescreve quem apresenta o protocolo e o e-mail daquele cadastro.
  const [existente] = await sql`select protocolo, email, status from rede.entidades where cnpj = ${cnpj}`;
  let protocolo: string;
  let status = parcial ? 'rascunho' : 'pendente_revisao';
  if (existente) {
    const proto = String(corpo.protocolo ?? '').trim().toUpperCase();
    const emailAcesso = normalizarEmail(corpo.email_acesso || corpo.email);
    if (!protocoloValido(proto) || proto !== existente.protocolo || emailAcesso !== normalizarEmail(existente.email)) {
      await log('salvar_negado', cnpj, proto, ctx);
      throw new Falha(409, 'CNPJ já cadastrado. Use "Continuar cadastro" com o protocolo e o e-mail informados no primeiro envio.');
    }
    if (parcial && existente.status !== 'rascunho') {
      throw new Falha(409, 'Este cadastro já foi enviado. Para atualizá-lo, preencha os campos obrigatórios e use "Enviar cadastro".');
    }
    protocolo = existente.protocolo;
    // Entidade aprovada continua aprovada ao atualizar; rejeitada que reenvia volta para análise.
    if (!parcial && existente.status === 'aprovado') status = 'aprovado';
  } else {
    protocolo = gerarProtocolo();
  }

  // Anexos primeiro (falha cedo em arquivo suspeito); ficam no Drive, via Apps Script.
  let salvos: Record<string, unknown>[] = [];
  if (anexos.length) {
    const r = await ponte('anexos', { cnpj, razao_social: registro.razao_social, anexos });
    salvos = r.anexos as Record<string, unknown>[];
  }

  const antes = existente ? await cpfsDaEntidade(cnpj) : [];
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${'rede:' + cnpj}))`;
    const linha = { ...registro, protocolo, status };
    await tx`insert into rede.entidades ${tx(linha)}
      on conflict (cnpj) do update set ${tx(linha, Object.keys(linha).filter((k) => k !== 'cnpj'))}, atualizado_em = now()`;
    for (const aba of FILHAS) {
      await tx`delete from ${tx('rede.' + aba)} where cnpj = ${cnpj}`;
      const linhas = filhas[aba].map((l: Record<string, unknown>, i: number) => ({ cnpj, seq: i + 1, ...l }));
      if (linhas.length) await tx`insert into ${tx('rede.' + aba)} ${tx(linhas)}`;
    }
    if (salvos.length) {
      const tipos = salvos.map((a) => String(a.tipo_documento));
      const mantidos = await tx`select tipo_documento, nome_arquivo, drive_file_id, tamanho_bytes, criado_em
        from rede.anexos where cnpj = ${cnpj} and not (tipo_documento = any(${tipos})) order by seq`;
      await tx`delete from rede.anexos where cnpj = ${cnpj}`;
      const todos = [...mantidos, ...salvos].map((a, i) => ({
        cnpj, seq: i + 1, tipo_documento: String(a.tipo_documento ?? ''), nome_arquivo: String(a.nome_arquivo ?? ''),
        drive_file_id: String(a.drive_file_id ?? ''), tamanho_bytes: Number(a.tamanho_bytes) || null, criado_em: a.criado_em ?? new Date(),
      }));
      await tx`insert into rede.anexos ${tx(todos)}`;
    }
  });
  cacheListar = null;
  await log(parcial ? 'rascunho_ok' : 'cadastro_ok', cnpj, protocolo, ctx);
  // Equipe ou gestores mudaram: liga quem entrou e desliga quem saiu (só tem efeito em entidade aprovada
  // ou em quem já tinha acesso por outra entidade).
  if (existente) await sincronizarCpfs([...antes, ...await cpfsDaEntidade(cnpj)], 'cadastro:' + mascararCNPJ(cnpj));

  const anexosEnviados = await sql`select tipo_documento, nome_arquivo from rede.anexos where cnpj = ${cnpj} order by seq`;
  return {
    ok: true, parcial, protocolo, anexos_enviados: anexosEnviados,
    mensagem: parcial
      ? 'Rascunho salvo. Use o protocolo e o e-mail institucional para continuar o preenchimento.'
      : status === 'aprovado' ? 'Cadastro atualizado.' : 'Cadastro recebido. Está em análise pela equipe.',
  };
}

/** Responsável (ou segundo contato) cria a própria senha com protocolo + e-mail + CPF. */
async function primeiroAcesso(corpo: Record<string, unknown>, ctx: Ctx) {
  await exigirCaptcha(corpo.recaptcha_token, 'primeiro_acesso');
  const protocolo = String(corpo.protocolo ?? '').trim().toUpperCase();
  const email = normalizarEmail(corpo.email);
  const cpf = digitos(corpo.cpf);
  const senha = String(corpo.senha ?? '');
  if (!protocoloValido(protocolo) || !email || !validarCPF(cpf)) throw new Falha(400, 'informe o protocolo, o e-mail e um CPF válido');
  if (senha.length < 8 || senha.includes(cpf)) throw new Falha(400, 'a senha precisa de 8 caracteres ou mais e não pode conter o CPF');
  await limitar('primeiro:' + protocolo, 5, 3600);
  const [ent] = await sql`select cnpj, status, responsavel_cpf, contato2_cpf from rede.entidades
    where protocolo = ${protocolo} and lower(email) = ${email}`;
  if (!ent || !gestores(ent).includes(cpf)) {
    await log('primeiro_acesso_negado', ent?.cnpj ?? '', protocolo, ctx);
    throw new Falha(404, 'Os dados não conferem. O CPF precisa ser o do responsável ou do segundo contato do cadastro.');
  }
  // Só entidade aprovada: a DEPLAN conferiu os documentos (estatuto, ata) que identificam o responsável.
  if (ent.status !== 'aprovado') {
    throw new Falha(409, 'A área de acesso é liberada quando a DEPLAN aprovar o cadastro. Até lá, edite o cadastro pelo formulário, com o protocolo e o e-mail.');
  }
  // CPF ligado também a outra entidade: só a DEPLAN define a senha (sem isso, quem cadastra o CPF de
  // outra pessoa numa entidade sua tomaria a conta dela).
  if (await vinculadoForaDe(cpf, ent.cnpj)) {
    await log('primeiro_acesso_outra_entidade', ent.cnpj, protocolo, ctx);
    throw new Falha(409, 'Este CPF também está ligado a outra entidade da Rede. Peça à DEPLAN uma senha temporária.');
  }
  const [{ nome }] = await sql`select coalesce(nullif(case when responsavel_cpf = ${cpf} then responsavel_nome else contato2_nome end, ''), '') as nome
    from rede.entidades where cnpj = ${ent.cnpj}`;
  await sincronizarCpfs([cpf], 'primeiro_acesso');
  const [{ ok }] = await c2`select rede.definir_senha(${cpf}, ${senha}, false) as ok`;
  if (!ok) throw new Falha(409, 'Não foi possível definir a senha desta conta. Fale com a DEPLAN.');
  await log('primeiro_acesso_ok', ent.cnpj, protocolo, ctx);
  return { ok: true, login: cpf };
}

// ─── Área com sessão ──────────────────────────────────────────────────────────────────────────────
type Sessao = { cpf?: string; matricula?: string; admin: boolean; nome: string; quem: string };

async function sessao(token: unknown): Promise<Sessao> {
  if (typeof token !== 'string' || token.length < 20) throw new Falha(401, 'Sessão expirada. Entre de novo.');
  const r = await fetch(`${C2_URL}/auth/v1/user`, { headers: { apikey: C2_ANON, Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Falha(401, 'Sessão expirada. Entre de novo.');
  const u = await r.json();
  const id = identidadeDoEmail(u.email);
  const nome = String(u.user_metadata?.nome ?? '');
  if (id.matricula) {
    const [a] = await sql`select 1 from rede.admins where matricula = ${id.matricula}`;
    if (!a) throw new Falha(403, 'Esta matrícula não tem acesso à administração da Rede. Fale com a DEPLAN.');
    return { matricula: id.matricula, admin: true, nome, quem: 'mat:' + id.matricula };
  }
  if (id.cpf) return { cpf: id.cpf, admin: false, nome, quem: 'cpf:***' + id.cpf.slice(-4) };
  throw new Falha(403, 'Conta sem acesso à Rede.');
}

function exigirAdmin(s: Sessao) { if (!s.admin) throw new Falha(403, 'Acesso restrito à DEPLAN.'); }

async function exigirGestor(s: Sessao, cnpj: string) {
  if (s.admin) return;
  const [e] = await sql`select 1 from rede.entidades where cnpj = ${cnpj} and status <> 'rascunho'
    and ${s.cpf ?? '-'} in (responsavel_cpf, contato2_cpf)`;
  if (!e) throw new Falha(403, 'Você não é responsável por esta entidade.');
}

async function eu(s: Sessao) {
  if (s.admin) return { ok: true, perfil: 'deplan', nome: s.nome, matricula: s.matricula };
  const gestor = await sql`select cnpj, nome_fantasia, razao_social, status, protocolo, email from rede.entidades
    where status <> 'rascunho' and ${s.cpf!} in (responsavel_cpf, contato2_cpf) order by nome_fantasia`;
  const tecnico = await sql`select e.nome_fantasia, e.razao_social, e.status, e.municipio, q.formacao, q.vinculo
    from rede.equipe q join rede.entidades e using (cnpj) where q.cpf = ${s.cpf!} and e.status <> 'rascunho' order by 1`;
  const [conta] = await situacao([s.cpf!]);
  return { ok: true, perfil: gestor.length ? 'responsavel' : 'tecnico', nome: s.nome, cpf: s.cpf, gestor, tecnico,
    datageo: conta?.datageo ?? false };
}

async function equipe(s: Sessao, corpo: Record<string, unknown>) {
  const cnpj = digitos(corpo.cnpj);
  await exigirGestor(s, cnpj);
  const [ent] = await sql`select status, responsavel_cpf, responsavel_nome, contato2_cpf, contato2_nome from rede.entidades where cnpj = ${cnpj}`;
  const membros = await sql<{ nome: string; cpf: string; formacao: string; vinculo: string }[]>`
    select nome, cpf, formacao, vinculo from rede.equipe where cnpj = ${cnpj} order by seq`;
  const pessoas = [
    ...membros.map((m) => ({ ...m, papel: 'técnico' })),
    ...[['responsavel_cpf', 'responsavel_nome', 'responsável'], ['contato2_cpf', 'contato2_nome', 'segundo contato']]
      .filter(([c]) => validarCPF(ent[c]) && !membros.some((m) => m.cpf === ent[c]))
      .map(([c, n, papel]) => ({ nome: ent[n], cpf: ent[c], formacao: '', vinculo: '', papel })),
  ];
  const cpfs = pessoas.map((p) => p.cpf).filter(validarCPF);
  const sit = await situacao(cpfs);
  return {
    ok: true, status: ent.status,
    pessoas: pessoas.map((p) => {
      const c = sit.find((x) => x.cpf === p.cpf);
      return { nome: p.nome, papel: p.papel, formacao: p.formacao, cpf_final: p.cpf.slice(-4), cpf: p.cpf, cpf_valido: validarCPF(p.cpf),
        conta: c ? { datageo: c.datageo, tem_senha: c.tem_senha, trocar_senha: c.trocar_senha, ultimo_login: c.ultimo_login } : null };
    }),
  };
}

async function gerarSenha(s: Sessao, corpo: Record<string, unknown>) {
  const cnpj = digitos(corpo.cnpj);
  const cpf = digitos(corpo.cpf);
  await exigirGestor(s, cnpj);
  const [ent] = await sql`select status from rede.entidades where cnpj = ${cnpj}`;
  if (ent?.status !== 'aprovado') throw new Falha(409, 'A senha da equipe só pode ser gerada depois que a DEPLAN aprovar a entidade.');
  const todos = await cpfsDaEntidade(cnpj);
  if (!validarCPF(cpf) || !todos.includes(cpf)) throw new Falha(404, 'CPF não pertence a esta entidade.');
  if (!s.admin && await vinculadoForaDe(cpf, cnpj)) {
    throw new Falha(409, 'Esta pessoa também está ligada a outra entidade da Rede. A senha dela é gerada pela DEPLAN.');
  }
  await limitar('senha:' + s.quem, 60, 3600);
  await sincronizarCpfs([cpf], s.quem);
  const senha = senhaTemporaria();
  const [{ ok }] = await c2`select rede.definir_senha(${cpf}, ${senha}, true) as ok`;
  if (!ok) throw new Falha(409, 'Não foi possível gerar a senha desta conta. Fale com a DEPLAN.');
  await sql`update rede.contas set ultima_senha_temporaria_em = now(), ultima_senha_temporaria_por = ${s.quem} where cpf = ${cpf}`;
  await log('senha_temporaria', cnpj, '***' + cpf.slice(-4), { quem: s.quem });
  return { ok: true, login: cpf, senha_temporaria: senha };
}

async function adminListar(s: Sessao) {
  exigirAdmin(s);
  const entidades = await sql`
    select e.cnpj, e.razao_social, e.nome_fantasia, e.municipio, e.uf, e.tipo_entidade, e.status, e.email,
      e.responsavel_nome, e.criado_em, e.atualizado_em, e.decidido_em, e.decidido_por, e.decisao_obs,
      (select count(*)::int from rede.equipe q where q.cnpj = e.cnpj) as equipe_total,
      (select count(*)::int from rede.area_atuacao a where a.cnpj = e.cnpj) as municipios_total,
      (select count(*)::int from rede.anexos a where a.cnpj = e.cnpj) as anexos_total,
      coalesce((select array_agg(a.tipo_documento) from rede.anexos a where a.cnpj = e.cnpj), '{}') as anexos_tipos,
      p.resultado as parecer_resultado, p.emitido_em as parecer_em, (p.cadastro_em < e.atualizado_em) as parecer_desatualizado
    from rede.entidades e
    left join lateral (select resultado, emitido_em, cadastro_em from rede.pareceres x where x.cnpj = e.cnpj
      order by emitido_em desc limit 1) p on true
    order by e.atualizado_em desc`;
  const [contas] = await sql`select count(*) filter (where ativo)::int as ativas, count(*)::int as total from rede.contas`;
  // Documentos a solicitar antes da reunião de homologação (só faz sentido para quem já enviou o formulário).
  const lista = entidades.map(({ anexos_tipos, ...e }) => ({
    ...e, docs_faltando: e.status === 'rascunho' ? [] : documentosFaltando(e, anexos_tipos as string[]).map((f) => f.rotulo),
  }));
  return { ok: true, entidades: lista, contas };
}

async function adminDetalhe(s: Sessao, corpo: Record<string, unknown>) {
  exigirAdmin(s);
  const cnpj = digitos(corpo.cnpj);
  const c = await cadastroCompleto(cnpj);
  if (!c) throw new Falha(404, 'Entidade não encontrada.');
  c.anexos = await sql`select tipo_documento, nome_arquivo, drive_file_id, tamanho_bytes, criado_em from rede.anexos where cnpj = ${cnpj} order by seq`;
  const eq = await equipe(s, { cnpj });
  await log('admin_detalhe', cnpj, '', { quem: s.quem });
  return { ok: true, cadastro: c, pessoas: eq.pessoas, ...(await estadoParecer(c)) };
}

// ─── Parecer parcial da análise documental (Res. SEAB 47/2026, Anexo V) ──────────────────────────
// Só lê e grava rede.pareceres: não muda o status nem mexe nas contas. A homologação continua em admin_decidir,
// depois da reunião Seab/Cedraf.
async function estadoParecer(c: Record<string, unknown>) {
  const checklist = checklistDocumental(c, c.anexos as { tipo_documento: string }[]);
  const historico = await sql`select id, emitido_em, emitido_por, emitido_por_nome, cadastro_em, resultado, itens, consideracoes
    from rede.pareceres where cnpj = ${String(c.cnpj)} order by emitido_em desc limit 20`;
  const atual = historico[0] ?? null;
  const desatualizado = atual ? new Date(atual.cadastro_em) < new Date(String(c.atualizado_em)) : false;
  const faltando = documentosFaltando(c, c.anexos as { tipo_documento: string }[]);
  return {
    checklist,
    docs_faltando: faltando.map((f) => f.rotulo),
    email_pendencias: faltando.length && c.status !== 'rascunho' ? emailPendencias(c, faltando) : null,
    parecer: atual ? { ...atual, desatualizado, texto: textoParecer(c, atual) } : null,
    pareceres_anteriores: historico.slice(1).map((p) => ({ emitido_em: p.emitido_em, emitido_por_nome: p.emitido_por_nome, resultado: p.resultado })),
  };
}

async function adminParecer(s: Sessao, corpo: Record<string, unknown>) {
  exigirAdmin(s);
  const cnpj = digitos(corpo.cnpj);
  const c = await cadastroCompleto(cnpj);
  if (!c) throw new Falha(404, 'Entidade não encontrada.');
  if (c.status === 'rascunho') throw new Falha(409, 'O cadastro ainda está em rascunho: a entidade não enviou.');
  c.anexos = await sql`select tipo_documento from rede.anexos where cnpj = ${cnpj} order by seq`;
  // O check-list é recalculado aqui: o navegador manda só as decisões do analista, nunca a situação automática.
  const ap = apurarParecer(checklistDocumental(c, c.anexos as { tipo_documento: string }[]), corpo.decisoes);
  if (ap.erro) throw new Falha(400, ap.erro, { itens: ap.itens });
  const consideracoes = texto(corpo.consideracoes, 2000);
  await sql`insert into rede.pareceres (cnpj, emitido_por, emitido_por_nome, cadastro_em, resultado, itens, consideracoes)
    values (${cnpj}, ${s.quem}, ${texto(s.nome, 150)}, ${c.atualizado_em as string}, ${ap.resultado}, ${sql.json(ap.itens)}, ${consideracoes})`;
  await log('parecer_' + ap.resultado, cnpj, `${ap.pendencias.length} pendência(s)`, { quem: s.quem });
  return { ok: true, ...(await estadoParecer(c)) };
}

/** Ressincroniza as contas de todas as entidades (usar depois de ligar a ponte com o c2). */
async function adminSincronizar(s: Sessao) {
  exigirAdmin(s);
  const linhas = await sql<{ cpf: string }[]>`select cpf from rede.equipe where cpf <> ''
    union select responsavel_cpf from rede.entidades where responsavel_cpf <> ''
    union select contato2_cpf from rede.entidades where contato2_cpf <> ''`;
  return { ok: true, contas: await sincronizarCpfs(linhas.map((l) => l.cpf), s.quem) };
}

async function adminEmail(cnpj: string) {
  const [ent] = await sql`select * from rede.entidades where cnpj = ${cnpj}`;
  if (!ent) throw new Falha(404, 'Entidade não encontrada.');
  const [{ n }] = await sql`select count(*)::int as n from rede.equipe where cnpj = ${cnpj}`;
  return emailBoasVindas(ent, n);
}

async function adminDecidir(s: Sessao, corpo: Record<string, unknown>) {
  exigirAdmin(s);
  const cnpj = digitos(corpo.cnpj);
  const status = String(corpo.status ?? '');
  if (!STATUS_DECISAO.includes(status)) throw new Falha(400, 'Decisão inválida.');
  const obs = texto(corpo.obs, 1000);
  const r = await sql`update rede.entidades set status = ${status}, decidido_em = now(), decidido_por = ${s.quem}, decisao_obs = ${obs}
    where cnpj = ${cnpj} and status <> 'rascunho' returning cnpj`;
  if (!r.length) throw new Falha(404, 'Entidade não encontrada (ou ainda em rascunho).');
  cacheListar = null;
  await log('decisao_' + status, cnpj, obs, { quem: s.quem });
  const contas = await sincronizarCpfs(await cpfsDaEntidade(cnpj), s.quem);
  return { ok: true, status, contas, email: status === 'aprovado' ? await adminEmail(cnpj) : null };
}

// ─── Roteador ─────────────────────────────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  const headers = { ...cors(req), 'Content-Type': 'application/json; charset=utf-8' };
  const responder = (status: number, corpo: Record<string, unknown>) =>
    new Response(JSON.stringify({ ...corpo, _status: status }), { status: 200, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  try {
    if (req.method === 'GET') {
      const action = new URL(req.url).searchParams.get('action') || 'listar';
      if (action !== 'listar') return responder(400, { erro: 'ação desconhecida' });
      return new Response(JSON.stringify(await listarPublico()), { status: 200, headers: { ...headers, 'Cache-Control': 'public, max-age=60' } });
    }
    if (req.method !== 'POST') return responder(405, { erro: 'use POST' });
    const bruto = await req.text();
    if (bruto.length > 40 * 1024 * 1024) return responder(413, { erro: 'envio grande demais' });
    let corpo: Record<string, unknown>;
    try { corpo = JSON.parse(bruto); } catch { return responder(400, { erro: 'requisição inválida' }); }

    const origin = req.headers.get('Origin') || String(corpo.origin ?? '');
    const ipBruto = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
    const ctx: Ctx = { ip: ipBruto ? (await sha(ipBruto + ':' + IP_SALT)).slice(0, 16) : '', origin };
    const fn = String(corpo.fn ?? '');

    if (!fn || fn === 'primeiro_acesso') {
      // Rotas públicas: só a origem do site (ou localhost em desenvolvimento).
      if (!(ORIGENS.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin))) return responder(403, { erro: 'origem não permitida' });
      if (corpo.website_url) { await log('honeypot', '', '', ctx); return responder(400, { erro: 'requisição inválida' }); }
      if (fn === 'primeiro_acesso') return responder(200, await primeiroAcesso(corpo, ctx));
      if (corpo.acao === 'carregar') return responder(200, await carregar(corpo, ctx));
      return responder(200, await salvar(corpo, ctx));
    }

    const s = await sessao(corpo.token);
    const rotas: Record<string, () => Promise<Record<string, unknown>>> = {
      eu: () => eu(s),
      equipe: () => equipe(s, corpo),
      senha_temporaria: () => gerarSenha(s, corpo),
      admin_listar: () => adminListar(s),
      admin_detalhe: () => adminDetalhe(s, corpo),
      admin_decidir: () => adminDecidir(s, corpo),
      admin_parecer: () => adminParecer(s, corpo),
      admin_sincronizar: () => adminSincronizar(s),
      admin_email: async () => { exigirAdmin(s); return { ok: true, email: await adminEmail(digitos(corpo.cnpj)) }; },
    };
    if (!rotas[fn]) return responder(400, { erro: 'função desconhecida' });
    return responder(200, await rotas[fn]());
  } catch (e) {
    if (e instanceof Falha) return responder(e.status, { ok: false, erro: e.message, ...e.extra });
    console.error(e);
    return responder(500, { ok: false, erro: 'falha interna ao processar o pedido' });
  }
});
