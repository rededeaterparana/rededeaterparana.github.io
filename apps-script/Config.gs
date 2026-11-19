/**
 * Configuração — lê todos os segredos do PropertiesService.
 * NÃO coloque IDs ou chaves neste arquivo: ele é versionado.
 *
 * Definir em: Project Settings → Script Properties
 *   SHEET_ID            ID da planilha (banco)
 *   DRIVE_FOLDER_ID     Pasta-raiz dos anexos
 *   BACKUP_FOLDER_ID    Pasta de backups semanais
 *   RECAPTCHA_SECRET    Chave secreta do reCAPTCHA v3
 *   ALLOWED_ORIGIN      Ex: https://rededeaterparana.github.io
 *   IP_HASH_SALT        Sal aleatório p/ hashear IPs no log de auditoria
 *   ADMIN_NOTIFY_EMAIL  (opcional) E-mail institucional p/ alertas
 */

function cfg(key) {
  var v = PropertiesService.getScriptProperties().getProperty(key);
  if (!v) throw new Error('Configuração ausente: ' + key);
  return v;
}

function cfgOpt(key) {
  return PropertiesService.getScriptProperties().getProperty(key) || null;
}

// Limites — podem virar Script Properties se precisar ajustar sem deploy.
var LIMITS = {
  MAX_FILE_BYTES: 5 * 1024 * 1024,        // 5 MB por anexo
  MAX_TOTAL_BYTES: 25 * 1024 * 1024,      // 25 MB no envio inteiro
  RATE_PER_CNPJ_SECONDS: 60,              // 1 envio por CNPJ por minuto (rascunhos salvam várias vezes)
  CARREGAR_POR_HORA: 10,                  // tentativas de protocolo+e-mail por protocolo/hora
  RATE_PER_IP_HOURLY: 5,                  // 5 envios por IP por hora
  RECAPTCHA_MIN_SCORE: 0.5,
  ALLOWED_MIME: ['application/pdf', 'image/jpeg', 'image/png'],
  CACHE_GET_SECONDS: 300
};

/**
 * Diagnóstico das Script Properties e dos acessos. Rode pelo editor
 * (Executar → testarConfig) e leia o Registro de execução.
 */
function testarConfig() {
  var chaves = ['SHEET_ID', 'DRIVE_FOLDER_ID', 'BACKUP_FOLDER_ID',
                'RECAPTCHA_SECRET', 'ALLOWED_ORIGIN', 'IP_HASH_SALT'];
  chaves.forEach(function (k) {
    var v = PropertiesService.getScriptProperties().getProperty(k);
    Logger.log(k + ' = ' + (v ? '(' + v.length + ' chars) ✓' : 'AUSENTE ✗'));
  });
  // Testa acesso à planilha e à pasta
  try {
    var ss = SpreadsheetApp.openById(cfg('SHEET_ID'));
    Logger.log('Planilha: ' + ss.getName() + ' ✓');
  } catch (e) { Logger.log('Planilha ERRO: ' + e.message); }
  try {
    var pasta = DriveApp.getFolderById(cfg('DRIVE_FOLDER_ID'));
    Logger.log('Pasta cadastros: ' + pasta.getName() + ' ✓');
  } catch (e) { Logger.log('Pasta cadastros ERRO: ' + e.message); }
}
