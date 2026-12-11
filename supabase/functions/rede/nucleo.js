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

// ─── Parecer documental (Resolução SEAB nº 47/2026, Anexo V: check-list de adesão de entidades) ──────
// O sistema não lê o conteúdo dos PDFs no Drive. A verificação automática só diz se o documento foi
// apresentado e se o número informado é válido; quem decide "Sim" ou "Não" em cada item é o analista,
// como pede o rodapé do Anexo V ("nome do responsável pela análise documental").

/** Documentos que o formulário público pede hoje (form/src/App.tsx, TIPOS_ANEXO). Manter em sincronia. */
// O requerimento de adesão (Anexo IV) é o próprio formulário enviado: não há anexo para ele.
export const TIPOS_ANEXO_FORMULARIO = ['cnpj', 'estatuto', 'ata_eleicao', 'comprovante_endereco', 'equipe_tecnica',
  'relacao_associados', 'carta_intencoes', 'doc_responsavel', 'doc_representantes'];
/** Obrigatórios no formulário (os mesmos marcados em form/src/App.tsx). Relação de associados é opcional. */
export const ANEXOS_OBRIGATORIOS = ['cnpj', 'estatuto', 'ata_eleicao', 'comprovante_endereco', 'equipe_tecnica',
  'carta_intencoes', 'doc_responsavel', 'doc_representantes'];

export const ROTULO_ANEXO = {
  cnpj: 'Comprovante de inscrição no CNPJ',
  estatuto: 'Estatuto ou contrato social',
  ata_eleicao: 'Ata da última eleição/posse da diretoria',
  comprovante_endereco: 'Comprovante de endereço da sede',
  equipe_tecnica: 'Documentos da equipe técnica',
  relacao_associados: 'Relação de associados',
  carta_intencoes: 'Carta de apresentação e intenções',
  doc_responsavel: 'RG e CPF do responsável pela entidade',
  doc_representantes: 'RG, CPF e formação dos representantes na Rede',
};

const RES47 = 'Res. SEAB 47/2026';

/**
 * Itens avaliados. `secao` agrupa como no Anexo V; `elegibilidade` marca o que, se negado, torna o parecer
 * desfavorável (não é entidade de ATER atuante no Paraná). Os demais, se negados, viram pendência sanável.
 */
export const ITENS_PARECER = [
  { id: 'E', secao: 'Elegibilidade', rotulo: 'Entidade de ATER atuante no Estado do Paraná', base: `${RES47}, Anexo I, item 5`, elegibilidade: true },
  { id: '1', secao: 'Requerimento', rotulo: 'Requerimento de adesão (formulário eletrônico)', base: `${RES47}, Anexo V, item 1`, requerimento: true },
  { id: '2', secao: 'Requerimento', rotulo: 'Carta de apresentação e intenções', base: `${RES47}, Anexo V, item 2`, anexo: 'carta_intencoes' },
  { id: '3.1', secao: 'Documentos da entidade e de seu representante legal', rotulo: 'CNPJ', base: `${RES47}, Anexo V, item 3.1`, anexo: 'cnpj' },
  { id: '3.2', secao: 'Documentos da entidade e de seu representante legal', rotulo: 'RG do responsável pela entidade', base: `${RES47}, Anexo V, item 3.2`, anexo: 'doc_responsavel' },
  { id: '3.3', secao: 'Documentos da entidade e de seu representante legal', rotulo: 'CPF do responsável pela entidade', base: `${RES47}, Anexo V, item 3.3`, anexo: 'doc_responsavel' },
  { id: '4.1', secao: 'Identificação dos representantes da entidade na Rede', rotulo: 'RG', base: `${RES47}, Anexo V, item 4.1`, anexo: 'doc_representantes' },
  { id: '4.2', secao: 'Identificação dos representantes da entidade na Rede', rotulo: 'CPF', base: `${RES47}, Anexo V, item 4.2`, anexo: 'doc_representantes' },
  { id: '4.3', secao: 'Identificação dos representantes da entidade na Rede', rotulo: 'Atividade/formação profissional', base: `${RES47}, Anexo V, item 4.3`, anexo: 'doc_representantes' },
  { id: '5.1', secao: 'Aderência à Rede', rotulo: 'Com as premissas da Rede', base: `${RES47}, Anexo V, item 5.1`, aderencia: true },
  { id: '5.2', secao: 'Aderência à Rede', rotulo: 'Com os objetivos da Rede', base: `${RES47}, Anexo V, item 5.2`, aderencia: true },
  { id: '5.3', secao: 'Aderência à Rede', rotulo: 'Com as ações e atividades da Rede', base: `${RES47}, Anexo V, item 5.3`, aderencia: true },
];

