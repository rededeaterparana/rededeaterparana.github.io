import { useEffect, useState } from 'react';
import { chamar, type Equipe, type Pessoa } from '../lib/api';

const situacao = (p: Pessoa) => {
  if (!p.cpf_valido) return { txt: 'Sem CPF válido no cadastro', cls: 'neutro' };
  if (!p.conta) return { txt: 'Sem conta', cls: 'neutro' };
  if (!p.conta.tem_senha) return { txt: 'Conta criada, falta a senha', cls: 'ambar' };
  if (p.conta.trocar_senha) return { txt: 'Senha temporária entregue', cls: 'ambar' };
  return { txt: p.conta.datageo ? 'Ativo' : 'Senha definida (sem DGP-Comando)', cls: p.conta.datageo ? 'ok' : 'neutro' };
};

export function EquipeAcessos({ cnpj, nome }: { cnpj: string; nome: string }) {
  const [eq, setEq] = useState<Equipe | null>(null);
  const [erro, setErro] = useState('');
  const [gerada, setGerada] = useState<{ nome: string; login: string; senha: string } | null>(null);
  const [gerando, setGerando] = useState('');

  const carregar = () => chamar<Equipe>('equipe', { cnpj }).then(setEq).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, [cnpj]); // eslint-disable-line react-hooks/exhaustive-deps

  async function gerar(p: Pessoa) {
    setErro(''); setGerada(null); setGerando(p.cpf);
    try {
      const r = await chamar<{ login: string; senha_temporaria: string }>('senha_temporaria', { cnpj, cpf: p.cpf });
      setGerada({ nome: p.nome, login: String(r.login), senha: String(r.senha_temporaria) });
      await carregar();
    } catch (e) { setErro((e as Error).message); } finally { setGerando(''); }
  }

  if (!eq) return <p className="nota">{erro || 'Carregando a equipe…'}</p>;
  const aprovada = eq.status === 'aprovado';
  return (
    <div>
      <h3>Equipe técnica e acessos: {nome}</h3>
      {!aprovada && <div className="aviso">As senhas da equipe só podem ser geradas depois que a DEPLAN aprovar a entidade.</div>}
      {gerada && (
        <div className="resultado-ok" role="status">
          <p><strong>Senha temporária de {gerada.nome}</strong> (aparece só agora; copie e repasse à pessoa):</p>
          <p>Login (CPF): <code>{gerada.login}</code> · Senha: <code className="senha">{gerada.senha}</code>{' '}
            <button type="button" className="botao-pequeno" onClick={() => navigator.clipboard.writeText(`Login: ${gerada.login}\nSenha temporária: ${gerada.senha}\nAcesse https://rededeaterparana.github.io/acesso/ ou https://dgp-comando.github.io e troque a senha no primeiro acesso.`)}>Copiar</button>
          </p>
        </div>
      )}
      {erro && <div className="erro-msg" role="alert">{erro}</div>}
      <div className="tabela-rolavel">
        <table className="tabela">
          <thead><tr><th>Nome</th><th>Papel</th><th>CPF</th><th>Situação</th><th>Último acesso</th><th /></tr></thead>
          <tbody>
            {eq.pessoas.map((p, i) => {
              const s = situacao(p);
              return (
                <tr key={i}>
                  <td>{p.nome}<div className="nota">{p.formacao}</div></td>
                  <td>{p.papel}</td>
                  <td>{p.cpf_final ? `***.***.*${p.cpf_final.slice(0, 2)}-${p.cpf_final.slice(2)}` : '—'}</td>
                  <td><span className={`selo ${s.cls}`}>{s.txt}</span></td>
                  <td>{p.conta?.ultimo_login ? new Date(p.conta.ultimo_login).toLocaleDateString('pt-BR') : 'nunca'}</td>
                  <td>{aprovada && p.cpf_valido && (
                    <button type="button" className="botao-pequeno" disabled={gerando === p.cpf} onClick={() => gerar(p)}>
                      {gerando === p.cpf ? 'Gerando…' : p.conta?.tem_senha ? 'Nova senha temporária' : 'Gerar senha'}
                    </button>)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
