import { useState } from 'react';
import { ROTULO_STATUS, type EntidadeGestor, type Eu } from '../lib/api';
import { EquipeAcessos } from './Equipe';

export const LINKS = [
  { nome: 'DGP-Comando', desc: 'Sala de situação (entre com o CPF e a mesma senha)', url: 'https://dgp-comando.github.io' },
  { nome: 'Datageo Paraná', desc: 'Plataforma pública de dados do rural paranaense', url: 'https://datageoparana.github.io' },
  { nome: 'Painel da Rede de ATER', desc: 'Entidades, infraestrutura e diagnóstico estadual', url: '../painel/' },
  { nome: 'Programa Água Segura', desc: 'Mapa interativo', url: 'https://aguasegura.github.io/mapainterativo/' },
  { nome: 'Balanço Social IDR-Paraná 2025', desc: 'Prestação de contas', url: 'https://balanco-social-idrparana.github.io/' },
  { nome: 'Portal do Planejamento', desc: 'Relatórios situacionais do IDR-Paraná', url: 'https://planejamento-idrparana.github.io' },
];

export function Ecossistema() {
  return (
    <section className="cartao">
      <h2>Sistemas do ecossistema</h2>
      <div className="grade-links">
        {LINKS.map((l) => (
          <a key={l.url} className="card-link" href={l.url} target="_blank" rel="noopener">
            <strong>{l.nome} →</strong><span>{l.desc}</span>
          </a>
        ))}
      </div>
    </section>
  );
}

function editarCadastro(e: EntidadeGestor) {
  sessionStorage.setItem('rede:editar', JSON.stringify({ protocolo: e.protocolo, email: e.email }));
  window.location.href = '../form/';
}

export function AreaEntidade({ eu }: { eu: Eu }) {
  const [aberta, setAberta] = useState<EntidadeGestor | null>(null);
  const gestor = eu.gestor ?? [];
  const tecnico = eu.tecnico ?? [];
  return (
    <>
      {gestor.length > 0 && (
        <section className="cartao">
          <h2>Entidades sob a sua responsabilidade</h2>
          {gestor.map((e) => (
            <div key={e.cnpj} className="linha-entidade">
              <div>
                <strong>{e.nome_fantasia || e.razao_social}</strong>
                <span className={`selo ${e.status === 'aprovado' ? 'ok' : e.status === 'rejeitado' ? 'erro' : 'ambar'}`}>{ROTULO_STATUS[e.status] ?? e.status}</span>
                <div className="nota">Protocolo <code>{e.protocolo}</code></div>
              </div>
              <div className="botoes">
                <button type="button" className="botao-pequeno" onClick={() => editarCadastro(e)}>Editar cadastro</button>
                <button type="button" className="botao-pequeno" onClick={() => setAberta(aberta?.cnpj === e.cnpj ? null : e)}>
                  {aberta?.cnpj === e.cnpj ? 'Fechar equipe' : 'Equipe técnica e acessos'}
                </button>
              </div>
            </div>
          ))}
          {aberta && <EquipeAcessos cnpj={aberta.cnpj} nome={aberta.nome_fantasia || aberta.razao_social} />}
        </section>
      )}
      {tecnico.length > 0 && (
        <section className="cartao">
          <h2>Você é técnico(a) de</h2>
          <ul className="lista-simples">
            {tecnico.map((t, i) => (
              <li key={i}><strong>{t.nome_fantasia || t.razao_social}</strong> ({t.municipio}) · {t.formacao || 'formação não informada'}
                {' '}<span className={`selo ${t.status === 'aprovado' ? 'ok' : 'ambar'}`}>{ROTULO_STATUS[t.status] ?? t.status}</span></li>
            ))}
          </ul>
          <p className="nota">Para corrigir os seus dados, fale com o responsável da entidade, que atualiza o cadastro.</p>
        </section>
      )}
      <section className="cartao">
        <h2>Acesso ao DGP-Comando</h2>
        {eu.datageo
          ? <p>Ativo. Entre em <a href="https://dgp-comando.github.io" target="_blank" rel="noopener">dgp-comando.github.io</a> com o seu CPF e a mesma senha. O acesso é de usuário externo (dados públicos).</p>
          : <p>Ainda não liberado. O acesso é ligado automaticamente quando a DEPLAN aprova uma entidade da qual você faz parte.</p>}
      </section>
      <Ecossistema />
    </>
  );
}
