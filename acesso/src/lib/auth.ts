// Sessão no Auth do c2-parana, o mesmo do DGP-Comando: uma senha só para a Rede e o DGP-Comando.
// Login digitado -> e-mail do Auth (mesma regra do datageo-command, src/data/datageoAuth.js):
//   CPF (11 dígitos válidos) -> <cpf>@rede-ater.local, senha crua
//   matrícula (só dígitos)   -> <matrícula>@sisater.local, senha com prefixo 'dgp:'
//   e-mail                   -> e-mail, senha crua
import { AuthClient, type Session, type User } from '@supabase/auth-js';

const C2_URL = 'https://fialxjcsgywvvuxjxcly.supabase.co';
const C2_ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZpYWx4amNzZ3l3dnZ1eGp4Y2x5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzIzNjczNTMsImV4cCI6MjA4Nzk0MzM1M30.e3X-LSPVUbxl-P9KLB9TuGB0nkmZ4OrNyHL9SuxaRgM';  // gitleaks:allow (anon key pública do c2)
const PREFIXO_MATRICULA = 'dgp:';
export const SENHA_MIN = 8;

export const auth = new AuthClient({
  url: `${C2_URL}/auth/v1`,
  headers: { apikey: C2_ANON, Authorization: `Bearer ${C2_ANON}` },
  storageKey: 'rede-ater-auth',
  autoRefreshToken: true,
  persistSession: true,
  detectSessionInUrl: false,
});

export const soDigitos = (s: string) => s.replace(/\D/g, '');

export function cpfValido(cpf: string): boolean {
  const s = soDigitos(cpf);
  if (s.length !== 11 || /^(\d)\1{10}$/.test(s)) return false;
  const calc = (len: number) => {
    let soma = 0;
    for (let i = 0; i < len; i++) soma += Number(s[i]) * (len + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(s[9]) && calc(10) === Number(s[10]);
}

export function credenciais(login: string, senha: string) {
  const l = login.trim();
  if (l.includes('@')) return { email: l.toLowerCase(), password: senha };
  const d = soDigitos(l);
  if (cpfValido(d)) return { email: `${d}@rede-ater.local`, password: senha };
  return { email: `${d}@sisater.local`, password: PREFIXO_MATRICULA + senha };
}

const ehMatricula = (u: User | null) => String(u?.email ?? '').endsWith('@sisater.local');

export async function entrar(login: string, senha: string): Promise<Session> {
  const { data, error } = await auth.signInWithPassword(credenciais(login, senha));
  if (error || !data.session) {
    const msg = error?.message ?? '';
    if (/banned/i.test(msg)) throw new Error('Acesso bloqueado temporariamente. Fale com a DEPLAN.');
    throw new Error('Login ou senha não conferem.');
  }
  return data.session;
}

export const precisaTrocarSenha = (u: User | null) => u?.user_metadata?.must_change_password === true;

export function senhaInvalida(senha: string, user: User | null): string | null {
  if (senha.length < SENHA_MIN) return `A senha precisa de pelo menos ${SENHA_MIN} caracteres.`;
  const local = String(user?.email ?? '').split('@')[0];
  if (local && senha.includes(local)) return 'A senha não pode conter o seu CPF ou matrícula.';
  return null;
}

export async function trocarSenha(user: User, senha: string) {
  const { error } = await auth.updateUser({
    password: ehMatricula(user) ? PREFIXO_MATRICULA + senha : senha,
    data: { must_change_password: false },
  });
  if (error) throw new Error(/same/i.test(error.message) ? 'A senha nova precisa ser diferente da atual.' : 'Não foi possível trocar a senha.');
}

export async function tokenAtual(): Promise<string> {
  const { data } = await auth.getSession();
  if (!data.session) throw new Error('Sessão expirada. Entre de novo.');
  return data.session.access_token;
}
