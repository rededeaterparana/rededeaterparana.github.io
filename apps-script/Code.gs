/**
 * Web App: doPost (cadastrar entidade), doGet (listar agregado para o painel).
 *
 * Deploy: Web App, "Execute as: me", "Who has access: Anyone".
 * Toda a defesa vive aqui — o frontend é público e pode ser falsificado.
 */

function doPost(e) {
  try {
    var corpo = parseCorpo(e);
    // Chamada servidor a servidor da Edge Function "rede" (Ponte.gs): não passa pela origem.
    if (corpo.acao === 'ponte') return ponte(corpo);
    var ipHash = hashIP(corpo._ip || '');

    // 1. Origem
    if (!validarOrigem(corpo.origin)) {
      return resposta(403, { erro: 'origem não permitida' });
    }

    // 2. Honeypot — qualquer valor no campo invisível derruba o envio.
    if (corpo.website_url) {
      registrarLogSeguro(ipHash, corpo.origin, 'honeypot', '', '');
      return resposta(400, { erro: 'requisição inválida' });
    }

    // Depois da virada para o Supabase, a planilha fica congelada (backup).
    if (migradoParaSupabase()) {
      return resposta(410, { erro: 'O sistema foi atualizado. Recarregue a página (Ctrl+F5) e tente de novo.' });
    }

    if (corpo.acao === 'carregar') return carregarCadastro(corpo, ipHash);
    return salvarCadastro(corpo, ipHash);
  } catch (err) {
    // Não vazar mensagens internas para o cliente.
    try { console.error(err && err.stack || err); } catch (e) {}
    return resposta(500, { erro: 'falha interna ao processar o cadastro' });
  }
}

/**
 * Devolve o cadastro completo (inclusive CPFs) para quem prova posse do
 * protocolo + e-mail cadastrado. Rate limit por protocolo contra força bruta.
 */
function carregarCadastro(corpo, ipHash) {
  var captcha = verificarRecaptcha(corpo.recaptcha_token, 'carregar_cadastro');
  if (!captcha.ok) return resposta(403, { erro: 'verificação anti-bot falhou' });

  var protocolo = String(corpo.protocolo || '').trim().toUpperCase();
  var email = normalizarEmail(corpo.email);
  if (!protocoloValido(protocolo) || !email) {
    return resposta(400, { erro: 'informe um protocolo válido e o e-mail' });
  }
  if (!checarRateLimit('rl:carregar:' + protocolo, LIMITS.CARREGAR_POR_HORA, 3600)) {
    return resposta(429, { erro: 'muitas tentativas, tente novamente mais tarde' });
  }

  var ss = abrirPlanilha();
  var dados = lerCadastroPorProtocolo(ss, protocolo, email);
  if (!dados) {
    registrarLogSeguro(ipHash, corpo.origin, 'carregar_negado', '', protocolo);
    return resposta(404, { erro: 'protocolo ou e-mail não conferem' });
  }
  registrarLogSeguro(ipHash, corpo.origin, 'carregar_ok', mascararCNPJ(dados.cnpj), protocolo);
  return resposta(200, { ok: true, protocolo: protocolo, cadastro: dados });
}

