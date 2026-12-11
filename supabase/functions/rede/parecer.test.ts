// bun test supabase/functions/rede  (fora do deploy)
import { expect, test } from 'bun:test';
import { apurarParecer, checklistDocumental, ITENS_PARECER, textoParecer } from './nucleo.js';

const CPF = '52998224725';
const CNPJ = '11222333000181';
const cad = {
  cnpj: CNPJ, razao_social: 'Cooperativa Teste Ltda', nome_fantasia: 'Coop Teste', protocolo: 'ATER-20261211-ABCDEF12',
  municipio: 'Curitiba', uf: 'PR', tipo_entidade: 'Cooperativa', responsavel_cpf: CPF,
  area_atuacao: [{ municipio: 'Curitiba', uf: 'PR' }], equipe: [{ nome: 'Fulana', cpf: CPF }],
};
const anexosHoje = ['cnpj', 'estatuto', 'ata_eleicao', 'comprovante_endereco', 'equipe_tecnica'].map((t) => ({ tipo_documento: t }));
const sit = (c: ReturnType<typeof checklistDocumental>, id: string) => c.itens.find((i) => i.id === id)!.situacao;
const todos = (decisao: string, extra: Record<string, unknown> = {}) =>
  Object.fromEntries(ITENS_PARECER.map((i) => [i.id, { decisao, nota: decisao === 'nao' ? 'falta' : '', ...extra }]));

test('cadastro típico de hoje: o que o formulário não pede aparece como não solicitado, nunca como ausente', () => {
  const c = checklistDocumental(cad, anexosHoje);
  expect(c.itens.length).toBe(12);
  expect(sit(c, 'E')).toBe('apresentado');
  expect(sit(c, '1')).toBe('nao_solicitado');
  expect(sit(c, '2')).toBe('nao_solicitado');
  expect(sit(c, '3.1')).toBe('apresentado');
  expect(sit(c, '3.2')).toBe('nao_solicitado');
  expect(sit(c, '3.3')).toBe('nao_solicitado');
  expect(sit(c, '4.1')).toBe('nao_solicitado');
  for (const id of ['5.1', '5.2', '5.3']) expect(sit(c, id)).toBe('analista');
  expect(c.complementares.filter((x) => x.anexado).length).toBe(4);
  expect(c.resumo).toEqual({ apresentado: 2, nao_solicitado: 7, analista: 3 });
});

test('documento pedido e não anexado vira ausente; CNPJ e CPF inválidos também', () => {
  const c = checklistDocumental({ ...cad, cnpj: '11222333000180', responsavel_cpf: '123' }, [], [...ITENS_PARECER.map((i) => (i as { anexo?: string }).anexo ?? ''), 'cnpj']);
  expect(sit(c, '3.1')).toBe('ausente');
  expect(sit(c, '3.3')).toBe('ausente');
  expect(sit(c, '1')).toBe('ausente');
  expect(c.itens.find((i) => i.id === '3.1')!.detalhe).toContain('INVÁLIDO');
});

test('formulário ampliado com todos os anexos: tudo apresentado, menos aderência', () => {
  const tipos = ['cnpj', 'requerimento_adesao', 'carta_intencoes', 'doc_responsavel', 'doc_representantes'];
  const c = checklistDocumental(cad, tipos.map((t) => ({ tipo_documento: t })), tipos);
  expect(c.resumo).toEqual({ apresentado: 9, analista: 3 });
});

test('elegibilidade: sem município no PR ou sem equipe fica ausente', () => {
  expect(sit(checklistDocumental({ ...cad, area_atuacao: [{ municipio: 'Joinville', uf: 'SC' }] }, anexosHoje), 'E')).toBe('ausente');
  expect(sit(checklistDocumental({ ...cad, equipe: [] }, anexosHoje), 'E')).toBe('ausente');
});

test('apuração: todo item precisa de decisão e Não exige nota', () => {
  const c = checklistDocumental(cad, anexosHoje);
  expect(apurarParecer(c, {}).erro).toContain('todos os itens');
  const semNota = { ...todos('sim'), '2': { decisao: 'nao' } };
  const r = apurarParecer(c, semNota);
  expect(r.erro).toContain('nota');
  expect(r.itens).toEqual(['2']);
});

test('apuração: favorável, pendências e desfavorável', () => {
  const c = checklistDocumental(cad, anexosHoje);
  expect(apurarParecer(c, todos('sim')).resultado).toBe('favoravel');
  const pend = apurarParecer(c, { ...todos('sim'), '2': { decisao: 'nao', nota: 'carta não apresentada' } });
  expect(pend.resultado).toBe('pendencias');
  expect(pend.pendencias).toEqual(['2 Carta de apresentação e intenções: carta não apresentada']);
  expect(apurarParecer(c, { ...todos('sim'), E: { decisao: 'nao', nota: 'atua só em SC' } }).resultado).toBe('desfavoravel');
  expect(apurarParecer(c, { ...todos('sim'), '2': { decisao: 'talvez' } }).erro).toBeTruthy();
});

test('texto do parecer cita a resolução, o analista e o resultado, com acentos preservados', () => {
  const c = checklistDocumental(cad, anexosHoje);
  const ap = apurarParecer(c, { ...todos('sim'), '2': { decisao: 'nao', nota: 'carta não apresentada' } }) as { resultado: string; itens: unknown[] };
  const t = textoParecer(cad, { ...ap, consideracoes: 'Solicitar complementação.', emitido_em: '2026-12-11T15:00:00Z', emitido_por: 'mat:123', emitido_por_nome: 'Analista Ção' });
  expect(t).toContain('Resolução SEAB nº 47/2026');
  expect(t).toContain('Com pendências documentais');
  expect(t).toContain('2 Carta de apresentação e intenções: Não (carta não apresentada)');
  expect(t).toContain('Analista Ção');
  expect(t).toContain('11/12/2026');
  expect(t).toContain('11.222.333/0001-81');
});
