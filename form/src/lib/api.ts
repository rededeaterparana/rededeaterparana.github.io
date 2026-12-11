import type { Entidade } from '../schema/entidade';
import { executarRecaptcha } from './recaptcha';

const API_URL = (import.meta.env.VITE_API_URL as string) || 'https://cviaqajhzdvvykbdimyr.supabase.co/functions/v1/rede';

const TIPOS_PERMITIDOS = ['application/pdf', 'image/jpeg', 'image/png'];
const MAX_FILE_BYTES = 5 * 1024 * 1024;

export interface AnexoPayload {
  tipo_documento: string;
  nome: string;
  mime: string;
  base64: string;
}

export async function arquivoParaAnexo(tipoDocumento: string, file: File): Promise<AnexoPayload> {
  if (!TIPOS_PERMITIDOS.includes(file.type)) {
    throw new Error(`Tipo de arquivo não permitido: ${file.type || 'desconhecido'}`);
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`Arquivo "${file.name}" excede 5 MB`);
  }
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return {
    tipo_documento: tipoDocumento,
    nome: file.name,
    mime: file.type,
    base64: btoa(bin)
  };
}

export interface AnexoEnviado {
  tipo_documento: string;
  nome_arquivo: string;
}

export interface RespostaCadastro {
  ok: boolean;
  parcial?: boolean;
  protocolo?: string;
  mensagem?: string;
  erro?: string;
  campos?: string[];
  anexos_enviados?: AnexoEnviado[];
  _status?: number;
}

/** Credencial de edição: protocolo + e-mail do cadastro já salvo. */
export interface Acesso {
  protocolo: string;
  email: string;
}

export type CadastroSalvo = Record<string, unknown> & { anexos_enviados?: AnexoEnviado[] };

export interface RespostaCarregar {
  ok: boolean;
  protocolo?: string;
  cadastro?: CadastroSalvo;
  erro?: string;
}

async function postar<T>(payload: Record<string, unknown>, acaoRecaptcha: string): Promise<T> {
  if (!API_URL) throw new Error('VITE_API_URL não configurado');
  const recaptcha_token = await executarRecaptcha(acaoRecaptcha);
  // text/plain evita preflight CORS; a Edge Function "rede" lê o JSON cru.
  const r = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...payload, origin: window.location.origin, recaptcha_token }),
    redirect: 'follow'
  });
  const txt = await r.text();
  try {
    return JSON.parse(txt) as T;
  } catch {
    return { ok: false, erro: 'resposta inválida do servidor' } as T;
  }
}

export function enviarCadastro(
  entidade: Partial<Entidade>,
  anexos: AnexoPayload[],
  opcoes: { parcial: boolean; acesso: Acesso | null }
): Promise<RespostaCadastro> {
  return postar<RespostaCadastro>({
    ...entidade,
    anexos,
    parcial: opcoes.parcial,
    protocolo: opcoes.acesso?.protocolo,
    email_acesso: opcoes.acesso?.email
  }, 'cadastro_entidade');
}

export function carregarCadastro(acesso: Acesso): Promise<RespostaCarregar> {
  return postar<RespostaCarregar>({ acao: 'carregar', ...acesso }, 'carregar_cadastro');
}
