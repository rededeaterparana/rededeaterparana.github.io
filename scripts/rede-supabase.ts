// Operação do backend da Rede no Supabase dos Arranjos (cviaqajhzdvvykbdimyr). Nada de segredo é exibido.
//
//   bun scripts/rede-supabase.ts sql <arquivo.sql>   roda SQL no projeto (Management API)
//   bun scripts/rede-supabase.ts deploy              publica supabase/functions/rede (verify_jwt = false)
//   bun scripts/rede-supabase.ts segredos            grava REDE_PONTE_URL, REDE_PONTE_CHAVE e REDE_IP_SALT na função
//   bun scripts/rede-supabase.ts ponte-c2            cria o papel rede_contas no c2 e grava REDE_C2_URL
//   bun scripts/rede-supabase.ts ponte-apps-script   grava a chave da ponte no Apps Script (uma vez)
//
// Credenciais: ACCESS_TOKEN e C2_DB_URL vêm do .env do E:\arranjos-regionais (o mesmo da ponte de senhas
// dos Arranjos). Os segredos da Rede (chave da ponte, sal de IP, senha do papel) são gerados aqui e
// guardados em E:\gestaodeater\.env (fora do Git).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';

export const REF = 'cviaqajhzdvvykbdimyr';
const RAIZ = path.resolve(import.meta.dir, '..');
const ENV_ARRANJOS = 'E:/arranjos-regionais/.env';
const ENV_LOCAL = path.join(RAIZ, '.env');
// Implantação do Web App usada pelo site (memória clasp-deploy-rede-ater).
export const PONTE_URL = 'https://script.google.com/macros/s/AKfycbzSL-0LwdDzuHwKL7eVIrhuYHepxmcyokdDfzDWM52qozIPN1f47B5OeOMIIcU6kmoM/exec';

function lerEnv(arquivo: string): Record<string, string> {
  if (!fs.existsSync(arquivo)) return {};
  return Object.fromEntries(fs.readFileSync(arquivo, 'utf8').split(/\r?\n/)
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]));
}

/** Segredos da Rede: gera o que faltar e grava no .env local. */
export function segredosRede(): Record<string, string> {
  const env = lerEnv(ENV_LOCAL);
  const novos: Record<string, string> = {};
  for (const k of ['REDE_PONTE_CHAVE', 'REDE_IP_SALT', 'REDE_C2_SENHA']) {
    if (!env[k]) novos[k] = crypto.randomBytes(32).toString('base64url');
  }
  if (Object.keys(novos).length) {
    const linhas = Object.entries(novos).map(([k, v]) => `${k}=${v}`).join('\n');
    fs.appendFileSync(ENV_LOCAL, (fs.existsSync(ENV_LOCAL) ? '\n' : '') + linhas + '\n');
  }
  return { ...env, ...novos };
}

const token = () => {
  const t = lerEnv(ENV_ARRANJOS).ACCESS_TOKEN;
  if (!t) throw new Error('Falta ACCESS_TOKEN no .env dos Arranjos');
  return t;
};

async function api(metodo: string, caminho: string, corpo?: BodyInit, tipo = 'application/json') {
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}${caminho}`, {
    method: metodo, body: corpo,
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': tipo, 'User-Agent': 'rede-ater-migracao' },
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status} em ${caminho}: ${t.slice(0, 600)}`);
  return t ? JSON.parse(t) : null;
}

export const sql = (consulta: string) => api('POST', '/database/query', JSON.stringify({ query: consulta }));

