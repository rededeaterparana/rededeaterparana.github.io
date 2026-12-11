import { useEffect, useMemo, useState } from 'react';
import { chamar, ROTULO_RESULTADO, ROTULO_STATUS, type EmailPronto, type EntidadeAdmin, type EstadoParecer } from '../lib/api';
import { EquipeAcessos } from './Equipe';
import { corResultado, ParecerDocumental } from './Parecer';

const FILTROS = ['pendente_revisao', 'documentos', 'homologacao', 'aprovado', 'rejeitado', 'rascunho', 'todas'] as const;
/** Pauta da reunião: em análise e com parecer parcial em dia (emitido depois da última alteração do cadastro). */
/** Já enviou o formulário, ainda não foi homologada e falta documento: recebe o e-mail de solicitação. */
const faltaDoc = (e: EntidadeAdmin) => e.status === 'pendente_revisao' && e.docs_faltando.length > 0;
const naPauta = (e: EntidadeAdmin) => e.status === 'pendente_revisao' && Boolean(e.parecer_resultado) && !e.parecer_desatualizado;
const corSelo = (s: string) => (s === 'aprovado' ? 'ok' : s === 'rejeitado' ? 'erro' : s === 'rascunho' ? 'neutro' : 'ambar');
const data = (d: string | null) => (d ? new Date(d).toLocaleDateString('pt-BR') : '');
const cnpjFmt = (c: string) => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

export function PainelDeplan() {
  const [lista, setLista] = useState<EntidadeAdmin[] | null>(null);
  const [contas, setContas] = useState<{ ativas: number; total: number } | null>(null);
  const [filtro, setFiltro] = useState<(typeof FILTROS)[number]>('pendente_revisao');
  const [aberta, setAberta] = useState<string | null>(null);
  const [erro, setErro] = useState('');

  const carregar = () => chamar<{ entidades: EntidadeAdmin[]; contas: { ativas: number; total: number } }>('admin_listar')
    .then((r) => { setLista(r.entidades); setContas(r.contas); }).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, []);

  const [sincronizando, setSincronizando] = useState(false);
  const [resumoSinc, setResumoSinc] = useState('');
  async function sincronizar() {
    setSincronizando(true); setResumoSinc(''); setErro('');
    try {
      const r = await chamar<{ contas: Record<string, number> }>('admin_sincronizar');
      const t = Object.entries(r.contas || {}).map(([k, v]) => `${v} ${k}`).join(', ');
      setResumoSinc(`Contas conferidas com o DGP-Comando: ${t || 'nada a fazer'}.`);
      await carregar();
    } catch (e) { setErro((e as Error).message); } finally { setSincronizando(false); }
  }

  const contagem = useMemo(() => (lista ?? []).reduce<Record<string, number>>((a, e) => ({ ...a, [e.status]: (a[e.status] ?? 0) + 1 }), {}), [lista]);
  const visiveis = (lista ?? []).filter((e) => filtro === 'todas' || (filtro === 'homologacao' ? naPauta(e) : filtro === 'documentos' ? faltaDoc(e) : e.status === filtro));

  if (!lista) return <section className="cartao"><p className="nota">{erro || 'Carregando as entidades…'}</p></section>;
  return (
    <section className="cartao">
      <h2>Painel da DEPLAN</h2>
      <p className="nota">{lista.length} entidade(s) cadastradas · {contas?.ativas ?? 0} pessoa(s) com acesso ao DGP-Comando pela Rede.{' '}
        <button type="button" className="link" disabled={sincronizando} onClick={sincronizar}>
          {sincronizando ? 'Sincronizando…' : 'Sincronizar contas'}</button></p>
      {resumoSinc && <div className="resultado-ok" role="status">{resumoSinc}</div>}
      <div className="filtros" role="tablist">
        {FILTROS.map((f) => (
          <button key={f} type="button" role="tab" aria-selected={filtro === f} className={filtro === f ? 'ativo' : ''} onClick={() => setFiltro(f)}>
            {f === 'todas' ? `Todas (${lista.length})` : f === 'homologacao' ? `Aguardando homologação (${lista.filter(naPauta).length})`
              : f === 'documentos' ? `Documentação incompleta (${lista.filter(faltaDoc).length})`
              : `${ROTULO_STATUS[f]} (${contagem[f] ?? 0})`}
          </button>
        ))}
      </div>
      {erro && <div className="erro-msg">{erro}</div>}
      {visiveis.length === 0 && <p className="nota">Nenhuma entidade neste filtro.</p>}
      {visiveis.map((e) => (
        <div key={e.cnpj} className="linha-entidade coluna">
          <div className="linha-topo">
            <div>
              <strong>{e.nome_fantasia || e.razao_social}</strong> <span className={`selo ${corSelo(e.status)}`}>{ROTULO_STATUS[e.status]}</span>
              <div className="nota">{cnpjFmt(e.cnpj)} · {e.tipo_entidade} · {e.municipio}/{e.uf} · {e.equipe_total} técnico(s) ·
                {' '}{e.municipios_total} município(s) · {e.anexos_total} anexo(s) · atualizado em {data(e.atualizado_em)}</div>
              {e.status !== 'rascunho' && e.docs_faltando.length > 0 && (
                <div className="nota aviso">Documentos a solicitar: {e.docs_faltando.join('; ')}</div>)}
              {e.parecer_resultado
                ? <div className="nota">Parecer parcial: <span className={`selo ${corResultado(e.parecer_resultado)}`}>{ROTULO_RESULTADO[e.parecer_resultado]}</span>
                    {' '}em {data(e.parecer_em)}{e.parecer_desatualizado ? ' · desatualizado (o cadastro mudou depois)' : ''}</div>
                : e.status === 'pendente_revisao' && <div className="nota">Parecer parcial: ainda não emitido</div>}
              {e.decidido_em && <div className="nota">Decisão em {data(e.decidido_em)} ({e.decidido_por}){e.decisao_obs ? `: ${e.decisao_obs}` : ''}</div>}
            </div>
            <button type="button" className="botao-pequeno" onClick={() => setAberta(aberta === e.cnpj ? null : e.cnpj)}>
              {aberta === e.cnpj ? 'Fechar' : 'Analisar'}
            </button>
          </div>
          {aberta === e.cnpj && <Detalhe ent={e} aoDecidir={carregar} />}
        </div>
      ))}
    </section>
  );
}

