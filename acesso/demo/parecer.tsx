// Só desenvolvimento (npm run dev → /demo.html). Não entra no build: o vite build usa só index.html.
import { createRoot } from 'react-dom/client';
import '../src/styles.css';
import { ParecerDocumental } from '../src/telas/Parecer';
import type { EstadoParecer } from '../src/lib/api';
// @ts-expect-error módulo JS do backend, usado aqui só para a demonstração
import { apurarParecer, checklistDocumental, ITENS_PARECER, textoParecer } from '../../supabase/functions/rede/nucleo.js';

const cad = { cnpj: '11222333000181', razao_social: 'Cooperativa Fictícia de Extensão Ltda', nome_fantasia: 'Coop Fictícia',
  protocolo: 'ATER-20261211-ABCDEF12', municipio: 'Ponta Grossa', uf: 'PR', tipo_entidade: 'Cooperativa', responsavel_cpf: '52998224725',
  area_atuacao: [{ uf: 'PR' }, { uf: 'PR' }], equipe: [{ cpf: '52998224725' }, { cpf: '' }] };
const anexos = ['cnpj', 'estatuto', 'ata_eleicao', 'comprovante_endereco', 'equipe_tecnica'].map((t) => ({ tipo_documento: t }));
const checklist = checklistDocumental(cad, anexos);
const modo = new URLSearchParams(location.search).get('modo');

let parecer = null;
if (modo === 'emitido') {
  const dec = Object.fromEntries(ITENS_PARECER.map((i: { id: string }) => [i.id, { decisao: 'sim', nota: '' }]));
  dec['1'] = { decisao: 'nao', nota: 'Requerimento (Anexo IV) não apresentado.' };
  dec['2'] = { decisao: 'nao', nota: 'Carta de intenções não apresentada.' };
  const ap = apurarParecer(checklist, dec);
  const p = { id: 1, ...ap, consideracoes: 'Solicitar à entidade o requerimento e a carta antes da reunião.', emitido_em: '2026-12-11T17:30:00Z',
    emitido_por: 'mat:000', emitido_por_nome: 'Analista Fictício', cadastro_em: '2026-12-10T12:00:00Z', desatualizado: false };
  parecer = { ...p, texto: textoParecer(cad, p) };
}
const estado = { checklist, parecer, pareceres_anteriores: [] } as unknown as EstadoParecer;

createRoot(document.getElementById('root')!).render(
  <main className="conteudo"><section className="cartao"><div className="detalhe">
    <ParecerDocumental cnpj={cad.cnpj} inicial={estado} aoEmitir={() => {}} />
  </div></section></main>
);