export const DECISOES_ITEM = ['sim', 'nao'];
export const RESULTADOS_PARECER = ['favoravel', 'pendencias', 'desfavoravel'];
export const ROTULO_RESULTADO = {
  favoravel: 'Favorável à homologação',
  pendencias: 'Com pendências documentais',
  desfavoravel: 'Desfavorável à homologação',
};

/**
 * Verificação automática de um item: { situacao, detalhe }.
 * situacao: 'apresentado' | 'ausente' | 'nao_solicitado' | 'analista'
 *  - apresentado: o documento está anexado (e o número informado, quando há, é válido). Não quer dizer conforme.
 *  - ausente: o formulário pede o documento (ou o dado), mas ele não veio ou é inválido.
 *  - nao_solicitado: o formulário ainda não pede esse documento; a entidade não teve como apresentá-lo.
 *  - analista: só a leitura humana decide (aderência).
 */
function verificarItem(item, cad, temAnexo, coletados) {
  const anexoInfo = (tipo) => {
    if (temAnexo(tipo)) return { ok: true, txt: `${ROTULO_ANEXO[tipo]}: anexado` };
    if (coletados.includes(tipo)) return { ok: false, txt: `${ROTULO_ANEXO[tipo]}: não anexado` };
    return { ok: null, txt: `${ROTULO_ANEXO[tipo] ?? tipo}: o formulário não pede este documento` };
  };
  const area = Array.isArray(cad.area_atuacao) ? cad.area_atuacao : [];
  const equipe = Array.isArray(cad.equipe) ? cad.equipe : [];

  if (item.id === 'E') {
    const pr = area.filter((a) => String(a?.uf ?? '').toUpperCase() === 'PR').length;
    const det = `${pr} município(s) de atuação no PR; ${equipe.length} técnico(s) na equipe; tipo: ${cad.tipo_entidade || 'não informado'}`;
    return { situacao: pr > 0 && equipe.length > 0 ? 'apresentado' : 'ausente', detalhe: det };
  }
  if (item.requerimento) {
    // O requerimento é o preenchimento e o envio do formulário de adesão, dirigido à Seab e ao Cedraf.
    const enviado = ['pendente_revisao', 'aprovado', 'rejeitado'].includes(String(cad.status ?? ''));
    return enviado
      ? { situacao: 'apresentado', detalhe: `Formulário de adesão enviado (protocolo ${cad.protocolo || 'sem protocolo'})` }
      : { situacao: 'ausente', detalhe: 'Formulário ainda em rascunho: a entidade não enviou o requerimento' };
  }
  if (item.aderencia) {
    const carta = anexoInfo('carta_intencoes');
    return { situacao: 'analista', detalhe: `Avaliar pela carta de apresentação e intenções. ${carta.txt}.` };
  }
  if (item.id === '3.1') {
    const valido = validarCNPJ(cad.cnpj);
    const a = anexoInfo('cnpj');
    const det = `CNPJ ${formatarCNPJ(cad.cnpj)} ${valido ? 'com dígito verificador válido' : 'INVÁLIDO'}; ${a.txt}`;
    return { situacao: valido && a.ok ? 'apresentado' : 'ausente', detalhe: det };
  }
  if (item.id === '3.3') {
    const valido = validarCPF(cad.responsavel_cpf);
    const a = anexoInfo('doc_responsavel');
    const det = `CPF do responsável informado ${valido ? 'com dígito verificador válido' : 'ausente ou inválido'}; ${a.txt}`;
    if (!valido) return { situacao: 'ausente', detalhe: det };
    return { situacao: a.ok ? 'apresentado' : a.ok === false ? 'ausente' : 'nao_solicitado', detalhe: det };
  }
  const a = anexoInfo(item.anexo);
  return { situacao: a.ok ? 'apresentado' : a.ok === false ? 'ausente' : 'nao_solicitado', detalhe: a.txt };
}

