import { useState, type FormEvent } from 'react';
import type { User } from '@supabase/auth-js';
import { cpfValido, entrar, senhaInvalida, soDigitos, trocarSenha } from '../lib/auth';
import { primeiroAcesso } from '../lib/api';

export function Login({ aoPrimeiroAcesso }: { aoPrimeiroAcesso: () => void }) {
  const [login, setLogin] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [ajuda, setAjuda] = useState(false);

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    setErro('');
    if (!login.trim() || !senha) { setErro('Informe o CPF (ou a matrícula) e a senha.'); return; }
    setEnviando(true);
    try { await entrar(login, senha); } catch (e) { setErro((e as Error).message); } finally { setEnviando(false); }
  }

  return (
    <section className="cartao estreito">
      <h2>Entrar</h2>
      <p className="nota">Responsáveis e técnicos das entidades entram com o <strong>CPF</strong>. A equipe da DEPLAN entra com a
        <strong> matrícula</strong> e a senha do DGP-Comando.</p>
      <form onSubmit={enviar} noValidate>
        <label className="campo">CPF ou matrícula
          <input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" inputMode="numeric" />
        </label>
        <label className="campo">Senha
          <input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" />
        </label>
        {erro && <div className="erro-msg" role="alert">{erro}</div>}
        <button className="botao" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
      </form>
      <div className="acoes-secundarias">
        <button type="button" className="link" onClick={aoPrimeiroAcesso}>Primeiro acesso do responsável</button>
        <button type="button" className="link" onClick={() => setAjuda(!ajuda)}>Esqueci a senha</button>
      </div>
      {ajuda && (
        <div className="aviso">
          <p><strong>Técnico:</strong> peça ao responsável da sua entidade uma nova senha temporária (área de acesso, Equipe técnica).</p>
          <p><strong>Responsável:</strong> use "Primeiro acesso do responsável" de novo. Com o protocolo, o e-mail da entidade e o seu CPF, você define uma senha nova.</p>
          <p><strong>DEPLAN:</strong> use "Esqueci minha senha" no DGP-Comando (a senha é a mesma).</p>
        </div>
      )}
    </section>
  );
}

export function PrimeiroAcesso({ aoVoltar }: { aoVoltar: () => void }) {
  const [f, setF] = useState({ protocolo: '', email: '', cpf: '', senha: '', confirma: '' });
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const muda = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    setErro('');
    const cpf = soDigitos(f.cpf);
    if (!f.protocolo.trim() || !f.email.trim()) return setErro('Informe o protocolo e o e-mail da entidade.');
    if (!cpfValido(cpf)) return setErro('CPF inválido.');
    if (f.senha.length < 8) return setErro('A senha precisa de pelo menos 8 caracteres.');
    if (f.senha.includes(cpf)) return setErro('A senha não pode conter o CPF.');
    if (f.senha !== f.confirma) return setErro('As senhas não conferem.');
    setEnviando(true);
    try {
      await primeiroAcesso({ protocolo: f.protocolo.trim().toUpperCase(), email: f.email.trim(), cpf, senha: f.senha });
      await entrar(cpf, f.senha);
    } catch (e) { setErro((e as Error).message); } finally { setEnviando(false); }
  }

  return (
    <section className="cartao estreito">
      <h2>Primeiro acesso do responsável</h2>
      <p className="nota">Para o responsável ou o segundo contato de uma entidade <strong>aprovada</strong> pela DEPLAN. Use o
        protocolo recebido ao enviar o cadastro, o e-mail institucional da entidade e o seu CPF. Também serve para trocar uma
        senha esquecida.</p>
      <form onSubmit={enviar} noValidate>
        <label className="campo">Protocolo<input value={f.protocolo} onChange={muda('protocolo')} placeholder="ATER-..." /></label>
        <label className="campo">E-mail institucional da entidade<input type="email" value={f.email} onChange={muda('email')} /></label>
        <label className="campo">Seu CPF<input value={f.cpf} onChange={muda('cpf')} inputMode="numeric" autoComplete="username" /></label>
        <label className="campo">Senha nova (8 caracteres ou mais)<input type="password" value={f.senha} onChange={muda('senha')} autoComplete="new-password" /></label>
        <label className="campo">Repita a senha<input type="password" value={f.confirma} onChange={muda('confirma')} autoComplete="new-password" /></label>
        {erro && <div className="erro-msg" role="alert">{erro}</div>}
        <button className="botao" disabled={enviando}>{enviando ? 'Gravando…' : 'Criar acesso'}</button>
      </form>
      <div className="acoes-secundarias"><button type="button" className="link" onClick={aoVoltar}>Voltar para o login</button></div>
    </section>
  );
}

export function TrocarSenha({ user }: { user: User }) {
  const [senha, setSenha] = useState('');
  const [confirma, setConfirma] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    const inv = senhaInvalida(senha, user);
    if (inv) return setErro(inv);
    if (senha !== confirma) return setErro('As senhas não conferem.');
    setEnviando(true);
    try { await trocarSenha(user, senha); } catch (e) { setErro((e as Error).message); } finally { setEnviando(false); }
  }

  return (
    <section className="cartao estreito">
      <h2>Defina a sua senha</h2>
      <p className="nota">Você entrou com uma senha temporária. Escolha a sua senha definitiva: ela vale aqui e no DGP-Comando.</p>
      <form onSubmit={enviar} noValidate>
        <label className="campo">Senha nova (8 caracteres ou mais)<input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="new-password" /></label>
        <label className="campo">Repita a senha<input type="password" value={confirma} onChange={(e) => setConfirma(e.target.value)} autoComplete="new-password" /></label>
        {erro && <div className="erro-msg" role="alert">{erro}</div>}
        <button className="botao" disabled={enviando}>{enviando ? 'Gravando…' : 'Gravar senha'}</button>
      </form>
    </section>
  );
}
