// Cliente da Edge Function "rede" (Supabase do projeto Arranjos). text/plain evita o preflight de CORS.
import { tokenAtual } from './auth';
import { executarRecaptcha } from './recaptcha';

const API_URL = (import.meta.env.VITE_API_URL as string) || 'https://cviaqajhzdvvykbdimyr.supabase.co/functions/v1/rede';

export interface Resposta { ok?: boolean; erro?: string; _status?: number; [k: string]: unknown }

async function postar<T extends Resposta>(corpo: Record<string, unknown>): Promise<T> {
  const r = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...corpo, origin: window.location.origin }),
  });
  let j: T;
  try { j = (await r.json()) as T; } catch { throw new Error('Resposta inválida do servidor.'); }
  // Os campos extras do erro (por exemplo, itens do parecer sem decisão) seguem junto, para a tela marcar.
  if (j._status !== 200 || j.ok === false) throw Object.assign(new Error(j.erro || 'Não foi possível concluir.'), { itens: j.itens });
  return j;
}

/** Chamada com a sessão do usuário. */
export async function chamar<T extends Resposta>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  return postar<T>({ fn, token: await tokenAtual(), ...args });
}

export async function primeiroAcesso(dados: { protocolo: string; email: string; cpf: string; senha: string }) {
  const recaptcha_token = await executarRecaptcha('primeiro_acesso');
  return postar<Resposta>({ fn: 'primeiro_acesso', recaptcha_token, ...dados });
}

// ─── Tipos das respostas ─────────────────────────────────────────────────────────────────────────
export interface EntidadeGestor { cnpj: string; nome_fantasia: string; razao_social: string; status: string; protocolo: string; email: string }
export interface VinculoTecnico { nome_fantasia: string; razao_social: string; status: string; municipio: string; formacao: string; vinculo: string }
export interface Eu extends Resposta {
  perfil: 'deplan' | 'responsavel' | 'tecnico';
  nome: string; cpf?: string; matricula?: string;
  gestor?: EntidadeGestor[]; tecnico?: VinculoTecnico[]; datageo?: boolean;
}
export interface Conta { datageo: boolean; tem_senha: boolean; trocar_senha: boolean; ultimo_login: string | null }
export interface Pessoa { nome: string; papel: string; formacao: string; cpf: string; cpf_final: string; cpf_valido: boolean; conta: Conta | null }
export interface Equipe extends Resposta { status: string; pessoas: Pessoa[] }
export interface EmailPronto { para: string; assunto: string; corpo: string }
export interface EntidadeAdmin {
  cnpj: string; razao_social: string; nome_fantasia: string; municipio: string; uf: string; tipo_entidade: string;
  status: string; email: string; responsavel_nome: string; criado_em: string; atualizado_em: string;
  decidido_em: string | null; decidido_por: string | null; decisao_obs: string;
  equipe_total: number; municipios_total: number; anexos_total: number;
  docs_faltando: string[];
  parecer_resultado: Resultado | null; parecer_em: string | null; parecer_desatualizado: boolean | null;
}

// ─── Parecer parcial (Res. SEAB 47/2026, Anexo V) ──────────────────────────────────────────────
export type Resultado = 'favoravel' | 'pendencias' | 'desfavoravel';
export interface ItemChecklist {
  id: string; secao: string; rotulo: string; base: string;
  situacao: 'apresentado' | 'ausente' | 'nao_solicitado' | 'analista'; detalhe: string;
}
export interface ItemParecer extends ItemChecklist { decisao: 'sim' | 'nao'; nota: string; elegibilidade: boolean }
export interface Parecer {
  id: number; emitido_em: string; emitido_por: string; emitido_por_nome: string; cadastro_em: string;
  resultado: Resultado; itens: ItemParecer[]; consideracoes: string; desatualizado: boolean; texto: string;
}
export interface EstadoParecer extends Resposta {
  checklist: { itens: ItemChecklist[]; complementares: { tipo: string; rotulo: string; anexado: boolean }[]; resumo: Record<string, number> };
  docs_faltando: string[];
  email_pendencias: EmailPronto | null;
  parecer: Parecer | null;
  pareceres_anteriores: { emitido_em: string; emitido_por_nome: string; resultado: Resultado }[];
}
export const ROTULO_RESULTADO: Record<Resultado, string> = {
  favoravel: 'Favorável à homologação', pendencias: 'Com pendências documentais', desfavoravel: 'Desfavorável à homologação',
};

export const ROTULO_STATUS: Record<string, string> = {
  rascunho: 'Rascunho', pendente_revisao: 'Em análise', aprovado: 'Aprovada', rejeitado: 'Rejeitada',
};
