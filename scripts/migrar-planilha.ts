// Migra a planilha da Rede (via ponte do Apps Script) para o schema rede do Supabase dos Arranjos.
//
//   bun scripts/migrar-planilha.ts            dry-run: exporta, normaliza e mostra as contagens
//   bun scripts/migrar-planilha.ts --aplicar  troca o conteúdo das tabelas numa transação só
//   ... --aplicar --virada                    carga final (planilha já congelada): registra a virada; depois disso
//                                             o script recusa --aplicar (o Supabase passa a ser o banco vivo)
//
// Idempotente: pode rodar de novo (a virada final roda depois de congelar a planilha).
// Não exibe dado pessoal: só contagens e problemas por número de linha.
import { chamarPonte, sql } from './rede-supabase.ts';

const pad = (v: unknown, n: number) => { const s = String(v ?? '').replace(/\D/g, ''); return s ? s.padStart(n, '0') : ''; };
const txt = (v: unknown) => String(v ?? '').trim();
const int = (v: unknown) => { const n = Number(v); return v === '' || v == null || !Number.isFinite(n) ? null : Math.trunc(n); };
const ts = (v: unknown) => { const s = txt(v); return s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : null; };
const STATUS = ['rascunho', 'pendente_revisao', 'aprovado', 'rejeitado'];

type Linha = Record<string, unknown>;

