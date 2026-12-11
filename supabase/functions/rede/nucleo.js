// Regras puras da Edge Function "rede" (sem banco, sem rede): validação, normalização, credenciais e textos.
// Testadas por scripts/testar-nucleo-rede.mjs com node.

export const ORIGENS = ['https://rededeaterparana.github.io'];
export const SITE = 'https://rededeaterparana.github.io';
export const DOMINIO_CPF = 'rede-ater.local';
export const DOMINIO_MATRICULA = 'sisater.local';

export const FILHAS = ['telefones', 'area_atuacao', 'equipe', 'imoveis', 'veiculos', 'eq_informatica', 'eq_rede', 'eq_extensionista'];
export const COLUNAS = {
  telefones: ['tipo', 'codigo', 'ddd', 'numero', 'ramal'],
  area_atuacao: ['codigo_ibge', 'municipio', 'uf'],
  equipe: ['nome', 'cpf', 'formacao', 'registro_profissional', 'vinculo'],
  imoveis: ['tipo', 'condicao_uso', 'codigo_ibge', 'municipio', 'uf'],
  veiculos: ['tipo', 'ano', 'quantidade'],
  eq_informatica: ['tipo', 'ano', 'quantidade'],
  eq_rede: ['tipo', 'ano', 'quantidade'],
  eq_extensionista: ['tipo', 'ano', 'quantidade'],
};
export const CAMPOS_ENTIDADE = [
  'razao_social', 'nome_fantasia', 'inscricao_estadual', 'data_constituicao', 'logradouro', 'numero', 'complemento',
  'bairro', 'cep', 'municipio', 'uf', 'tipo_endereco', 'email', 'site', 'responsavel_nome', 'responsavel_cpf',
  'responsavel_telefone', 'contato2_nome', 'contato2_cpf', 'tipo_entidade',
];
const OBRIGATORIOS = ['cnpj', 'razao_social', 'nome_fantasia', 'data_constituicao', 'logradouro', 'numero', 'bairro',
  'cep', 'municipio', 'uf', 'email', 'responsavel_nome', 'responsavel_cpf', 'tipo_entidade', 'consentimento_lgpd'];
const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];

export const digitos = (v) => String(v ?? '').replace(/\D/g, '');
export const texto = (v, max = 300) => String(v ?? '').trim().slice(0, max);
export const normalizarEmail = (e) => String(e ?? '').trim().toLowerCase();
export const pad = (v, n) => { const s = digitos(v); return s ? s.padStart(n, '0') : ''; };