function salvarCadastro(corpo, ipHash) {
  var parcial = corpo.parcial === true;

  // 3. reCAPTCHA v3
  var captcha = verificarRecaptcha(corpo.recaptcha_token, 'cadastro_entidade');
  if (!captcha.ok) {
    return resposta(403, { erro: 'verificação anti-bot falhou', score: captcha.score });
  }

  // 4. Validações. Rascunho exige só a chave (CNPJ) e o e-mail de acesso;
  //    o que vier preenchido é validado do mesmo jeito.
  var obrigatorios = parcial
    ? ['cnpj', 'email', 'consentimento_lgpd']
    : ['cnpj','razao_social','nome_fantasia','data_constituicao',
       'logradouro','numero','bairro','cep','municipio','uf','email',
       'responsavel_nome','responsavel_cpf','tipo_entidade','consentimento_lgpd'];
  var faltando = exigirCampos(corpo, obrigatorios);
  if (faltando.length) return resposta(400, { erro: 'campos obrigatórios faltando', campos: faltando });
  if (!corpo.consentimento_lgpd) return resposta(400, { erro: 'consentimento LGPD obrigatório' });

  if (!validarCNPJ(corpo.cnpj)) return resposta(400, { erro: 'CNPJ inválido' });
  if (!validarEmail(corpo.email)) return resposta(400, { erro: 'e-mail inválido' });
  if (corpo.responsavel_cpf && !validarCPF(corpo.responsavel_cpf)) return resposta(400, { erro: 'CPF do responsável inválido' });
  if (corpo.uf && !validarUF(corpo.uf)) return resposta(400, { erro: 'UF inválida' });
  if (corpo.cep && !validarCEP(corpo.cep)) return resposta(400, { erro: 'CEP inválido' });

  if (Array.isArray(corpo.equipe)) {
    for (var i = 0; i < corpo.equipe.length; i++) {
      if (corpo.equipe[i].cpf && !validarCPF(corpo.equipe[i].cpf)) {
        return resposta(400, { erro: 'CPF inválido em equipe técnica', indice: i });
      }
    }
  }

  // 5. Rate limit por CNPJ e por IP
  var cnpjLimpo = String(corpo.cnpj).replace(/\D/g, '');
  if (!checarRateLimit('rl:cnpj:' + cnpjLimpo, 1, LIMITS.RATE_PER_CNPJ_SECONDS)) {
    return resposta(429, { erro: 'aguarde um minuto antes de salvar de novo' });
  }
  // Só aplica o limite por IP quando há IP real. O Apps Script não expõe o IP
  // do cliente e o frontend não o envia, então hashIP('') seria constante —
  // sem este guard, o limite viraria um teto GLOBAL para toda a rede.
  if (corpo._ip) {
    if (!checarRateLimit('rl:ip:' + ipHash, LIMITS.RATE_PER_IP_HOURLY, 3600)) {
      return resposta(429, { erro: 'limite de envios por hora atingido' });
    }
  }

  // 6. Anexos — soma e limite total
  var anexos = Array.isArray(corpo.anexos) ? corpo.anexos : [];
  var totalBytes = 0;
  for (var j = 0; j < anexos.length; j++) {
    totalBytes += Math.floor((anexos[j].base64 || '').length * 3 / 4);
  }
  if (totalBytes > LIMITS.MAX_TOTAL_BYTES) {
    return resposta(413, { erro: 'tamanho total dos anexos excede o limite' });
  }

  // 7. Lock para serializar escritas concorrentes
  var lock = LockService.getScriptLock();
  try { lock.waitLock(15000); } catch (e) {
    return resposta(503, { erro: 'sistema ocupado, tente novamente em instantes' });
  }
  try {
    var ss = abrirPlanilha();

    // CNPJ já cadastrado: só sobrescreve quem apresenta o protocolo e o
    // e-mail daquele cadastro. Sem isso qualquer um apagaria dados alheios.
    var existente = buscarEntidade(ss, cnpjLimpo);
    var protocolo;
    if (existente) {
      var protoInformado = String(corpo.protocolo || '').trim().toUpperCase();
      var emailAcesso = normalizarEmail(corpo.email_acesso || corpo.email);
      if (!protocoloValido(protoInformado) ||
          protoInformado !== String(existente.protocolo).toUpperCase() ||
          emailAcesso !== normalizarEmail(existente.email)) {
        registrarLogSeguro(ipHash, corpo.origin, 'salvar_negado', mascararCNPJ(cnpjLimpo), protoInformado);
        return resposta(409, {
          erro: 'CNPJ já cadastrado. Use "Continuar cadastro" com o protocolo e o e-mail informados no primeiro envio.'
        });
      }
      // Cadastro já enviado não volta a rascunho (sumiria do painel).
      if (parcial && existente.status && existente.status !== 'rascunho') {
        return resposta(409, {
          erro: 'Este cadastro já foi enviado. Para atualizá-lo, preencha os campos obrigatórios e use "Enviar cadastro".'
        });
      }
      protocolo = existente.protocolo;
    } else {
      protocolo = gerarProtocolo();
    }

    // 8. Salva anexos antes de gravar na planilha (fail-fast em arquivos suspeitos).
    var pasta = pastaDoCNPJ(cnpjLimpo, corpo.razao_social);
    var anexosSalvos = [];
    for (var k = 0; k < anexos.length; k++) {
      anexosSalvos.push(salvarAnexo(pasta, anexos[k]));
    }

    // 9. Upsert entidade
    var registro = {
      cnpj: cnpjLimpo,
      razao_social: corpo.razao_social || '',
      nome_fantasia: corpo.nome_fantasia || '',
      inscricao_estadual: corpo.inscricao_estadual || 'ISENTA',
      data_constituicao: corpo.data_constituicao || '',
      logradouro: corpo.logradouro || '',
      numero: corpo.numero || '',
      complemento: corpo.complemento || '',
      bairro: corpo.bairro || '',
      cep: String(corpo.cep || '').replace(/\D/g, ''),
      municipio: corpo.municipio || '',
      uf: String(corpo.uf || '').toUpperCase(),
      tipo_endereco: corpo.tipo_endereco || 'Comercial',
      email: String(corpo.email).trim(),
      site: corpo.site || '',
      responsavel_nome: corpo.responsavel_nome || '',
      responsavel_cpf: String(corpo.responsavel_cpf || '').replace(/\D/g, ''),
      responsavel_telefone: corpo.responsavel_telefone || '',
      contato2_nome: corpo.contato2_nome || '',
      contato2_cpf: String(corpo.contato2_cpf || '').replace(/\D/g, ''),
      tipo_entidade: corpo.tipo_entidade || '',
      protocolo: protocolo,
      status: parcial ? 'rascunho' : 'pendente_revisao'
    };
    upsertEntidade(ss, registro);

    // 10. Replace nas filhas (o formulário sempre manda a lista inteira)
    var filhas = ['telefones','area_atuacao','equipe','imoveis','veiculos',
                  'eq_informatica','eq_rede','eq_extensionista'];
    filhas.forEach(function (aba) {
      replaceFilhas(ss, aba, cnpjLimpo, Array.isArray(corpo[aba]) ? corpo[aba] : []);
    });
    // Anexos: o novo de um tipo substitui o antigo; os demais são mantidos.
    mesclarAnexos(ss, cnpjLimpo, anexosSalvos);

    registrarLogSeguro(ipHash, corpo.origin, parcial ? 'rascunho_ok' : 'cadastro_ok',
                       mascararCNPJ(cnpjLimpo), protocolo);
    try { CacheService.getScriptCache().remove('publico:listar'); } catch (e) {}

    return resposta(200, {
      ok: true,
      parcial: parcial,
      protocolo: protocolo,
      anexos_enviados: tiposDeAnexo(ss, cnpjLimpo),
      mensagem: parcial
        ? 'Rascunho salvo. Use o protocolo e o e-mail institucional para continuar o preenchimento.'
        : 'Cadastro recebido. Está em análise pela equipe.'
    });
  } finally {
    lock.releaseLock();
  }
}