/** Documentos que o formulário pede e que não entram no Anexo V (para o analista ver o que veio). */
const COMPLEMENTARES = ['estatuto', 'ata_eleicao', 'comprovante_endereco', 'equipe_tecnica', 'relacao_associados'];

/**
 * Check-list objetivo do cadastro. `cad` traz os campos da entidade e as listas area_atuacao e equipe;
 * `anexos` é a lista de { tipo_documento }. Devolve { itens, complementares, resumo }.
 */
export function checklistDocumental(cad, anexos, coletados = TIPOS_ANEXO_FORMULARIO) {
  const tipos = new Set((anexos ?? []).map((a) => a?.tipo_documento));
  const temAnexo = (t) => tipos.has(t);
  const itens = ITENS_PARECER.map((it) => ({ ...it, ...verificarItem(it, cad ?? {}, temAnexo, coletados) }));
  const complementares = COMPLEMENTARES.map((t) => ({ tipo: t, rotulo: ROTULO_ANEXO[t], anexado: temAnexo(t) }));
  const resumo = itens.reduce((a, i) => ({ ...a, [i.situacao]: (a[i.situacao] ?? 0) + 1 }), {});
  return { itens, complementares, resumo };
}

/**
 * Valida as decisões do analista e calcula o resultado do parecer parcial.
 * `decisoes`: { [id]: { decisao: 'sim'|'nao', nota?: string } }. Todo item precisa de decisão;
 * "Não" exige nota (o que falta ou o que está errado), porque é ela que vira a pendência na reunião.
 * Devolve { erro, itens? } ou { resultado, itens, pendencias }.
 */
export function apurarParecer(checklist, decisoes) {
  const d = decisoes && typeof decisoes === 'object' ? decisoes : {};
  const itens = checklist.itens.map((it) => {
    const x = d[it.id] ?? {};
    const decisao = DECISOES_ITEM.includes(x.decisao) ? x.decisao : null;
    return { id: it.id, secao: it.secao, rotulo: it.rotulo, base: it.base, situacao: it.situacao, detalhe: it.detalhe,
      elegibilidade: Boolean(it.elegibilidade), decisao, nota: texto(x.nota, 500) };
  });
  const semDecisao = itens.filter((i) => !i.decisao).map((i) => i.id);
  if (semDecisao.length) return { erro: 'Marque Sim ou Não em todos os itens.', itens: semDecisao };
  const semNota = itens.filter((i) => i.decisao === 'nao' && !i.nota).map((i) => i.id);
  if (semNota.length) return { erro: 'Explique na nota cada item marcado como Não.', itens: semNota };
  const negados = itens.filter((i) => i.decisao === 'nao');
  const resultado = negados.some((i) => i.elegibilidade) ? 'desfavoravel' : negados.length ? 'pendencias' : 'favoravel';
  return { resultado, itens, pendencias: negados.map((i) => `${i.id} ${i.rotulo}: ${i.nota}`) };
}

/**
 * Documentos que a entidade ainda precisa anexar: os do Anexo V que o formulário pede e não vieram, mais os
 * obrigatórios do próprio formulário. É a lista do e-mail de solicitação antes da reunião de homologação.
 */
