import { useState } from 'react';
import { useForm, FormProvider, useFormContext, useWatch, FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { entidadeSchema, Entidade, EntidadeInput, valoresPadrao } from './schema/entidade';
import { Field } from './components/Field';
import { ListaRepetivel } from './components/ListaRepetivel';
import { UploadAnexos, TipoDocumento } from './components/UploadAnexos';
import { SeletorMunicipio } from './components/SeletorMunicipio';
import { Tutorial, tutorialJaVisto } from './components/Tutorial';
import { formatarCNPJ, limparCNPJ, validarCNPJ } from './lib/cnpj';
import { buscarCEP, formatarCEP } from './lib/cep';
import {
  enviarCadastro, carregarCadastro, AnexoPayload, AnexoEnviado, RespostaCadastro, Acesso, CadastroSalvo
} from './lib/api';

const ROTULOS: Record<string, string> = {
  cnpj: 'CNPJ', razao_social: 'razão social', nome_fantasia: 'nome fantasia',
  inscricao_estadual: 'inscrição estadual', data_constituicao: 'data de constituição',
  logradouro: 'logradouro', numero: 'número', complemento: 'complemento', bairro: 'bairro',
  cep: 'CEP', municipio: 'município', uf: 'UF', tipo_endereco: 'tipo de endereço',
  email: 'e-mail', site: 'site',
  telefones: 'telefones', area_atuacao: 'área de atuação', equipe: 'equipe técnica',
  imoveis: 'imóveis', veiculos: 'veículos',
  eq_informatica: 'equipamentos de informática', eq_rede: 'equipamentos de rede',
  eq_extensionista: 'equipamentos do extensionista',
  responsavel_nome: 'nome do responsável', responsavel_cpf: 'CPF do responsável',
  responsavel_telefone: 'telefone do responsável',
  contato2_nome: 'contato secundário', contato2_cpf: 'CPF do contato secundário',
  tipo_entidade: 'tipo de entidade', consentimento_lgpd: 'consentimento LGPD'
};

function listarCamposComErro(errs: Record<string, unknown>): string[] {
  return Object.keys(errs).map((k) => ROTULOS[k] || k);
}

const TIPOS_ANEXO: TipoDocumento[] = [
  { chave: 'cnpj', rotulo: 'Comprovante de inscrição no CNPJ', obrigatorio: true },
  { chave: 'estatuto', rotulo: 'Estatuto ou contrato social', obrigatorio: true },
  { chave: 'ata_eleicao', rotulo: 'Ata da última eleição/posse da diretoria', obrigatorio: true },
  { chave: 'comprovante_endereco', rotulo: 'Comprovante de endereço da sede', obrigatorio: true },
  { chave: 'equipe_tecnica', rotulo: 'Documentos da equipe técnica (CPF / registro profissional)', obrigatorio: true },
  { chave: 'relacao_associados', rotulo: 'Relação de associados (quando aplicável)', obrigatorio: false },
  // Res. SEAB nº 47/2026, Anexo V (itens 2 a 4). O requerimento (item 1) é o próprio envio deste formulário.
  // Manter em sincronia com TIPOS_ANEXO_FORMULARIO e ANEXOS_OBRIGATORIOS em supabase/functions/rede/nucleo.js.
  { chave: 'carta_intencoes', rotulo: 'Carta de apresentação e intenções (quem é a entidade, onde atua com ATER e como pretende participar da Rede)', obrigatorio: true },
  { chave: 'doc_responsavel', rotulo: 'RG e CPF do responsável pela entidade', obrigatorio: true },
  { chave: 'doc_representantes', rotulo: 'RG, CPF e comprovante de formação dos representantes da entidade na Rede (titular e suplente), num único arquivo', obrigatorio: true }
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Converte o que o servidor devolve (texto) para os valores do formulário. */
function cadastroParaFormulario(c: CadastroSalvo): EntidadeInput {
  const { anexos_enviados: _ignorado, ...campos } = c;
  const lista = (k: string) => (Array.isArray(campos[k]) ? campos[k] as unknown[] : []);
  const telefones = lista('telefones');
  return {
    ...(valoresPadrao as EntidadeInput),
    ...(campos as Partial<EntidadeInput>),
    cnpj: formatarCNPJ(String(campos.cnpj || '')),
    cep: formatarCEP(String(campos.cep || '')),
    telefones: (telefones.length ? telefones : valoresPadrao.telefones) as EntidadeInput['telefones'],
    consentimento_lgpd: false as unknown as true,
    website_url: ''
  };
}

const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];

export function App() {
  const metodos = useForm<EntidadeInput, unknown, Entidade>({
    resolver: zodResolver(entidadeSchema),
    defaultValues: valoresPadrao as EntidadeInput,
    mode: 'onBlur'
  });
  const [anexos, setAnexos] = useState<AnexoPayload[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<RespostaCadastro | null>(null);
  // Preenchido depois de carregar ou salvar um rascunho: autoriza a atualização.
  const [acesso, setAcesso] = useState<Acesso | null>(null);
  const [anexosServidor, setAnexosServidor] = useState<AnexoEnviado[]>([]);
  // Remonta o upload ao trocar de cadastro, limpando arquivos já selecionados.
  const [chaveUpload, setChaveUpload] = useState(0);
  const [tutorialAberto, setTutorialAberto] = useState(() => !tutorialJaVisto());

  async function salvar(dados: Partial<Entidade>, parcial: boolean) {
    setEnviando(true);
    setResultado(null);
    try {
      const r = await enviarCadastro({
        ...dados,
        cnpj: limparCNPJ(dados.cnpj || ''),
        cep: (dados.cep || '').replace(/\D/g, '')
      }, anexos, { parcial, acesso });
      setResultado(r);
      if (!r.ok) return;
      if (parcial) {
        setAcesso({ protocolo: r.protocolo || '', email: dados.email || '' });
        setAnexosServidor(r.anexos_enviados || []);
        // Arquivos já gravados não devem subir de novo no próximo salvamento.
        setChaveUpload((n) => n + 1);
      } else {
        metodos.reset(valoresPadrao as EntidadeInput);
        setAcesso(null);
        setAnexosServidor([]);
        setChaveUpload((n) => n + 1);
      }
    } catch (e) {
      setResultado({ ok: false, erro: (e as Error).message });
    } finally {
      setEnviando(false);
    }
  }

  /** Rascunho: só CNPJ, e-mail e LGPD são exigidos; o resto pode ficar em branco. */
  function aoSalvarRascunho() {
    const v = metodos.getValues();
    metodos.clearErrors();
    const faltas: string[] = [];
    if (!validarCNPJ(v.cnpj || '')) {
      metodos.setError('cnpj', { message: 'informe um CNPJ válido para salvar' });
      faltas.push('CNPJ');
    }
    if (!EMAIL_RE.test(v.email || '')) {
      metodos.setError('email', { message: 'informe o e-mail institucional para salvar' });
      faltas.push('e-mail');
    }
    if (!v.consentimento_lgpd) {
      metodos.setError('consentimento_lgpd', { message: 'é necessário aceitar o termo LGPD' });
      faltas.push('consentimento LGPD');
    }
    if (faltas.length) {
      setResultado({ ok: false, erro: `Para salvar o rascunho preencha: ${faltas.join(', ')}.` });
      return;
    }
    salvar(v as Partial<Entidade>, true);
  }

  function aoCarregar(c: CadastroSalvo, novoAcesso: Acesso) {
    metodos.reset(cadastroParaFormulario(c));
    setAcesso(novoAcesso);
    setAnexosServidor(c.anexos_enviados || []);
    setChaveUpload((n) => n + 1);
    setResultado(null);
  }

  async function aoEnviar(dados: Entidade) {
    const obrigatorios = TIPOS_ANEXO.filter((t) => t.obrigatorio).map((t) => t.chave);
    const entreguesObrigatorios = obrigatorios.every(
      (k) => anexos.some((a) => a.tipo_documento === k) ||
             anexosServidor.some((a) => a.tipo_documento === k)
    );
    if (!entreguesObrigatorios) {
      setResultado({ ok: false, erro: 'envie todos os documentos obrigatórios' });
      return;
    }
    await salvar(dados, false);
  }

  function aoErroValidacao(errs: FieldErrors<EntidadeInput>) {
    const campos = listarCamposComErro(errs);
    setResultado({
      ok: false,
      erro: campos.length
        ? `Há ${campos.length} campo(s) inválido(s): ${campos.join(', ')}.`
        : 'Há campos inválidos. Revise o formulário.',
      campos
    });
  }

  return (
    <FormProvider {...metodos}>
      <nav className="barra-rede" aria-label="Navegação da Rede de ATER">
        <div className="barra-rede-inner">
          <span className="barra-rede-marca"><img src="../identidades/marcas/ater-folha-branco.png" alt="Rede Paranaense de ATER" width="103" height="44" /></span>
          <div className="barra-rede-links">
            <a href="../">Início</a>
            <a href="../form/" className="ativo" aria-current="page">Formulário de adesão</a>
            <a href="../painel/">Painel</a>
            <a href="../legislacao.html">Legislação</a>
            <a href="../acesso/">Acesso</a>
          </div>
        </div>
      </nav>
      <header className="cabecalho">
        <div className="cabecalho-inner">
          <div className="marca">
            <span className="marca-kicker">Rede Paranaense de Assistência Técnica e Extensão Rural</span>
            <span className="marca-titulo">Cadastro de Entidades</span>
          </div>
          <a className="acao-painel" href="../painel/">Ver o painel</a>
        </div>
      </header>
      <main className="container">
        <header className="pagina-cabecalho">
          <p className="kicker">Formulário de adesão</p>
          <h1>Adesão à Rede Paranaense de ATER</h1>
          <p>
            Preencha os dados da entidade prestadora de ATER e anexe a documentação
            institucional. <strong>O envio deste formulário é o requerimento de adesão da
            entidade à Rede</strong>, dirigido à Seab e ao Cedraf (Resolução SEAB nº 47/2026,
            Anexo IV); não é preciso enviar o requerimento em papel. A adesão é homologada
            depois, em reunião da Seab com o Cedraf. Os campos marcados com * são obrigatórios para o envio final.
            Se não tiver tudo agora, use <strong>Salvar rascunho</strong>: você recebe um
            protocolo e, com ele e o e-mail institucional, continua o preenchimento depois.
          </p>
          <button type="button" className="secundario" onClick={() => setTutorialAberto(true)}>
            Como funciona
          </button>
        </header>

        <Tutorial aberto={tutorialAberto} aoFechar={() => setTutorialAberto(false)} />

        <ContinuarCadastro acesso={acesso} aoCarregar={aoCarregar} />

        <AvisoLGPD />

        {resultado?.ok && (
          <div className="resultado-ok">
            <strong>{resultado.parcial ? 'Rascunho salvo!' : 'Cadastro recebido!'}</strong>
            <div>Protocolo: <code>{resultado.protocolo}</code></div>
            <div>{resultado.mensagem}</div>
            {resultado.parcial && (
              <div>Anote o protocolo: ele não é enviado por e-mail.</div>
            )}
          </div>
        )}
        {resultado && !resultado.ok && (
          <div className="resultado-erro">
            <strong>Não foi possível enviar.</strong>
            <div>{resultado.erro}</div>
            {resultado.campos && <div>Campos: {resultado.campos.join(', ')}</div>}
          </div>
        )}

        <form onSubmit={metodos.handleSubmit(aoEnviar, aoErroValidacao)} noValidate>
          {/* Honeypot — usuários reais não veem este campo */}
          <input
            type="text" tabIndex={-1} autoComplete="off"
            className="honeypot"
            {...metodos.register('website_url')}
          />

          <PessoaJuridica cnpjTravado={Boolean(acesso)} />
          <Endereco />
          <Contatos />
          <Telefones />
          <AreaAtuacao />
          <EquipeTecnica />
          <Infraestrutura />

          <section className="cartao">
            <h2>Documentos (anexos)</h2>
            <p className="dica">
              Os documentos seguem o check-list de adesão de entidades da Resolução SEAB nº 47/2026
              (Anexo V). Já enviou o cadastro antes? Carregue-o em &quot;Continuar cadastro&quot; e anexe só
              o que falta: os dados e os documentos já enviados continuam valendo.
            </p>
            <UploadAnexos
              key={chaveUpload} tipos={TIPOS_ANEXO}
              onChange={setAnexos} enviados={anexosServidor}
            />
          </section>

          <div className="barra-acoes">
            <button type="button" className="secundario" disabled={enviando} onClick={aoSalvarRascunho}>
              {enviando ? 'Salvando...' : 'Salvar rascunho'}
            </button>
            <button type="submit" disabled={enviando}>
              {enviando ? 'Enviando...' : 'Enviar cadastro'}
            </button>
          </div>
        </form>
      </main>
      <footer className="rodape-form">
        Dúvidas sobre o cadastro: <a href="mailto:redeaterpr@seab.pr.gov.br">redeaterpr@seab.pr.gov.br</a>
      </footer>
    </FormProvider>
  );
}

function ContinuarCadastro({ acesso, aoCarregar }: {
  acesso: Acesso | null;
  aoCarregar: (c: CadastroSalvo, a: Acesso) => void;
}) {
  // A área de acesso (/acesso/) deixa protocolo e e-mail aqui para o responsável só clicar em carregar.
  const [vindoDaArea] = useState<Partial<Acesso>>(() => {
    try {
      const v = JSON.parse(sessionStorage.getItem('rede:editar') || '{}') as Partial<Acesso>;
      sessionStorage.removeItem('rede:editar');
      return v;
    } catch { return {}; }
  });
  const [protocolo, setProtocolo] = useState(vindoDaArea.protocolo || '');
  const [email, setEmail] = useState(vindoDaArea.email || '');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');

  if (acesso) {
    return (
      <div className="resultado-ok">
        Editando o cadastro do protocolo <code>{acesso.protocolo}</code>.
        As alterações só ficam gravadas ao salvar o rascunho ou enviar.
      </div>
    );
  }

  async function carregar() {
    const a = { protocolo: protocolo.trim().toUpperCase(), email: email.trim() };
    if (!a.protocolo || !a.email) { setErro('informe o protocolo e o e-mail'); return; }
    setCarregando(true);
    setErro('');
    try {
      const r = await carregarCadastro(a);
      if (r.ok && r.cadastro) aoCarregar(r.cadastro, a);
      else setErro(r.erro || 'não foi possível carregar o cadastro');
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setCarregando(false);
    }
  }

  return (
    <section className="cartao">
      <h2>Continuar um cadastro</h2>
      <p className="dica">
        Já salvou um rascunho ou enviou o cadastro? Informe o protocolo e o e-mail
        institucional usados no envio para carregar e atualizar os dados.
      </p>
      <div className="grid">
        <Field label="Protocolo">
          <input value={protocolo} onChange={(e) => setProtocolo(e.target.value)} placeholder="ATER-..." />
        </Field>
        <Field label="E-mail institucional">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
      </div>
      {erro && <div className="erro-msg">{erro}</div>}
      <div className="barra-acoes">
        <button type="button" className="secundario" disabled={carregando} onClick={carregar}>
          {carregando ? 'Carregando...' : 'Carregar cadastro'}
        </button>
      </div>
    </section>
  );
}

function AvisoLGPD() {
  const { register, formState: { errors } } = useFormContext<Entidade>();
  return (
    <div className="aviso-lgpd">
      <strong>Aviso de privacidade (LGPD)</strong>
      <p style={{ margin: '8px 0' }}>
        Os dados informados serão utilizados exclusivamente para a gestão da
        Rede Paranaense de Assistência Técnica e Extensão Rural, no âmbito da
        Política Estadual de ATER (Lei Estadual nº 17.447/2012) e da Política
        Nacional de ATER (Lei nº 12.188/2010), em conformidade com a LGPD (Lei
        nº 13.709/2018). Os dados de contato da entidade (razão social, nome
        fantasia, município, tipo de entidade e canais de contato institucionais)
        serão exibidos publicamente no site da Rede para fins de consulta. CPFs e
        e-mails individuais não são exibidos no painel público. Depois que a
        entidade for aprovada pelo IDR-Paraná, o CPF e o nome do responsável e de
        cada técnico informado são usados para criar o acesso de cada um à área
        da Rede e, como usuário externo, ao DGP-Comando (somente dados públicos);
        quem sair da equipe perde esse acesso. Para exercer
        direitos de acesso, correção ou eliminação, contate a coordenação da rede
        pelo canal institucional informado no momento do cadastro.
      </p>
      <label>
        <input type="checkbox" {...register('consentimento_lgpd')} />
        <span>
          Li, compreendi e concordo com o tratamento dos dados informados,
          inclusive a criação dos acessos da equipe técnica após a aprovação, e
          autorizo a exibição dos dados de contato da entidade no site da Rede
          para consulta pública. Declaro que informei os técnicos listados sobre
          esse uso dos seus dados.
        </span>
      </label>
      {errors.consentimento_lgpd && <div className="erro-msg">{errors.consentimento_lgpd.message as string}</div>}
    </div>
  );
}

function PessoaJuridica({ cnpjTravado }: { cnpjTravado: boolean }) {
  const { register, setValue, formState: { errors } } = useFormContext<Entidade>();
  return (
    <section className="cartao">
      <h2>1. Pessoa Jurídica</h2>
      <div className="grid">
        <Field label="CNPJ" obrigatorio erro={errors.cnpj?.message}>
          <input
            inputMode="numeric"
            placeholder="00.000.000/0000-00"
            readOnly={cnpjTravado}
            title={cnpjTravado ? 'O CNPJ identifica o cadastro e não pode ser alterado' : undefined}
            {...register('cnpj', {
              onChange: (e) => setValue('cnpj', formatarCNPJ(e.target.value))
            })}
          />
        </Field>
        <Field label="Inscrição Estadual" erro={errors.inscricao_estadual?.message}>
          <input {...register('inscricao_estadual')} />
        </Field>
        <Field label="Tipo de entidade" obrigatorio erro={errors.tipo_entidade?.message}>
          <select {...register('tipo_entidade')}>
            <option value="">Selecione...</option>
            {['Pública estadual','Pública municipal','Pública federal','Cooperativa','Associação','Sindicato','ONG','Empresa privada','Outra']
              .map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Data de constituição" obrigatorio erro={errors.data_constituicao?.message}>
          <input type="date" {...register('data_constituicao')} />
        </Field>
        <Field label="Razão social" obrigatorio erro={errors.razao_social?.message}>
          <input {...register('razao_social')} />
        </Field>
        <Field label="Nome fantasia" obrigatorio erro={errors.nome_fantasia?.message}>
          <input {...register('nome_fantasia')} />
        </Field>
      </div>
    </section>
  );
}

function Endereco() {
  const { register, setValue, formState: { errors } } = useFormContext<Entidade>();
  const cep = useWatch<Entidade, 'cep'>({ name: 'cep' });

  async function aoTrocarCEP(v: string) {
    const fmt = formatarCEP(v);
    setValue('cep', fmt);
    const limpo = fmt.replace(/\D/g, '');
    if (limpo.length === 8) {
      const e = await buscarCEP(limpo);
      if (e) {
        setValue('logradouro', e.logradouro);
        setValue('bairro', e.bairro);
        setValue('municipio', e.municipio);
        setValue('uf', e.uf);
      }
    }
  }

  return (
    <section className="cartao">
      <h2>2. Endereço</h2>
      <div className="grid">
        <Field label="CEP" obrigatorio erro={errors.cep?.message}>
          <input
            inputMode="numeric"
            placeholder="00000-000"
            value={cep || ''}
            onChange={(e) => aoTrocarCEP(e.target.value)}
          />
        </Field>
        <Field label="Logradouro" obrigatorio erro={errors.logradouro?.message}>
          <input {...register('logradouro')} />
        </Field>
        <Field label="Número" obrigatorio erro={errors.numero?.message}>
          <input {...register('numero')} />
        </Field>
        <Field label="Complemento" erro={errors.complemento?.message}>
          <input {...register('complemento')} />
        </Field>
        <Field label="Bairro" obrigatorio erro={errors.bairro?.message}>
          <input {...register('bairro')} />
        </Field>
        <Field label="Município" obrigatorio erro={errors.municipio?.message}>
          <input {...register('municipio')} />
        </Field>
        <Field label="UF" obrigatorio erro={errors.uf?.message}>
          <select {...register('uf')}>
            <option value="">--</option>
            {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </Field>
        <Field label="Tipo de endereço" erro={errors.tipo_endereco?.message}>
          <select {...register('tipo_endereco')}>
            <option value="Comercial">Comercial</option>
            <option value="Particular">Particular</option>
          </select>
        </Field>
      </div>
    </section>
  );
}

function Contatos() {
  const { register, formState: { errors } } = useFormContext<Entidade>();
  return (
    <section className="cartao">
      <h2>3. Contatos</h2>
      <div className="grid">
        <Field label="E-mail institucional" obrigatorio erro={errors.email?.message}>
          <input type="email" {...register('email')} />
        </Field>
        <Field label="Site" erro={errors.site?.message}>
          <input {...register('site')} placeholder="https://..." />
        </Field>
        <Field label="Responsável — nome" obrigatorio erro={errors.responsavel_nome?.message}>
          <input {...register('responsavel_nome')} />
        </Field>
        <Field label="Responsável — CPF" obrigatorio erro={errors.responsavel_cpf?.message}>
          <input {...register('responsavel_cpf')} />
        </Field>
        <Field label="Responsável — telefone" erro={errors.responsavel_telefone?.message}>
          <input {...register('responsavel_telefone')} />
        </Field>
        <Field label="Contato secundário — nome" erro={errors.contato2_nome?.message}>
          <input {...register('contato2_nome')} />
        </Field>
        <Field label="Contato secundário — CPF" erro={errors.contato2_cpf?.message}>
          <input {...register('contato2_cpf')} />
        </Field>
      </div>
    </section>
  );
}

function Telefones() {
  const { control, register, formState: { errors } } = useFormContext<Entidade>();
  return (
    <section className="cartao">
      <h2>4. Telefones</h2>
      <ListaRepetivel
        control={control} name="telefones"
        titulo="Telefones"
        textoAdicionar="+ Adicionar telefone"
        itemPadrao={{ tipo: 'Fixo', codigo: '', ddd: '', numero: '', ramal: '' }}
        renderItem={(i) => (
          <div className="grid">
            <Field label="Tipo" erro={errors.telefones?.[i]?.tipo?.message}>
              <select {...register(`telefones.${i}.tipo` as const)}>
                <option>Fixo</option><option>Celular</option><option>Fax</option>
              </select>
            </Field>
            <Field label="DDD" erro={errors.telefones?.[i]?.ddd?.message}>
              <input inputMode="numeric" maxLength={2} {...register(`telefones.${i}.ddd` as const)} />
            </Field>
            <Field label="Número" erro={errors.telefones?.[i]?.numero?.message}>
              <input inputMode="numeric" {...register(`telefones.${i}.numero` as const)} />
            </Field>
            <Field label="Ramal" erro={errors.telefones?.[i]?.ramal?.message}>
              <input {...register(`telefones.${i}.ramal` as const)} />
            </Field>
          </div>
        )}
      />
    </section>
  );
}

function AreaAtuacao() {
  const { control, watch, setValue, formState: { errors } } = useFormContext<Entidade>();
  const itens = watch('area_atuacao');
  return (
    <section className="cartao">
      <h2>5. Área geográfica de atuação</h2>
      <p className="dica">
        Selecione os municípios paranaenses atendidos. O código IBGE é preenchido
        automaticamente ao escolher um nome da lista.
      </p>
      <ListaRepetivel
        control={control} name="area_atuacao"
        titulo="Municípios atendidos"
        textoAdicionar="+ Adicionar município"
        itemPadrao={{ codigo_ibge: '', municipio: '', uf: 'PR' }}
        renderItem={(i) => (
          <div className="grid">
            <Field label="Município" obrigatorio erro={errors.area_atuacao?.[i]?.municipio?.message}>
              <SeletorMunicipio
                valorNome={itens?.[i]?.municipio || ''}
                aoEscolher={(nome, codigo) => {
                  setValue(`area_atuacao.${i}.municipio`, nome, { shouldValidate: true });
                  setValue(`area_atuacao.${i}.codigo_ibge`, codigo, { shouldValidate: true });
                  setValue(`area_atuacao.${i}.uf`, 'PR');
                }}
              />
            </Field>
            <Field label="Código IBGE" erro={errors.area_atuacao?.[i]?.codigo_ibge?.message}>
              <input value={itens?.[i]?.codigo_ibge || ''} readOnly tabIndex={-1} />
            </Field>
          </div>
        )}
      />
    </section>
  );
}

function EquipeTecnica() {
  const { control, register, formState: { errors } } = useFormContext<Entidade>();
  return (
    <section className="cartao">
      <h2>6. Equipe técnica</h2>
      <ListaRepetivel
        control={control} name="equipe"
        titulo="Técnicos"
        textoAdicionar="+ Adicionar técnico"
        itemPadrao={{ nome: '', cpf: '', formacao: '', registro_profissional: '', vinculo: 'CLT' }}
        renderItem={(i) => (
          <div className="grid">
            <Field label="Nome" obrigatorio erro={errors.equipe?.[i]?.nome?.message}>
              <input {...register(`equipe.${i}.nome` as const)} />
            </Field>
            <Field label="CPF" obrigatorio erro={errors.equipe?.[i]?.cpf?.message}>
              <input {...register(`equipe.${i}.cpf` as const)} />
            </Field>
            <Field label="Formação" obrigatorio erro={errors.equipe?.[i]?.formacao?.message}>
              <input {...register(`equipe.${i}.formacao` as const)} />
            </Field>
            <Field label="Registro profissional" erro={errors.equipe?.[i]?.registro_profissional?.message}>
              <input {...register(`equipe.${i}.registro_profissional` as const)} />
            </Field>
            <Field label="Vínculo" erro={errors.equipe?.[i]?.vinculo?.message}>
              <select {...register(`equipe.${i}.vinculo` as const)}>
                <option>CLT</option><option>Estatutário</option><option>Contrato</option>
                <option>Voluntário</option><option>Outro</option>
              </select>
            </Field>
          </div>
        )}
      />
    </section>
  );
}

function Infraestrutura() {
  const { control, register, watch, setValue, formState: { errors } } = useFormContext<Entidade>();
  const imoveis = watch('imoveis');

  const equipamentoLista = (
    nome: 'veiculos' | 'eq_informatica' | 'eq_rede' | 'eq_extensionista',
    titulo: string
  ) => (
    <ListaRepetivel
      control={control} name={nome}
      titulo={titulo}
      textoAdicionar={`+ Adicionar item em ${titulo.toLowerCase()}`}
      itemPadrao={{ tipo: '', ano: new Date().getFullYear(), quantidade: 1 }}
      renderItem={(i) => (
        <div className="grid">
          <Field label="Tipo" erro={errors[nome]?.[i]?.tipo?.message}>
            <input {...register(`${nome}.${i}.tipo` as const)} />
          </Field>
          <Field label="Ano" erro={errors[nome]?.[i]?.ano?.message}>
            <input type="number" {...register(`${nome}.${i}.ano` as const, { valueAsNumber: true })} />
          </Field>
          <Field label="Quantidade" erro={errors[nome]?.[i]?.quantidade?.message}>
            <input type="number" {...register(`${nome}.${i}.quantidade` as const, { valueAsNumber: true })} />
          </Field>
        </div>
      )}
    />
  );

  return (
    <section className="cartao">
      <h2>7. Infraestrutura</h2>

      <ListaRepetivel
        control={control} name="imoveis"
        titulo="Imóveis"
        textoAdicionar="+ Adicionar imóvel"
        itemPadrao={{ tipo: 'Sede', condicao_uso: 'Próprio', codigo_ibge: '', municipio: '', uf: 'PR' }}
        renderItem={(i) => (
          <div className="grid">
            <Field label="Tipo">
              <select {...register(`imoveis.${i}.tipo` as const)}>
                <option>Sede</option><option>Escritório</option><option>Galpão</option>
                <option>Campo experimental</option><option>Outro</option>
              </select>
            </Field>
            <Field label="Condição de uso">
              <select {...register(`imoveis.${i}.condicao_uso` as const)}>
                <option>Próprio</option><option>Alugado</option><option>Cedido</option>
                <option>Comodato</option><option>Outro</option>
              </select>
            </Field>
            <Field label="Município">
              <SeletorMunicipio
                valorNome={imoveis?.[i]?.municipio || ''}
                aoEscolher={(nome, codigo) => {
                  setValue(`imoveis.${i}.municipio`, nome, { shouldValidate: true });
                  setValue(`imoveis.${i}.codigo_ibge`, codigo, { shouldValidate: true });
                  setValue(`imoveis.${i}.uf`, 'PR');
                }}
              />
            </Field>
            <Field label="Código IBGE">
              <input value={imoveis?.[i]?.codigo_ibge || ''} readOnly tabIndex={-1} />
            </Field>
          </div>
        )}
      />
      <hr className="separador" />
      {equipamentoLista('veiculos', 'Veículos')}
      <hr className="separador" />
      {equipamentoLista('eq_informatica', 'Equipamentos de Informática')}
      <hr className="separador" />
      {equipamentoLista('eq_rede', 'Equipamentos de Comunicação (rede)')}
      <hr className="separador" />
      {equipamentoLista('eq_extensionista', 'Equipamentos do extensionista')}
    </section>
  );
}