type Cadastro = Record<string, unknown> & {
  area_atuacao: { municipio: string }[]; anexos: { tipo_documento: string; nome_arquivo: string; drive_file_id: string }[];
  telefones: { ddd: string; numero: string }[];
};

function Detalhe({ ent, aoDecidir }: { ent: EntidadeAdmin; aoDecidir: () => void }) {
  const [cad, setCad] = useState<Cadastro | null>(null);
  const [parecer, setParecer] = useState<EstadoParecer | null>(null);
  const [obs, setObs] = useState('');
  const [email, setEmail] = useState<EmailPronto | null>(null);
  const [msg, setMsg] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    chamar<EstadoParecer & { cadastro: Cadastro }>('admin_detalhe', { cnpj: ent.cnpj }).then((r) => { setCad(r.cadastro); setParecer(r); }).catch((e) => setErro(e.message));
    if (ent.status === 'aprovado') chamar<{ email: EmailPronto }>('admin_email', { cnpj: ent.cnpj }).then((r) => setEmail(r.email)).catch(() => {});
  }, [ent.cnpj, ent.status]);

  async function decidir(status: string) {
    if (status === 'rejeitado' && !obs.trim()) { setErro('Informe o motivo da rejeição em "Observação".'); return; }
    setErro(''); setMsg(''); setEnviando(true);
    try {
      const r = await chamar<{ contas: Record<string, number>; email: EmailPronto | null }>('admin_decidir', { cnpj: ent.cnpj, status, obs });
      const c = Object.entries(r.contas || {}).map(([k, v]) => `${v} ${k}`).join(', ');
      setMsg(`Entidade marcada como ${ROTULO_STATUS[status].toLowerCase()}.${c ? ` Contas: ${c}.` : ''}`);
      setEmail(r.email);
      aoDecidir();
    } catch (e) { setErro((e as Error).message); } finally { setEnviando(false); }
  }

  if (!cad) return <p className="nota">{erro || 'Carregando o cadastro…'}</p>;
  const v = (k: string) => String(cad[k] ?? '');
  return (
    <div className="detalhe">
      <dl className="dados">
        <dt>Razão social</dt><dd>{v('razao_social')}</dd>
        <dt>Endereço</dt><dd>{v('logradouro')}, {v('numero')} {v('complemento')} · {v('bairro')} · {v('municipio')}/{v('uf')} · CEP {v('cep')}</dd>
        <dt>Constituição</dt><dd>{v('data_constituicao')} · IE {v('inscricao_estadual')}</dd>
        <dt>Contato</dt><dd>{v('email')} {v('site') && `· ${v('site')}`} · {cad.telefones.map((t) => `(${t.ddd}) ${t.numero}`).join(', ')}</dd>
        <dt>Responsável</dt><dd>{v('responsavel_nome')} · {v('responsavel_telefone')}</dd>
        {v('contato2_nome') && <><dt>Segundo contato</dt><dd>{v('contato2_nome')}</dd></>}
        <dt>Área de atuação</dt><dd>{cad.area_atuacao.map((a) => a.municipio).join(', ') || 'não informada'}</dd>
        <dt>Anexos (Drive)</dt>
        <dd>{cad.anexos.length ? cad.anexos.map((a) => (
          <a key={a.drive_file_id} href={`https://drive.google.com/file/d/${a.drive_file_id}/view`} target="_blank" rel="noopener" className="anexo">{a.tipo_documento}</a>
        )) : 'nenhum'}</dd>
      </dl>

      <EquipeAcessos cnpj={ent.cnpj} nome={ent.nome_fantasia || ent.razao_social} />

      {parecer?.email_pendencias && ent.status === 'pendente_revisao' && (
        <CaixaEmail email={parecer.email_pendencias} titulo="E-mail de solicitação dos documentos pendentes (envie antes da reunião de homologação)" />)}

      {ent.status !== 'rascunho' && parecer && <ParecerDocumental cnpj={ent.cnpj} inicial={parecer} aoEmitir={aoDecidir} />}

      {ent.status !== 'rascunho' && (
        <div className="decisao">
          <h4>Homologação</h4>
          <p className="nota">A homologação da adesão cabe à Seab em conjunto com o Cedraf (Res. SEAB nº 47/2026, Anexo I, item 6).
            Registre a decisão depois da reunião e anote na observação a reunião e a ata.</p>
          {ent.status === 'pendente_revisao' && (!ent.parecer_resultado || ent.parecer_desatualizado) && (
            <p className="aviso-caixa">{ent.parecer_resultado ? 'O parecer parcial está desatualizado: o cadastro mudou depois dele.' : 'Ainda não há parecer parcial emitido para este cadastro.'}</p>)}
          <label className="campo">Observação: reunião, ata e motivo (obrigatória para rejeitar; o responsável não vê)
            <textarea value={obs} onChange={(e) => setObs(e.target.value)} rows={2} maxLength={1000} />
          </label>
          <div className="botoes">
            {ent.status !== 'aprovado' && <button type="button" className="botao" disabled={enviando} onClick={() => decidir('aprovado')}>Aprovar e liberar acessos</button>}
            {ent.status !== 'rejeitado' && <button type="button" className="botao secundario" disabled={enviando} onClick={() => decidir('rejeitado')}>Rejeitar</button>}
            {ent.status !== 'pendente_revisao' && <button type="button" className="botao secundario" disabled={enviando} onClick={() => decidir('pendente_revisao')}>Voltar para análise</button>}
          </div>
          {ent.status === 'aprovado' || email ? null : <p className="nota">Ao aprovar, as contas do responsável e da equipe são criadas no DGP-Comando como usuário externo e o e-mail de boas-vindas aparece aqui para copiar.</p>}
        </div>
      )}
      {msg && <div className="resultado-ok" role="status">{msg}</div>}
      {erro && <div className="erro-msg" role="alert">{erro}</div>}
      {email && <CaixaEmail email={email} titulo="E-mail de boas-vindas (envie pelo e-mail oficial da Rede)" />}
    </div>
  );
}