export function documentosFaltando(cad, anexos) {
  const tipos = new Set((anexos ?? []).map((a) => (typeof a === 'string' ? a : a?.tipo_documento)));
  return ANEXOS_OBRIGATORIOS.filter((t) => !tipos.has(t)).map((t) => ({ tipo: t, rotulo: ROTULO_ANEXO[t] }));
}

/** E-mail que pede os documentos faltantes, para a DEPLAN copiar e enviar pelo e-mail oficial da Rede. */
export function emailPendencias(ent, faltando) {
  const nome = ent.nome_fantasia || ent.razao_social;
  const linhas = [
    `Prezado(a) ${ent.responsavel_nome || 'responsável'},`,
    '',
    `Recebemos o formulário de adesão da ${nome} (CNPJ ${formatarCNPJ(ent.cnpj)}, protocolo ${ent.protocolo}) à Rede Paranaense de Assistência Técnica e Extensão Rural. O envio do formulário vale como requerimento de adesão.`,
    '',
    'Para que o cadastro siga para a reunião de homologação da Seab e do Cedraf (Resolução SEAB nº 47/2026), faltam os seguintes documentos:',
    '',
    ...faltando.map((f) => `- ${f.rotulo}`),
    '',
    'Como enviar, sem perder o que já foi preenchido:',
    '',
    `1. Acesse ${SITE}/form/ e clique em "Continuar cadastro".`,
    `2. Informe o protocolo ${ent.protocolo} e o e-mail institucional usado no cadastro (${ent.email}).`,
    '3. Na seção "Documentos (anexos)", anexe só os documentos da lista acima. Os dados e os anexos já enviados continuam valendo.',
    '4. Clique em "Enviar cadastro".',
    '',
    'A carta de apresentação e intenções deve contar quem é a entidade, onde atua com ATER e como pretende participar da Rede (premissas, objetivos e ações das Normas Gerais, Anexo I da Resolução).',
    '',
    'Atenciosamente,',
    'Departamento de Planejamento (DEPLAN)',
    'Instituto de Desenvolvimento Rural do Paraná (IDR-Paraná)',
  ];
  return { para: ent.email, assunto: `Rede Paranaense de ATER: documentos pendentes da ${nome}`, corpo: linhas.join('\n') };
}

/** Texto do parecer parcial, para a pauta da reunião de homologação (Seab/Cedraf). */
export function textoParecer(ent, parecer) {
  const nome = ent.nome_fantasia || ent.razao_social;
  const data = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' }).format(new Date(parecer.emitido_em));
  const linhas = [
    'PARECER PARCIAL DE ANÁLISE DOCUMENTAL',
    'Adesão de entidade à Rede Paranaense de ATER (Resolução SEAB nº 47/2026, Anexo V)',
    '',
    `Entidade: ${ent.razao_social}${ent.nome_fantasia && ent.nome_fantasia !== ent.razao_social ? ` (${ent.nome_fantasia})` : ''}`,
    `CNPJ: ${formatarCNPJ(ent.cnpj)} · Protocolo: ${ent.protocolo} · ${ent.municipio}/${ent.uf}`,
    '',
    `Resultado: ${ROTULO_RESULTADO[parecer.resultado]}`,
    '',
    'Itens verificados:',
    ...parecer.itens.map((i) => `- ${i.id} ${i.rotulo}: ${i.decisao === 'sim' ? 'Sim' : 'Não'}${i.nota ? ` (${i.nota})` : ''}`),
  ];
  if (parecer.consideracoes) linhas.push('', 'Considerações:', parecer.consideracoes);
  linhas.push(
    '',
    `Este parecer é parcial e subsidia a homologação da adesão de ${nome}, que cabe à Seab em conjunto com o Cedraf (Resolução SEAB nº 47/2026, Anexo I, itens 6 e 7).`,
    '',
    `Responsável pela análise documental: ${parecer.emitido_por_nome || parecer.emitido_por}`,
    `Data: ${data}`,
  );
  return linhas.join('\n');
}
