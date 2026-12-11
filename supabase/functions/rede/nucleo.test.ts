// bun test supabase/functions/rede  (fica fora do deploy: o deploy só leva index.ts e nucleo.js)
import { expect, test } from 'bun:test';
import {
  emailBoasVindas, gerarProtocolo, gestores, identidadeDoEmail, mascararCNPJ, protocoloValido, senhaTemporaria,
  validarCNPJ, validarCPF, validarCadastro,
} from './nucleo.js';

// CPF e CNPJ fictícios com dígito verificador válido.
const CPF = '52998224725';
const CNPJ = '11222333000181';

test('CPF e CNPJ', () => {
  expect(validarCPF(CPF)).toBe(true);
  expect(validarCPF('529.982.247-25')).toBe(true);
  expect(validarCPF('52998224724')).toBe(false);
  expect(validarCPF('11111111111')).toBe(false);
  expect(validarCNPJ(CNPJ)).toBe(true);
  expect(validarCNPJ('11222333000180')).toBe(false);
  expect(mascararCNPJ(CNPJ)).toBe('11.***.***/****-81');
});

test('identidade pelo e-mail do Auth', () => {
  expect(identidadeDoEmail(`${CPF}@rede-ater.local`)).toEqual({ cpf: CPF });
  expect(identidadeDoEmail('52998224724@rede-ater.local')).toEqual({});
  expect(identidadeDoEmail('1234@sisater.local')).toEqual({ matricula: '1234' });
  expect(identidadeDoEmail('alguem@gmail.com')).toEqual({});
});

test('protocolo e senha temporária', () => {
  const p = gerarProtocolo(new Date('2026-12-11T12:00:00Z'), 'abcdef12-0000-0000-0000-000000000000');
  expect(p).toBe('ATER-20261211-ABCDEF12');
  expect(protocoloValido(p)).toBe(true);
  const s = senhaTemporaria();
  expect(s).toHaveLength(12);
  expect(/[0O1lI]/.test(s)).toBe(false);
});

test('validação do cadastro', () => {
  expect(validarCadastro({ cnpj: CNPJ }, true)).toMatchObject({ erro: 'campos obrigatórios faltando' });
  const ok = validarCadastro({
    cnpj: CNPJ, email: 'a@b.org', consentimento_lgpd: true, responsavel_cpf: CPF, cep: '80.000-000', uf: 'pr',
    equipe: [{ nome: 'Técnica São João', cpf: '529.982.247-25', formacao: 'Agronomia' }],
    veiculos: [{ tipo: 'Carro', ano: '2020', quantidade: '' }],
  }, true);
  expect('erro' in ok).toBe(false);
  if ('erro' in ok) return;
  expect(ok.registro.uf).toBe('PR');
  expect(ok.registro.cep).toBe('80000000');
  expect(ok.filhas.equipe[0]).toEqual({ nome: 'Técnica São João', cpf: CPF, formacao: 'Agronomia', registro_profissional: '', vinculo: '' });
  expect(ok.filhas.veiculos[0]).toEqual({ tipo: 'Carro', ano: 2020, quantidade: null });
  expect(validarCadastro({ cnpj: CNPJ, email: 'a@b.org', consentimento_lgpd: true, equipe: [{ cpf: '123' }] }, true))
    .toMatchObject({ erro: 'CPF inválido em equipe técnica' });
});

test('gestores e e-mail de boas-vindas', () => {
  expect(gestores({ responsavel_cpf: CPF, contato2_cpf: '' })).toEqual([CPF]);
  const m = emailBoasVindas({ cnpj: CNPJ, nome_fantasia: 'Coop Ação', razao_social: 'X', email: 'c@coop.org',
    responsavel_nome: 'Maria', protocolo: 'ATER-20261211-ABCDEF12' }, 3);
  expect(m.para).toBe('c@coop.org');
  expect(m.assunto).toContain('Coop Ação');
  expect(m.corpo).toContain('ATER-20261211-ABCDEF12');
  expect(m.corpo).toContain('https://dgp-comando.github.io');
  expect(m.corpo).toContain('3 técnico(s)');
  expect(m.corpo).not.toContain('—');
});