export function validarCNPJ(cnpj) {
  const s = digitos(cnpj);
  if (s.length !== 14 || /^(\d)\1{13}$/.test(s)) return false;
  const calc = (base) => {
    const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const r = [...base].reduce((a, d, i) => a + Number(d) * pesos[i], 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = calc(s.slice(0, 12));
  return d1 === Number(s[12]) && calc(s.slice(0, 12) + d1) === Number(s[13]);
}

export function validarCPF(cpf) {
  const s = digitos(cpf);
  if (s.length !== 11 || /^(\d)\1{10}$/.test(s)) return false;
  const calc = (len) => {
    let soma = 0;
    for (let i = 0; i < len; i++) soma += Number(s[i]) * (len + 1 - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(s[9]) && calc(10) === Number(s[10]);
}

export const validarEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e ?? '')) && String(e).length <= 254;
export const protocoloValido = (p) => /^ATER-\d{8}-[0-9A-F]{8}$/.test(String(p ?? ''));

export function mascararCNPJ(cnpj) {
  const s = digitos(cnpj);
  return s.length === 14 ? `${s.slice(0, 2)}.***.***/****-${s.slice(12)}` : '***';
}

export function gerarProtocolo(agora = new Date(), aleatorio = crypto.randomUUID()) {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(agora).replace(/-/g, '');
  return `ATER-${d}-${aleatorio.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

// Sem 0/O/1/l/I: a senha temporária é ditada ou copiada à mão (mesmo alfabeto do datageo-usuarios).
const ALFABETO = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const senhaTemporaria = () =>
  [...crypto.getRandomValues(new Uint32Array(12))].map((n) => ALFABETO[n % ALFABETO.length]).join('');

/** E-mail do Auth (c2) -> quem é: { cpf } para a Rede, { matricula } para servidor do IDR. */
export function identidadeDoEmail(email) {
  const [local, dominio] = String(email ?? '').toLowerCase().split('@');
  if (dominio === DOMINIO_CPF && validarCPF(local)) return { cpf: local };
  if (dominio === DOMINIO_MATRICULA && /^\d{2,12}$/.test(local)) return { matricula: local };
  return {};
}

/**
 * Valida o corpo do formulário (mesmas regras do Apps Script Code.gs salvarCadastro).
 * Devolve { erro, campos? } ou { registro, filhas }.
 */
export function validarCadastro(corpo, parcial) {
  const obrig = parcial ? ['cnpj', 'email', 'consentimento_lgpd'] : OBRIGATORIOS;
  const faltando = obrig.filter((c) => corpo[c] === undefined || corpo[c] === null || String(corpo[c]).trim() === '');
  if (faltando.length) return { erro: 'campos obrigatórios faltando', campos: faltando };
  if (!corpo.consentimento_lgpd) return { erro: 'consentimento LGPD obrigatório' };
  if (!validarCNPJ(corpo.cnpj)) return { erro: 'CNPJ inválido' };
  if (!validarEmail(corpo.email)) return { erro: 'e-mail inválido' };
  if (corpo.responsavel_cpf && !validarCPF(corpo.responsavel_cpf)) return { erro: 'CPF do responsável inválido' };
  if (corpo.contato2_cpf && !validarCPF(corpo.contato2_cpf)) return { erro: 'CPF do segundo contato inválido' };
  if (corpo.uf && !UFS.includes(String(corpo.uf).toUpperCase())) return { erro: 'UF inválida' };
  if (corpo.cep && !/^\d{8}$/.test(digitos(corpo.cep))) return { erro: 'CEP inválido' };

  const filhas = {};
  for (const aba of FILHAS) {
    const lista = Array.isArray(corpo[aba]) ? corpo[aba].slice(0, 500) : [];
    filhas[aba] = lista.map((l) => {
      const o = {};
      for (const c of COLUNAS[aba]) {
        if (c === 'ano' || c === 'quantidade') { const n = Number(l?.[c]); o[c] = Number.isFinite(n) && l?.[c] !== '' && l?.[c] != null ? Math.trunc(n) : null; }
        else if (c === 'cpf') o[c] = digitos(l?.[c]);
        else o[c] = texto(l?.[c]);
      }
      return o;
    });
  }
  const i = filhas.equipe.findIndex((t) => t.cpf && !validarCPF(t.cpf));
  if (i >= 0) return { erro: 'CPF inválido em equipe técnica', indice: i };

  const registro = {
    cnpj: digitos(corpo.cnpj),
    razao_social: texto(corpo.razao_social), nome_fantasia: texto(corpo.nome_fantasia),
    inscricao_estadual: texto(corpo.inscricao_estadual) || 'ISENTA', data_constituicao: texto(corpo.data_constituicao, 10),
    logradouro: texto(corpo.logradouro), numero: texto(corpo.numero, 20), complemento: texto(corpo.complemento),
    bairro: texto(corpo.bairro), cep: digitos(corpo.cep), municipio: texto(corpo.municipio), uf: texto(corpo.uf, 2).toUpperCase(),
    tipo_endereco: texto(corpo.tipo_endereco) || 'Comercial', email: texto(corpo.email, 254), site: texto(corpo.site),
    responsavel_nome: texto(corpo.responsavel_nome), responsavel_cpf: digitos(corpo.responsavel_cpf),
    responsavel_telefone: texto(corpo.responsavel_telefone, 40),
    contato2_nome: texto(corpo.contato2_nome), contato2_cpf: digitos(corpo.contato2_cpf),
    tipo_entidade: texto(corpo.tipo_entidade),
  };
  return { registro, filhas };
}

/** Gestores da entidade: responsável e segundo contato (quem pode gerar senha para a equipe). */
export const gestores = (e) => [e.responsavel_cpf, e.contato2_cpf].map(digitos).filter(validarCPF);

/** Sistemas do ecossistema DEPLAN abertos aos parceiros (planejamento-idrparana.github.io, só os de acesso aberto). */
export const LINKS_ECOSSISTEMA = [
  { nome: 'Rede Paranaense de ATER (área de acesso)', url: `${SITE}/acesso/` },
  { nome: 'Painel da Rede de ATER', url: `${SITE}/painel/` },
  { nome: 'DGP-Comando, sala de situação (entre com o CPF)', url: 'https://dgp-comando.github.io' },
  { nome: 'Datageo Paraná', url: 'https://datageoparana.github.io' },
  { nome: 'Programa Água Segura', url: 'https://aguasegura.github.io/mapainterativo/' },
  { nome: 'Balanço Social IDR-Paraná 2025', url: 'https://balanco-social-idrparana.github.io/' },
  { nome: 'Portal do Planejamento (relatórios situacionais)', url: 'https://planejamento-idrparana.github.io' },
];

/** E-mail padrão de boas-vindas, para a DEPLAN copiar e enviar pelo e-mail oficial da rede. */
export function emailBoasVindas(ent, nTecnicos) {
  const nome = ent.nome_fantasia || ent.razao_social;
  const linhas = [
    `Prezado(a) ${ent.responsavel_nome || 'responsável'},`,
    '',
    `É com satisfação que informamos que o cadastro da ${nome} (CNPJ ${formatarCNPJ(ent.cnpj)}) foi aprovado e a entidade agora integra a Rede Paranaense de Assistência Técnica e Extensão Rural.`,
    '',
    'Como acessar',
    '',
    `1. Acesse ${SITE}/acesso/ e clique em "Primeiro acesso do responsável". Informe o protocolo ${ent.protocolo}, este e-mail (${ent.email}) e o seu CPF, e defina a sua senha.`,
    `2. Na sua área, em "Equipe técnica", gere a senha temporária de cada um dos ${nTecnicos} técnico(s) cadastrados e repasse a cada um. No primeiro acesso, o técnico troca essa senha por uma definitiva.`,
    '3. Técnicos e responsáveis entram nos sistemas abaixo com o CPF (só números) e a senha.',
    '',
    'Sistemas do ecossistema de planejamento do IDR-Paraná',
    '',
    ...LINKS_ECOSSISTEMA.map((l) => `- ${l.nome}: ${l.url}`),
    '',
    'O acesso ao DGP-Comando é de usuário externo e mostra apenas dados públicos. Ao entrar pela primeira vez, cada pessoa lê e aceita o termo de uso e de proteção de dados (LGPD).',
    '',
    'Para atualizar o cadastro (equipe, área de atuação, infraestrutura), use a mesma área de acesso. Ao retirar um técnico da equipe, o acesso dele é encerrado automaticamente.',
    '',
    'Atenciosamente,',
    'Departamento de Planejamento (DEPLAN)',
    'Instituto de Desenvolvimento Rural do Paraná (IDR-Paraná)',
  ];
  return { para: ent.email, assunto: `Boas-vindas à Rede Paranaense de ATER: ${nome}`, corpo: linhas.join('\n') };
}

export function formatarCNPJ(c) {
  const s = digitos(c);
  return s.length === 14 ? `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8, 12)}-${s.slice(12)}` : s;
}

export const STATUS_DECISAO = ['aprovado', 'rejeitado', 'pendente_revisao'];
