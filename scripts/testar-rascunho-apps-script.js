// Testa o fluxo de rascunho + protocolo do Apps Script com serviços simulados.
// Uso: node scripts/testar-rascunho-apps-script.js
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const dir=require('path').join(__dirname,'..','apps-script')+'/';
const sheets={};
function aba(nome){const rows=[];return {rows,getDataRange(){return{getValues:()=>rows.map(r=>r.slice())}},
 appendRow(r){rows.push(r.slice())},setFrozenRows(){},getLastRow(){return rows.length},deleteRow(i){rows.splice(i-1,1)},
 getRange(r,c,n,m){return{setValues(v){v.forEach((l,k)=>{rows[r-1+k]=l.slice()})}}}};}
const ss={getSpreadsheetTimeZone:()=>'America/Sao_Paulo',getSheetByName:n=>sheets[n]||null,insertSheet:n=>(sheets[n]=aba(n))};
const cache={};
const ctx={console,
 SpreadsheetApp:{openById:()=>ss},
 CacheService:{getScriptCache:()=>({get:k=>cache[k]||null,put:(k,v)=>{cache[k]=v},remove:k=>{delete cache[k]}})},
 LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
 PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='ALLOWED_ORIGIN'?'https://x':'v'})},
 UrlFetchApp:{fetch:()=>({getContentText:()=>JSON.stringify({success:true,score:0.9})})},
 Utilities:{formatDate:(d)=>d.toISOString().slice(0,10).replace(/-/g,''),getUuid:()=>require('crypto').randomUUID(),
  computeDigest:()=>[1,2,3],DigestAlgorithm:{SHA_256:1},base64Decode:b=>Buffer.from(b,'base64')},
 ContentService:{createTextOutput:t=>({t,setMimeType(){return this}}),MimeType:{JSON:1}},
};
vm.createContext(ctx);
for(const f of ['Config','Validacao','Sheets','Code']) vm.runInContext(fs.readFileSync(dir+f+'.gs','utf8'),ctx);
// stub Drive
ctx.pastaDoCNPJ=()=>({}); ctx.salvarAnexo=(p,a)=>({tipo_documento:a.tipo_documento,nome_arquivo:a.nome,drive_file_id:'id',tamanho_bytes:1,criado_em:'x'});
const post=b=>{for(const k in cache) if(k.startsWith('rl:cnpj'))delete cache[k];
 return JSON.parse(ctx.doPost({postData:{contents:JSON.stringify({origin:'https://x',recaptcha_token:'t',...b})},parameter:{}}).t)};
const CNPJ='04252011000110';
let r=post({parcial:true,cnpj:CNPJ,email:'Contato@Coop.org',consentimento_lgpd:true,
 equipe:[{nome:'João Ação',cpf:'01234567890',formacao:'Agronomia'}],anexos:[{tipo_documento:'cnpj',nome:'a.pdf',base64:'AA'}]});
assert(r.ok&&r.parcial&&/^ATER-\d{8}-[0-9A-F]{8}$/.test(r.protocolo),JSON.stringify(r));
const proto=r.protocolo;
// simula a planilha transformando CPF em número
const eq=sheets.equipe.rows; eq[1][2]=Number(eq[1][2]);
assert.equal(post({parcial:true,cnpj:CNPJ,email:'outro@x.org',consentimento_lgpd:true})._status,409);
assert.equal(post({acao:'carregar',protocolo:proto,email:'errado@x.org'})._status,404);
r=post({acao:'carregar',protocolo:proto.toLowerCase(),email:' contato@coop.org '});
assert(r.ok,JSON.stringify(r)); assert.equal(r.cadastro.equipe[0].cpf,'01234567890'); assert.equal(r.cadastro.equipe[0].nome,'João Ação');
assert.equal(r.cadastro.anexos_enviados.length,1); assert.equal(r.cadastro.protocolo,undefined);
// parcial sem CNPJ
assert.equal(post({parcial:true,email:'a@b.co',consentimento_lgpd:true})._status,400);
// completo faltando campos
assert.equal(post({cnpj:CNPJ,email:'contato@coop.org',consentimento_lgpd:true,protocolo:proto,email_acesso:'contato@coop.org'})._status,400);
// envio completo autorizado, com novo anexo de outro tipo
const full={cnpj:CNPJ,razao_social:'Coop',nome_fantasia:'C',data_constituicao:'2020-01-01',logradouro:'Rua',numero:'1',bairro:'B',cep:'80000000',
 municipio:'Curitiba',uf:'PR',email:'contato@coop.org',responsavel_nome:'Zé',responsavel_cpf:'01234567890',tipo_entidade:'Cooperativa',consentimento_lgpd:true,
 protocolo:proto,email_acesso:'contato@coop.org',anexos:[{tipo_documento:'estatuto',nome:'e.pdf',base64:'AA'}]};
const criado=sheets.entidades.rows[1][ctx.SCHEMA.entidades.indexOf('criado_em')];
r=post(full); assert(r.ok&&!r.parcial&&r.protocolo===proto,JSON.stringify(r)); assert.equal(r.anexos_enviados.length,2);
assert.equal(sheets.entidades.rows.length,2); assert.equal(sheets.entidades.rows[1][ctx.SCHEMA.entidades.indexOf('status')],'pendente_revisao');
assert.equal(sheets.equipe.rows.length,1); // equipe substituída por lista vazia
// rascunho não aparece no painel público
post({parcial:true,cnpj:'11222333000181',email:'z@z.org',consentimento_lgpd:true});
assert.equal(ctx.lerAgregadoPublico().total,1);
assert.equal(sheets.entidades.rows[1][ctx.SCHEMA.entidades.indexOf('criado_em')],criado); // preservado
// cadastro enviado não volta a rascunho
assert.equal(post({...full,parcial:true})._status,409);
// protocolo no formato antigo não vale como credencial
const iP=ctx.SCHEMA.entidades.indexOf('protocolo');
sheets.entidades.rows[1][iP]='ATER-20260101-101010-0110';
assert.equal(post({acao:'carregar',protocolo:'ATER-20260101-101010-0110',email:'contato@coop.org'})._status,400);
assert.equal(post({...full,protocolo:'ATER-20260101-101010-0110'})._status,409);
// linha com protocolo vazio não abre só com e-mail
sheets.entidades.rows[1][iP]='';
assert.equal(post({...full,protocolo:''})._status,409);
console.log('todos os cenários passaram');
