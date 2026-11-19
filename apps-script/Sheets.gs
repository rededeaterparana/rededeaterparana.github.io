/**
 * Acesso à planilha (banco). Cada aba tem um cabeçalho fixo definido em SCHEMA.
 * Operações idempotentes: upsert por CNPJ na aba `entidades`,
 * replace-all nas abas filhas para o mesmo CNPJ.
 */

var SCHEMA = {
  entidades: [
    'cnpj','razao_social','nome_fantasia','inscricao_estadual','data_constituicao',
    'logradouro','numero','complemento','bairro','cep','municipio','uf',
    'tipo_endereco','email','site',
    'responsavel_nome','responsavel_cpf','responsavel_telefone',
    'contato2_nome','contato2_cpf',
    'tipo_entidade','protocolo','criado_em','atualizado_em','status'
  ],
  telefones:        ['cnpj','tipo','codigo','ddd','numero','ramal'],
  area_atuacao:     ['cnpj','codigo_ibge','municipio','uf'],
  equipe:           ['cnpj','nome','cpf','formacao','registro_profissional','vinculo'],
  imoveis:          ['cnpj','tipo','condicao_uso','codigo_ibge','municipio','uf'],
  veiculos:         ['cnpj','tipo','ano','quantidade'],
  eq_informatica:   ['cnpj','tipo','ano','quantidade'],
  eq_rede:          ['cnpj','tipo','ano','quantidade'],
  eq_extensionista: ['cnpj','tipo','ano','quantidade'],
  anexos:           ['cnpj','tipo_documento','nome_arquivo','drive_file_id','tamanho_bytes','criado_em'],
  _log:             ['timestamp','ip_hash','origin','acao','cnpj_mascarado','detalhe']
};

function abrirPlanilha() {
  return SpreadsheetApp.openById(cfg('SHEET_ID'));
}

function abaPorNome(ss, nome) {
  var aba = ss.getSheetByName(nome);
  if (!aba) {
    aba = ss.insertSheet(nome);
    aba.appendRow(SCHEMA[nome]);
    aba.setFrozenRows(1);
  } else if (aba.getLastRow() === 0) {
    aba.appendRow(SCHEMA[nome]);
    aba.setFrozenRows(1);
  }
  return aba;
}

function montarLinha(nomeAba, registro) {
  var cols = SCHEMA[nomeAba];
  return cols.map(function (c) { return registro[c] === undefined ? '' : registro[c]; });
}

function upsertEntidade(ss, registro) {
  var aba = abaPorNome(ss, 'entidades');
  var dados = aba.getDataRange().getValues();
  var cnpjCol = SCHEMA.entidades.indexOf('cnpj');
  var linhaExistente = -1;
  for (var i = 1; i < dados.length; i++) {
    if (padDigitos(dados[i][cnpjCol], 14) === String(registro.cnpj)) { linhaExistente = i + 1; break; }
  }
  if (linhaExistente > 0) {
    registro.criado_em = dados[linhaExistente - 1][SCHEMA.entidades.indexOf('criado_em')];
    registro.atualizado_em = new Date();
    aba.getRange(linhaExistente, 1, 1, SCHEMA.entidades.length)
       .setValues([montarLinha('entidades', registro)]);
    return { criado: false };
  } else {
    registro.criado_em = new Date();
    registro.atualizado_em = registro.criado_em;
    aba.appendRow(montarLinha('entidades', registro));
    return { criado: true };
  }
}

function replaceFilhas(ss, nomeAba, cnpj, registros) {
  var aba = abaPorNome(ss, nomeAba);
  var dados = aba.getDataRange().getValues();
  var cnpjCol = SCHEMA[nomeAba].indexOf('cnpj');

  // Apaga linhas existentes do CNPJ (de baixo p/ cima p/ não bagunçar índices).
  for (var i = dados.length - 1; i >= 1; i--) {
    if (padDigitos(dados[i][cnpjCol], 14) === String(cnpj)) aba.deleteRow(i + 1);
  }
  if (!registros || !registros.length) return;
  var linhas = registros.map(function (r) {
    r.cnpj = cnpj;
    return montarLinha(nomeAba, r);
  });
  aba.getRange(aba.getLastRow() + 1, 1, linhas.length, SCHEMA[nomeAba].length)
     .setValues(linhas);
}

