/**
 * Ponte com a Edge Function "rede" (Supabase), desde 2026-12-11.
 *
 * O banco da Rede foi para o Supabase. O Apps Script segue vivo só para o que
 * depende da conta Google: conferir o reCAPTCHA (o segredo fica aqui) e gravar
 * os anexos na pasta privada do Drive. A exportação serve à migração.
 *
 * Toda chamada traz `chave`; aqui só fica o SHA-256 dela (REDE_PONTE_CHAVE_SHA).
 * A chave é gravada uma única vez pela operação `inicializar` (quem chega
 * primeiro); se já existir, a operação recusa, e a migração percebe.
 *
 * Operações: inicializar | captcha | anexos | exportar | congelar
 */

function ponte(corpo) {
  var props = PropertiesService.getScriptProperties();
  var guardado = props.getProperty('REDE_PONTE_CHAVE_SHA');
  var chave = String(corpo.chave || '');
  if (chave.length < 32) return resposta(403, { erro: 'chave ausente' });

  if (corpo.op === 'inicializar') {
    if (guardado) return resposta(409, { erro: 'ponte já inicializada' });
    props.setProperty('REDE_PONTE_CHAVE_SHA', sha256Hex(chave));
    return resposta(200, { ok: true });
  }
  if (!guardado || sha256Hex(chave) !== guardado) return resposta(403, { erro: 'chave inválida' });

  if (corpo.op === 'captcha') {
    var c = verificarRecaptcha(corpo.token, corpo.action);
    return resposta(200, { ok: c.ok, score: c.score });
  }
  if (corpo.op === 'anexos') return ponteAnexos(corpo);
  if (corpo.op === 'exportar') return resposta(200, { ok: true, abas: exportarAbas() });
  if (corpo.op === 'congelar') {
    if (corpo.valor) props.setProperty('MIGRADO_SUPABASE', 'sim');
    else props.deleteProperty('MIGRADO_SUPABASE');
    return resposta(200, { ok: true, congelado: Boolean(corpo.valor) });
  }
  return resposta(400, { erro: 'operação desconhecida' });
}

function ponteAnexos(corpo) {
  var cnpj = String(corpo.cnpj || '').replace(/\D/g, '');
  if (!validarCNPJ(cnpj)) return resposta(400, { erro: 'CNPJ inválido' });
  var anexos = Array.isArray(corpo.anexos) ? corpo.anexos : [];
  var lock = LockService.getScriptLock();
  try { lock.waitLock(15000); } catch (e) { return resposta(503, { erro: 'sistema ocupado, tente novamente em instantes' }); }
  try {
    var pasta = pastaDoCNPJ(cnpj, corpo.razao_social);
    var salvos = [];
    for (var i = 0; i < anexos.length; i++) {
      try {
        var a = salvarAnexo(pasta, anexos[i]);
        a.criado_em = a.criado_em.toISOString();
        salvos.push(a);
      } catch (e) {
        return resposta(400, { erro: 'anexo recusado: ' + (e && e.message || 'arquivo inválido') });
      }
    }
    return resposta(200, { ok: true, anexos: salvos });
  } finally {
    lock.releaseLock();
  }
}

/** Todas as abas como listas de objetos, com datas em ISO (para a migração). */
function exportarAbas() {
  var ss = abrirPlanilha();
  var fuso = ss.getSpreadsheetTimeZone();
  var saida = {};
  Object.keys(SCHEMA).forEach(function (nome) {
    var aba = ss.getSheetByName(nome);
    if (!aba || aba.getLastRow() < 2) { saida[nome] = []; return; }
    var dados = aba.getDataRange().getValues();
    var cols = SCHEMA[nome];
    saida[nome] = dados.slice(1).map(function (linha) {
      var o = {};
      cols.forEach(function (c, i) {
        var v = linha[i];
        // Data no fuso da planilha, para '2020-01-01' não virar '2019-12-31'.
        o[c] = v instanceof Date ? Utilities.formatDate(v, fuso, "yyyy-MM-dd'T'HH:mm:ssXXX") : (v === null || v === undefined ? '' : v);
      });
      return o;
    });
  });
  return saida;
}

function sha256Hex(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; })
    .join('');
}

/** Depois da virada, o formulário antigo (aba aberta antes do deploy) recebe este aviso. */
function migradoParaSupabase() {
  return PropertiesService.getScriptProperties().getProperty('MIGRADO_SUPABASE') === 'sim';
}
