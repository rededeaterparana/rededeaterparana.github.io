// Parecer parcial da análise documental (Resolução SEAB nº 47/2026, Anexo V).
// O sistema mostra o que foi apresentado; o analista marca Sim ou Não em cada item e emite o parecer,
// que vai para a reunião de homologação (Seab/Cedraf). Emitir o parecer não muda o status da entidade.
import { useMemo, useState } from 'react';
import { chamar, ROTULO_RESULTADO, type EstadoParecer, type ItemChecklist, type Parecer } from '../lib/api';

type Decisoes = Record<string, { decisao?: 'sim' | 'nao'; nota?: string }>;

const ROTULO_SITUACAO: Record<ItemChecklist['situacao'], string> = {
  apresentado: 'Apresentado', ausente: 'Ausente', nao_solicitado: 'Não solicitado pelo formulário', analista: 'Avaliação do analista',
};
const COR_SITUACAO: Record<ItemChecklist['situacao'], string> = { apresentado: 'ok', ausente: 'erro', nao_solicitado: 'ambar', analista: 'neutro' };
export const corResultado = (r: string) => (r === 'favoravel' ? 'ok' : r === 'desfavoravel' ? 'erro' : 'ambar');

const NOTA_SUGERIDA: Partial<Record<ItemChecklist['situacao'], string>> = {
  ausente: 'Documento não anexado ou dado inválido.',
  nao_solicitado: 'O formulário não pede este documento; solicitar à entidade.',
};

function decisoesDoParecer(p: Parecer | null): Decisoes {
  if (!p) return {};
  return Object.fromEntries(p.itens.map((i) => [i.id, { decisao: i.decisao, nota: i.nota }]));
}

function imprimir(texto: string) {
  const w = window.open('', '_blank', 'noopener=no');
  if (!w) return;
  const esc = texto.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  w.document.write(`<!doctype html><meta charset="utf-8"><title>Parecer parcial</title>
    <pre style="font:13px/1.5 Georgia,serif;white-space:pre-wrap;max-width:720px;margin:32px auto">${esc}</pre>`);
  w.document.close();
  w.focus();
  w.print();
}