/** Linha da entidade como objeto { coluna: valor }, ou null. */
function buscarEntidade(ss, cnpj) {
  var dados = abaPorNome(ss, 'entidades').getDataRange().getValues();
  var cols = SCHEMA.entidades;
  var c = cols.indexOf('cnpj');
  for (var i = 1; i < dados.length; i++) {
    if (padDigitos(dados[i][c], 14) === cnpj) return linhaParaObjeto(cols, dados[i], ss);
  }
  return null;
}

/**
 * Cadastro completo (entidade + filhas) para quem tem protocolo + e-mail.
 * Tudo volta como texto, exceto ano/quantidade: a planilha converte "041"
 * em 41 e "2020-01-01" em Date, então normalizamos aqui.
 */
function lerCadastroPorProtocolo(ss, protocolo, email) {
  var dados = abaPorNome(ss, 'entidades').getDataRange().getValues();
  var cols = SCHEMA.entidades;
  var cP = cols.indexOf('protocolo'), cE = cols.indexOf('email');
  var ent = null;
  for (var i = 1; i < dados.length; i++) {
    if (String(dados[i][cP]).toUpperCase() === protocolo &&
        normalizarEmail(dados[i][cE]) === email) { ent = linhaParaObjeto(cols, dados[i], ss); break; }
  }
  if (!ent) return null;

  ent.cnpj = padDigitos(ent.cnpj, 14);
  ent.cep = ent.cep ? padDigitos(ent.cep, 8) : '';
  ent.responsavel_cpf = ent.responsavel_cpf ? padDigitos(ent.responsavel_cpf, 11) : '';
  ent.contato2_cpf = ent.contato2_cpf ? padDigitos(ent.contato2_cpf, 11) : '';
  ['criado_em', 'atualizado_em', 'protocolo'].forEach(function (k) { delete ent[k]; });

  ['telefones','area_atuacao','equipe','imoveis','veiculos',
   'eq_informatica','eq_rede','eq_extensionista'].forEach(function (aba) {
    ent[aba] = filhasDoCNPJ(ss, aba, ent.cnpj).map(function (r) {
      delete r.cnpj;
      if (aba === 'equipe' && r.cpf) r.cpf = padDigitos(r.cpf, 11);
      if (aba === 'telefones' && r.ddd) r.ddd = padDigitos(r.ddd, 2);
      if ('ano' in r) { r.ano = Number(r.ano) || null; r.quantidade = Number(r.quantidade) || null; }
      return r;
    });
  });
  ent.anexos_enviados = tiposDeAnexo(ss, ent.cnpj);
  return ent;
}

function filhasDoCNPJ(ss, nomeAba, cnpj) {
  var dados = abaPorNome(ss, nomeAba).getDataRange().getValues();
  var cols = SCHEMA[nomeAba];
  var c = cols.indexOf('cnpj');
  var lista = [];
  for (var i = 1; i < dados.length; i++) {
    if (padDigitos(dados[i][c], 14) === cnpj) lista.push(linhaParaObjeto(cols, dados[i], ss));
  }
  return lista;
}

/** Anexos novos substituem os antigos do mesmo tipo; os outros ficam. */
function mesclarAnexos(ss, cnpj, novos) {
  if (!novos.length) return;
  var tiposNovos = novos.map(function (a) { return a.tipo_documento; });
  var mantidos = filhasDoCNPJ(ss, 'anexos', cnpj).filter(function (a) {
    return tiposNovos.indexOf(a.tipo_documento) < 0;
  });
  replaceFilhas(ss, 'anexos', cnpj, mantidos.concat(novos));
}

function tiposDeAnexo(ss, cnpj) {
  return filhasDoCNPJ(ss, 'anexos', cnpj).map(function (a) {
    return { tipo_documento: a.tipo_documento, nome_arquivo: a.nome_arquivo };
  });
}

function linhaParaObjeto(cols, linha, ss) {
  var fuso = ss.getSpreadsheetTimeZone();
  var o = {};
  cols.forEach(function (c, i) {
    var v = linha[i];
    o[c] = v instanceof Date
      ? Utilities.formatDate(v, fuso, 'yyyy-MM-dd')
      : (v === null || v === undefined ? '' : String(v));
  });
  return o;
}

function padDigitos(v, n) {
  var s = String(v === null || v === undefined ? '' : v).replace(/\D/g, '');
  while (s.length < n) s = '0' + s;
  return s;
}

function registrarLog(ss, registro) {
  var aba = abaPorNome(ss, '_log');
  aba.appendRow(montarLinha('_log', {
    timestamp: new Date(),
    ip_hash: registro.ip_hash || '',
    origin: registro.origin || '',
    acao: registro.acao || '',
    cnpj_mascarado: registro.cnpj_mascarado || '',
    detalhe: registro.detalhe || ''
  }));
}