function CaixaEmail({ email, titulo }: { email: EmailPronto; titulo: string }) {
  const [copiado, setCopiado] = useState('');
  const copiar = (rotulo: string, t: string) => navigator.clipboard.writeText(t).then(() => setCopiado(rotulo));
  return (
    <div className="email-pronto">
      <h4>{titulo}</h4>
      <div className="email-linha"><span>Para:</span> <code>{email.para}</code> <button type="button" className="botao-pequeno" onClick={() => copiar('para', email.para)}>Copiar</button></div>
      <div className="email-linha"><span>Assunto:</span> <code>{email.assunto}</code> <button type="button" className="botao-pequeno" onClick={() => copiar('assunto', email.assunto)}>Copiar</button></div>
      <textarea readOnly value={email.corpo} rows={16} />
      <div className="botoes">
        <button type="button" className="botao-pequeno" onClick={() => copiar('corpo', email.corpo)}>Copiar texto</button>
        <a className="botao-pequeno" href={`mailto:${encodeURIComponent(email.para)}?subject=${encodeURIComponent(email.assunto)}&body=${encodeURIComponent(email.corpo)}`}>Abrir no programa de e-mail</a>
        {copiado && <span className="nota">Copiado: {copiado}</span>}
      </div>
    </div>
  );
}