export function ParecerDocumental({ cnpj, inicial, aoEmitir }: { cnpj: string; inicial: EstadoParecer; aoEmitir: () => void }) {
  const [estado, setEstado] = useState(inicial);
  const [dec, setDec] = useState<Decisoes>(() => decisoesDoParecer(inicial.parecer));
  const [consid, setConsid] = useState(inicial.parecer?.consideracoes ?? '');
  const [erro, setErro] = useState('');
  const [faltando, setFaltando] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [copiado, setCopiado] = useState(false);

  const secoes = useMemo(() => estado.checklist.itens.reduce<Record<string, ItemChecklist[]>>(
    (a, i) => ({ ...a, [i.secao]: [...(a[i.secao] ?? []), i] }), {}), [estado.checklist.itens]);
  const marcar = (id: string, campo: 'decisao' | 'nota', valor: string) =>
    setDec((d) => ({ ...d, [id]: { ...d[id], [campo]: valor } }));

  function sugerir() {
    setDec((d) => Object.fromEntries(estado.checklist.itens.map((i) => {
      const atual = d[i.id] ?? {};
      if (atual.decisao) return [i.id, atual];
      if (i.situacao === 'apresentado') return [i.id, { decisao: 'sim', nota: atual.nota ?? '' }];
      if (i.situacao === 'analista') return [i.id, atual];
      return [i.id, { decisao: 'nao', nota: atual.nota || NOTA_SUGERIDA[i.situacao] || '' }];
    })));
  }

  async function emitir() {
    setErro(''); setFaltando([]); setEnviando(true);
    try {
      const r = await chamar<EstadoParecer>('admin_parecer', { cnpj, decisoes: dec, consideracoes: consid });
      setEstado(r);
      aoEmitir();
    } catch (e) {
      const ex = e as Error & { itens?: string[] };
      setErro(ex.message); setFaltando(ex.itens ?? []);
    } finally { setEnviando(false); }
  }

  const p = estado.parecer;
  return (
    <div className="parecer">
      <h4>Análise documental (Res. SEAB nº 47/2026, Anexo V)</h4>
      <p className="nota">A verificação automática diz só se o documento veio e se o número informado é válido. Abra os anexos,
        confira o conteúdo e marque Sim ou Não em cada item. "Não" precisa de nota: é ela que vira pendência na reunião.</p>
      {p && (
        <div className={`parecer-atual ${corResultado(p.resultado)}`}>
          <div><span className={`selo ${corResultado(p.resultado)}`}>{ROTULO_RESULTADO[p.resultado]}</span>{' '}
            emitido em {new Date(p.emitido_em).toLocaleString('pt-BR')} por {p.emitido_por_nome || p.emitido_por}
            {p.desatualizado && <strong className="aviso"> · a entidade alterou o cadastro depois deste parecer: revise e emita de novo</strong>}</div>
          <div className="botoes">
            <button type="button" className="botao-pequeno" onClick={() => navigator.clipboard.writeText(p.texto).then(() => setCopiado(true))}>Copiar parecer</button>
            <button type="button" className="botao-pequeno" onClick={() => imprimir(p.texto)}>Imprimir para a reunião</button>
            {copiado && <span className="nota">Copiado.</span>}
          </div>
          {estado.pareceres_anteriores.length > 0 && (
            <div className="nota">Anteriores: {estado.pareceres_anteriores.map((a) =>
              `${new Date(a.emitido_em).toLocaleDateString('pt-BR')} ${ROTULO_RESULTADO[a.resultado]}`).join(' · ')}</div>
          )}
        </div>
      )}

      <table className="checklist">
        <thead><tr><th>Item</th><th>Verificação automática</th><th>Atende?</th><th>Nota do analista</th></tr></thead>
        {Object.entries(secoes).map(([secao, itens]) => (
          <tbody key={secao}>
            <tr className="secao"><th colSpan={4}>{secao}</th></tr>
            {itens.map((i) => (
              <tr key={i.id} className={faltando.includes(i.id) ? 'falta' : ''}>
                <td><strong>{i.id}</strong> {i.rotulo}<div className="nota">{i.base}</div></td>
                <td><span className={`selo ${COR_SITUACAO[i.situacao]}`}>{ROTULO_SITUACAO[i.situacao]}</span><div className="nota">{i.detalhe}</div></td>
                <td className="sim-nao">
                  {(['sim', 'nao'] as const).map((v) => (
                    <label key={v}><input type="radio" name={`d-${cnpj}-${i.id}`} checked={dec[i.id]?.decisao === v}
                      onChange={() => marcar(i.id, 'decisao', v)} /> {v === 'sim' ? 'Sim' : 'Não'}</label>
                  ))}
                </td>
                <td><input type="text" maxLength={500} value={dec[i.id]?.nota ?? ''} aria-label={`Nota do item ${i.id}`}
                  onChange={(e) => marcar(i.id, 'nota', e.target.value)} placeholder={dec[i.id]?.decisao === 'nao' ? 'obrigatória' : ''} /></td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <div className="nota">Documentos complementares do formulário: {estado.checklist.complementares.map((c) =>
        `${c.rotulo} ${c.anexado ? '✓' : '✗'}`).join(' · ')}</div>

      <label className="campo">Considerações do analista (entram no parecer)
        <textarea value={consid} onChange={(e) => setConsid(e.target.value)} rows={3} maxLength={2000} />
      </label>
      <div className="botoes">
        <button type="button" className="botao-pequeno" onClick={sugerir}>Preencher pela verificação automática</button>
        <button type="button" className="botao" disabled={enviando} onClick={emitir}>{enviando ? 'Emitindo…' : p ? 'Emitir novo parecer' : 'Emitir parecer parcial'}</button>
      </div>
      {erro && <div className="erro-msg" role="alert">{erro}{faltando.length ? ` Itens: ${faltando.join(', ')}.` : ''}</div>}
    </div>
  );
}