export function normalizar(abas: Record<string, Linha[]>) {
  const problemas: string[] = [];
  const vistos = new Set<string>();
  const protocolos = new Set<string>();
  const entidades = abas.entidades.flatMap((e, i) => {
    const cnpj = pad(e.cnpj, 14);
    if (cnpj.length !== 14) { problemas.push(`entidades linha ${i + 2}: CNPJ vazio, ignorada`); return []; }
    if (vistos.has(cnpj)) { problemas.push(`entidades linha ${i + 2}: CNPJ repetido, ignorada`); return []; }
    vistos.add(cnpj);
    let protocolo = txt(e.protocolo).toUpperCase();
    if (!protocolo || protocolos.has(protocolo)) {
      problemas.push(`entidades linha ${i + 2}: protocolo ${protocolo ? 'repetido' : 'vazio'}, gerado um novo`);
      protocolo = `ATER-MIGR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    }
    protocolos.add(protocolo);
    const status = STATUS.includes(txt(e.status)) ? txt(e.status) : 'pendente_revisao';
    const dc = txt(e.data_constituicao);
    return [{
      cnpj, razao_social: txt(e.razao_social), nome_fantasia: txt(e.nome_fantasia),
      inscricao_estadual: txt(e.inscricao_estadual), data_constituicao: /^\d{4}-\d{2}-\d{2}/.test(dc) ? dc.slice(0, 10) : dc,
      logradouro: txt(e.logradouro), numero: txt(e.numero), complemento: txt(e.complemento), bairro: txt(e.bairro),
      cep: pad(e.cep, 8), municipio: txt(e.municipio), uf: txt(e.uf).toUpperCase(), tipo_endereco: txt(e.tipo_endereco),
      email: txt(e.email), site: txt(e.site), responsavel_nome: txt(e.responsavel_nome), responsavel_cpf: pad(e.responsavel_cpf, 11),
      responsavel_telefone: txt(e.responsavel_telefone), contato2_nome: txt(e.contato2_nome), contato2_cpf: pad(e.contato2_cpf, 11),
      tipo_entidade: txt(e.tipo_entidade), protocolo,
      criado_em: ts(e.criado_em) ?? new Date().toISOString(), atualizado_em: ts(e.atualizado_em) ?? ts(e.criado_em) ?? new Date().toISOString(),
      status, decidido_em: null, decidido_por: null, decisao_obs: '',
    }];
  });

  const filha = (aba: string, conv: (l: Linha) => Linha) => {
    const seqs: Record<string, number> = {};
    return (abas[aba] ?? []).flatMap((l, i) => {
      const cnpj = pad(l.cnpj, 14);
      if (!vistos.has(cnpj)) { problemas.push(`${aba} linha ${i + 2}: CNPJ sem entidade, ignorada`); return []; }
      seqs[cnpj] = (seqs[cnpj] ?? 0) + 1;
      return [{ cnpj, seq: seqs[cnpj], ...conv(l) }];
    });
  };
  const qtd = (l: Linha) => ({ tipo: txt(l.tipo), ano: int(l.ano), quantidade: int(l.quantidade) });
  const filhas: Record<string, Linha[]> = {
    telefones: filha('telefones', (l) => ({ tipo: txt(l.tipo), codigo: txt(l.codigo), ddd: pad(l.ddd, 2), numero: txt(l.numero), ramal: txt(l.ramal) })),
    area_atuacao: filha('area_atuacao', (l) => ({ codigo_ibge: pad(l.codigo_ibge, 7), municipio: txt(l.municipio), uf: txt(l.uf) })),
    equipe: filha('equipe', (l) => ({ nome: txt(l.nome), cpf: pad(l.cpf, 11), formacao: txt(l.formacao), registro_profissional: txt(l.registro_profissional), vinculo: txt(l.vinculo) })),
    imoveis: filha('imoveis', (l) => ({ tipo: txt(l.tipo), condicao_uso: txt(l.condicao_uso), codigo_ibge: pad(l.codigo_ibge, 7), municipio: txt(l.municipio), uf: txt(l.uf) })),
    veiculos: filha('veiculos', qtd), eq_informatica: filha('eq_informatica', qtd), eq_rede: filha('eq_rede', qtd),
    eq_extensionista: filha('eq_extensionista', qtd),
    anexos: filha('anexos', (l) => ({ tipo_documento: txt(l.tipo_documento), nome_arquivo: txt(l.nome_arquivo), drive_file_id: txt(l.drive_file_id),
      tamanho_bytes: int(l.tamanho_bytes), criado_em: ts(l.criado_em) })),
  };
  const log = (abas._log ?? []).map((l) => ({ quando: ts(l.timestamp) ?? new Date().toISOString(), ip_hash: txt(l.ip_hash),
    origin: txt(l.origin), acao: txt(l.acao), cnpj_mascarado: txt(l.cnpj_mascarado), detalhe: txt(l.detalhe), quem: 'planilha' }));
  return { entidades, filhas, log, problemas };
}

const json = (d: unknown) => {
  const t = JSON.stringify(d);
  if (t.includes('$J$')) throw new Error('dado contém $J$');
  return `$J$${t}$J$`;
};

export function sqlCarga(n: ReturnType<typeof normalizar>) {
  const tabelas = Object.keys(n.filhas);
  return [
    'begin;',
    // Ordem: filhas primeiro (FK), depois entidades. contas/admins/tentativas não são da planilha.
    ...tabelas.map((t) => `delete from rede.${t};`),
    'delete from rede.entidades;',
    `delete from rede.log where quem = 'planilha';`,
    `insert into rede.entidades select * from json_populate_recordset(null::rede.entidades, ${json(n.entidades)});`,
    ...tabelas.filter((t) => n.filhas[t].length).map((t) =>
      `insert into rede.${t} select * from json_populate_recordset(null::rede.${t}, ${json(n.filhas[t])});`),
    `insert into rede.log (quando, ip_hash, origin, acao, cnpj_mascarado, detalhe, quem)
       select quando, ip_hash, origin, acao, cnpj_mascarado, detalhe, quem
       from json_populate_recordset(null::rede.log, ${json(n.log)});`,
    'commit;',
  ].join('\n');
}

if (import.meta.main) {
  const aplicar = process.argv.includes('--aplicar');
  const r = await chamarPonte('exportar');
  if (r._status !== 200) throw new Error(`exportar: ${r.erro}`);
  const n = normalizar(r.abas);
  console.log('planilha:', Object.entries(r.abas as Record<string, unknown[]>).map(([k, v]) => `${k}=${v.length}`).join(' '));
  console.log('normalizado:', `entidades=${n.entidades.length}`,
    Object.entries(n.filhas).map(([k, v]) => `${k}=${v.length}`).join(' '), `log=${n.log.length}`);
  console.log('status:', JSON.stringify(n.entidades.reduce((a: Record<string, number>, e) => ({ ...a, [e.status]: (a[e.status] ?? 0) + 1 }), {})));
  const cpfsInvalidos = n.filhas.equipe.filter((t) => String(t.cpf).length !== 11).length;
  console.log(`equipe: ${cpfsInvalidos} CPF(s) fora de 11 dígitos; ${new Set(n.filhas.equipe.map((t) => t.cpf)).size} CPFs distintos`);
  for (const p of n.problemas.slice(0, 30)) console.log('  aviso:', p);
  if (n.problemas.length > 30) console.log(`  ... mais ${n.problemas.length - 30} avisos`);
  if (!aplicar) { console.log('dry-run: nada gravado (use --aplicar)'); process.exit(0); }

  // Depois da virada o Supabase é o banco vivo: recarregar a planilha congelada apagaria o que entrou depois.
  const [{ virou }] = await sql(`select exists (select 1 from rede.log where acao = 'virada_concluida') as virou`);
  if (virou && !process.argv.includes('--forcar-depois-da-virada')) {
    console.error('RECUSADO: a virada já foi concluída; o Supabase é o banco vivo. Nada gravado.');
    process.exit(2);
  }
  await sql(sqlCarga(n));
  const [c] = await sql(`select ${['entidades', ...Object.keys(n.filhas)].map((t) => `(select count(*) from rede.${t})::int as ${t}`).join(', ')},
    (select count(*) from rede.log where quem = 'planilha')::int as log`);
  console.log('supabase:', Object.entries(c).map(([k, v]) => `${k}=${v}`).join(' '));
  const esperado: Record<string, number> = { entidades: n.entidades.length, log: n.log.length,
    ...Object.fromEntries(Object.entries(n.filhas).map(([k, v]) => [k, v.length])) };
  const dif = Object.keys(esperado).filter((k) => esperado[k] !== c[k]);
  console.log(dif.length ? `DIVERGÊNCIA em: ${dif.join(', ')}` : 'paridade de contagens: OK');
  if (!dif.length && process.argv.includes('--virada')) {
    await sql(`insert into rede.log (acao, detalhe, quem) values ('virada_concluida', 'planilha congelada e carga final', 'migracao')`);
    console.log('virada registrada: daqui em diante este script recusa --aplicar');
  }
  process.exit(dif.length ? 1 : 0);
}
