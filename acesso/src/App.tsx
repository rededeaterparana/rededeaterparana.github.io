import { useEffect, useState } from 'react';
import type { User } from '@supabase/auth-js';
import { auth, precisaTrocarSenha } from './lib/auth';
import { chamar, type Eu } from './lib/api';
import { Login, PrimeiroAcesso, TrocarSenha } from './telas/Entrada';
import { AreaEntidade } from './telas/Area';
import { PainelDeplan } from './telas/Admin';

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [tela, setTela] = useState<'login' | 'primeiro'>('login');
  const [eu, setEu] = useState<Eu | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    auth.getSession().then(({ data }) => setUser(data.session?.user ?? null));
    const { data } = auth.onAuthStateChange((_ev, s) => setUser(s?.user ?? null));
    return () => data.subscription.unsubscribe();
  }, []);

  const trocar = precisaTrocarSenha(user ?? null);
  useEffect(() => {
    setEu(null); setErro('');
    if (!user || trocar) return;
    chamar<Eu>('eu').then(setEu).catch((e) => setErro(e.message));
  }, [user?.id, trocar]); // eslint-disable-line react-hooks/exhaustive-deps

  const sair = () => auth.signOut().then(() => setTela('login'));

  return (
    <>
      <nav className="barra-rede" aria-label="Navegação da Rede de ATER">
        <div className="barra-rede-inner">
          <span className="barra-rede-marca"><img src="../identidades/marcas/ater-folha-branco.png" alt="Rede Paranaense de ATER" width="103" height="44" /></span>
          <div className="barra-rede-links">
            <a href="../">Início</a>
            <a href="../form/">Formulário de adesão</a>
            <a href="../painel/">Painel</a>
            <a href="../legislacao.html">Legislação</a>
            <a href="../acesso/" className="ativo" aria-current="page">Acesso</a>
          </div>
        </div>
      </nav>
      <header className="cabecalho">
        <div className="cabecalho-inner">
          <div className="sobretitulo">Rede Paranaense de ATER</div>
          <h1>Área de acesso</h1>
          {user && (
            <div className="sessao">
              {eu?.nome || user.user_metadata?.nome || 'Conectado'}
              {eu && <span className="selo neutro">{eu.perfil === 'deplan' ? 'DEPLAN' : eu.perfil === 'responsavel' ? 'Responsável' : 'Técnico(a)'}</span>}
              <button type="button" className="link" onClick={sair}>Sair</button>
            </div>
          )}
        </div>
      </header>
      <main className="conteudo">
        {user === undefined && <p className="nota">Carregando…</p>}
        {user === null && (tela === 'login'
          ? <Login aoPrimeiroAcesso={() => setTela('primeiro')} />
          : <PrimeiroAcesso aoVoltar={() => setTela('login')} />)}
        {user && trocar && <TrocarSenha user={user} />}
        {user && !trocar && erro && (
          <section className="cartao estreito"><div className="erro-msg" role="alert">{erro}</div>
            <button type="button" className="botao" onClick={sair}>Sair e entrar com outra conta</button></section>
        )}
        {user && !trocar && !erro && !eu && <p className="nota">Carregando a sua área…</p>}
        {eu && (eu.perfil === 'deplan' ? <PainelDeplan /> : <AreaEntidade eu={eu} />)}
      </main>
    </>
  );
}