async function deploy() {
  const pasta = path.join(RAIZ, 'supabase', 'functions', 'rede');
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify({ entrypoint_path: 'index.ts', name: 'rede', verify_jwt: false })], { type: 'application/json' }), 'metadata.json');
  for (const f of fs.readdirSync(pasta).sort()) {
    if (/\.(ts|js)$/.test(f) && !/\.test\./.test(f)) form.append('file', new Blob([fs.readFileSync(path.join(pasta, f))], { type: 'application/typescript' }), f);
  }
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/functions/deploy?slug=rede`, {
    method: 'POST', body: form, headers: { Authorization: `Bearer ${token()}` },
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`deploy: HTTP ${r.status} ${t.slice(0, 600)}`);
  const j = JSON.parse(t);
  console.log(`função rede publicada: versão ${j.version}, status ${j.status}`);
}

// Verificador SCRAM-SHA-256: o Postgres aceita a senha já cifrada; a senha não vai em texto no SQL.
function scram(senha: string) {
  const sal = crypto.randomBytes(16), it = 4096;
  const sp = crypto.pbkdf2Sync(senha, sal, it, 32, 'sha256');
  const ck = crypto.createHmac('sha256', sp).update('Client Key').digest();
  const sk = crypto.createHmac('sha256', sp).update('Server Key').digest();
  const st = crypto.createHash('sha256').update(ck).digest();
  return `SCRAM-SHA-256$${it}:${sal.toString('base64')}$${st.toString('base64')}:${sk.toString('base64')}`;
}

/** URL de conexão do papel rede_contas no c2 (mesmo host do C2_DB_URL). */
/** Conexão de administrador do c2: .env local ou dos Arranjos. */
function c2Admin(): string | undefined {
  return lerEnv(ENV_LOCAL).C2_DB_URL || lerEnv(ENV_ARRANJOS).C2_DB_URL;
}

export function urlPapelC2(): string {
  // Mesmo host/pooler da conexão de admin ou, na falta dela, da ponte dos Arranjos (papel arranjos_senha).
  const c2 = c2Admin() || lerEnv(ENV_ARRANJOS).C2_SENHA_URL;
  if (!c2) throw new Error('Falta C2_DB_URL (ou C2_SENHA_URL) para montar a conexão do papel');
  const origem = new URL(c2);
  const ref = origem.username.split('.')[1] || origem.hostname.split('.')[1];
  const papel = new URL(c2);
  papel.username = origem.hostname.includes('pooler') ? `rede_contas.${ref}` : 'rede_contas';
  papel.password = encodeURIComponent(segredosRede().REDE_C2_SENHA);
  return papel.toString();
}

/** SQL pronto para colar no SQL Editor do c2 (senha do papel já como verificador SCRAM; arquivo fora do Git). */
function gerarSqlC2() {
  const destino = path.join(RAIZ, 'supabase', 'c2_rede_contas.pronto.local.sql');
  fs.writeFileSync(destino, fs.readFileSync(path.join(RAIZ, 'supabase', 'c2_rede_contas.sql'), 'utf8')
    .replace("password '__VERIFICADOR__'", "password '" + scram(segredosRede().REDE_C2_SENHA) + "'"));
  console.log('gerado: ' + destino);
}

async function ponteC2() {
  const s = segredosRede();
  const url = c2Admin();
  if (url) {
  const admin = postgres(url, { prepare: false, max: 1, ssl: 'require' });
  try {
    const ddl = fs.readFileSync(path.join(RAIZ, 'supabase', 'c2_rede_contas.sql'), 'utf8').replace("password '__VERIFICADOR__'", "password '" + scram(s.REDE_C2_SENHA) + "'");
    await admin.unsafe(ddl);
    console.log('c2-parana: schema rede e papel rede_contas criados');
  } finally { await admin.end(); }
  } else {
    console.log('sem C2_DB_URL: confiro se o papel já foi criado pelo SQL Editor (gerar-sql-c2)');
  }

  const papel = postgres(urlPapelC2(), { prepare: false, max: 1, ssl: 'require' });
  try {
    const [r] = await papel`select rede.sincronizar_conta('00000000000', '', '', false, false) as r`;
    console.log(`papel conecta: CPF inválido devolve "${r.r}"`);
    let negado = false;
    try { await papel`select count(*) from auth.users`; } catch { negado = true; }
    console.log('papel lê auth.users direto? ' + (negado ? 'não (correto)' : 'SIM: revisar permissões'));
  } finally { await papel.end(); }

  await api('POST', '/secrets', JSON.stringify([{ name: 'REDE_C2_URL', value: urlPapelC2() }]));
  console.log('segredo REDE_C2_URL gravado');
}

/** Segredos que não dependem do c2. */
async function segredos() {
  const s = segredosRede();
  await api('POST', '/secrets', JSON.stringify([
    { name: 'REDE_PONTE_URL', value: PONTE_URL },
    { name: 'REDE_PONTE_CHAVE', value: s.REDE_PONTE_CHAVE },
    { name: 'REDE_IP_SALT', value: s.REDE_IP_SALT },
  ]));
  console.log('segredos gravados: REDE_PONTE_URL, REDE_PONTE_CHAVE, REDE_IP_SALT');
}

/** Chama a ponte do Apps Script (mesmo contrato da Edge Function). */
export async function chamarPonte(op: string, dados: Record<string, unknown> = {}) {
  const r = await fetch(PONTE_URL, {
    method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ acao: 'ponte', op, chave: segredosRede().REDE_PONTE_CHAVE, ...dados }),
  });
  const t = await r.text();
  try { return JSON.parse(t); } catch { throw new Error(`ponte ${op}: resposta não é JSON (HTTP ${r.status}): ${t.slice(0, 200)}`); }
}

if (import.meta.main) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'sql') console.log(JSON.stringify(await sql(fs.readFileSync(arg, 'utf8')), null, 1));
  else if (cmd === 'deploy') await deploy();
  else if (cmd === 'ponte-c2') await ponteC2();
  else if (cmd === 'segredos') await segredos();
  else if (cmd === 'gerar-sql-c2') gerarSqlC2();
  else if (cmd === 'ponte-apps-script') console.log(JSON.stringify(await chamarPonte('inicializar')));
  else console.log(fs.readFileSync(import.meta.path, 'utf8').split('\n').slice(0, 7).join('\n'));
  process.exit(0);
}