function mascararCNPJ(cnpj) {
  var s = String(cnpj || '').replace(/\D/g, '');
  if (s.length !== 14) return '***';
  return s.substring(0, 2) + '.***.***/****-' + s.substring(12);
}

/**
 * Lê tudo e devolve apenas o subset PÚBLICO para o painel.
 * Nada de CPF, e-mail individual, telefone, endereço completo, URL de anexo.
 */
function lerAgregadoPublico() {
  var ss = abrirPlanilha();
  var entidades = abaPorNome(ss, 'entidades').getDataRange().getValues();
  var areas = abaPorNome(ss, 'area_atuacao').getDataRange().getValues();
  var equipe = abaPorNome(ss, 'equipe').getDataRange().getValues();
  var veiculos = abaPorNome(ss, 'veiculos').getDataRange().getValues();
  var eqInfo = abaPorNome(ss, 'eq_informatica').getDataRange().getValues();
  var eqRede = abaPorNome(ss, 'eq_rede').getDataRange().getValues();
  var eqExt = abaPorNome(ss, 'eq_extensionista').getDataRange().getValues();
  var imoveis = abaPorNome(ss, 'imoveis').getDataRange().getValues();

  var headersEnt = SCHEMA.entidades;
  var idx = function (h, col) { return h.indexOf(col); };

  var resultado = [];
  for (var i = 1; i < entidades.length; i++) {
    var row = entidades[i];
    if (!row[idx(headersEnt, 'cnpj')]) continue;
    var status = row[idx(headersEnt, 'status')];
    if (status === 'rejeitado' || status === 'rascunho') continue;
    var cnpj = String(row[idx(headersEnt, 'cnpj')]);
    resultado.push({
      cnpj_mascarado: mascararCNPJ(cnpj),
      razao_social: row[idx(headersEnt, 'razao_social')],
      nome_fantasia: row[idx(headersEnt, 'nome_fantasia')],
      municipio: row[idx(headersEnt, 'municipio')],
      uf: row[idx(headersEnt, 'uf')],
      tipo_entidade: row[idx(headersEnt, 'tipo_entidade')],
      criado_em: row[idx(headersEnt, 'criado_em')],
      area_atuacao: contarPorCNPJ(areas, SCHEMA.area_atuacao, cnpj),
      municipios_atuacao: municipiosPorCNPJ(areas, cnpj),
      equipe_total: contarPorCNPJ(equipe, SCHEMA.equipe, cnpj),
      veiculos_total: somarQuantidade(veiculos, SCHEMA.veiculos, cnpj),
      eq_informatica_total: somarQuantidade(eqInfo, SCHEMA.eq_informatica, cnpj),
      eq_rede_total: somarQuantidade(eqRede, SCHEMA.eq_rede, cnpj),
      eq_extensionista_total: somarQuantidade(eqExt, SCHEMA.eq_extensionista, cnpj),
      imoveis_total: contarPorCNPJ(imoveis, SCHEMA.imoveis, cnpj)
    });
  }
  return { entidades: resultado, total: resultado.length, gerado_em: new Date() };
}

/**
 * Municípios de atuação da entidade: só código IBGE e nome, que são públicos.
 * O código volta como texto — a planilha o guarda como número.
 */
function municipiosPorCNPJ(areas, cnpj) {
  var cols = SCHEMA.area_atuacao;
  var cCnpj = cols.indexOf('cnpj'), cCod = cols.indexOf('codigo_ibge'), cMun = cols.indexOf('municipio');
  var lista = [];
  for (var i = 1; i < areas.length; i++) {
    if (String(areas[i][cCnpj]) !== cnpj) continue;
    lista.push({ codigo_ibge: String(areas[i][cCod]), municipio: areas[i][cMun] });
  }
  return lista;
}

function contarPorCNPJ(dados, schema, cnpj) {
  var c = 0;
  var col = schema.indexOf('cnpj');
  for (var i = 1; i < dados.length; i++) if (String(dados[i][col]) === cnpj) c++;
  return c;
}

function somarQuantidade(dados, schema, cnpj) {
  var col = schema.indexOf('cnpj');
  var colQ = schema.indexOf('quantidade');
  var s = 0;
  for (var i = 1; i < dados.length; i++) {
    if (String(dados[i][col]) === cnpj) s += Number(dados[i][colQ]) || 0;
  }
  return s;
}