/** Protocolo com parte aleatória: junto com o e-mail, é a credencial de edição. */
function gerarProtocolo() {
  var data = Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyyMMdd');
  var aleatorio = Utilities.getUuid().replace(/-/g, '').substring(0, 8).toUpperCase();
  return 'ATER-' + data + '-' + aleatorio;
}

/**
 * Só o formato novo vale como credencial. O antigo (data-hora + 4 dígitos do
 * CNPJ) é dedutível do criado_em público e do CNPJ mascarado.
 */
function protocoloValido(p) {
  return /^ATER-\d{8}-[0-9A-F]{8}$/.test(p);
}

function normalizarEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || 'listar';
    var cache = CacheService.getScriptCache();

    if (action !== 'listar') return resposta(400, { erro: 'ação desconhecida' });

    var cached = cache.get('publico:listar');
    if (cached) return resposta(200, JSON.parse(cached));

    var dados = lerAgregadoPublico();
    cache.put('publico:listar', JSON.stringify(dados), LIMITS.CACHE_GET_SECONDS);
    return resposta(200, dados);
  } catch (err) {
    try { console.error(err && err.stack || err); } catch (e) {}
    return resposta(500, { erro: 'falha ao consultar dados' });
  }
}

/**
 * Snapshot semanal — instalar como trigger time-based (Edit → Current project's triggers).
 */
function backupSemanal() {
  var origem = DriveApp.getFileById(cfg('SHEET_ID'));
  var destino = DriveApp.getFolderById(cfg('BACKUP_FOLDER_ID'));
  var nome = 'backup-' + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyyMMdd-HHmmss');
  origem.makeCopy(nome, destino);
}

// ─── helpers ────────────────────────────────────────────────────────────────

function parseCorpo(e) {
  var corpo = {};
  if (e && e.postData && e.postData.contents) {
    try { corpo = JSON.parse(e.postData.contents); } catch (err) { corpo = {}; }
  }
  // Apps Script não expõe IP real de forma confiável; tenta cabeçalhos comuns.
  if (e && e.parameter) {
    corpo._ip = e.parameter.__ip || e.parameter.ip || '';
  }
  return corpo;
}

function resposta(status, payload) {
  // ContentService só permite JSON/Text. Status real é 200; o status semântico
  // vai no corpo para o cliente tratar.
  var body = Object.assign({}, payload, { _status: status });
  return ContentService
    .createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}

function registrarLogSeguro(ipHash, origin, acao, cnpjMascarado, detalhe) {
  try {
    var ss = abrirPlanilha();
    registrarLog(ss, {
      ip_hash: ipHash,
      origin: origin || '',
      acao: acao,
      cnpj_mascarado: cnpjMascarado,
      detalhe: detalhe
    });
  } catch (e) { /* log nunca derruba o fluxo principal */ }
}
