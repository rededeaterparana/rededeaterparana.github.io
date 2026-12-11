import { useEffect, useRef, useState } from 'react';

const CHAVE = 'tutorial-cadastro-visto';

function jaVisto(): boolean {
  try { return localStorage.getItem(CHAVE) === '1'; } catch { return false; }
}

/**
 * Janela de orientação exibida antes do preenchimento. Abre sozinha na
 * primeira visita; depois, pelo botão "Como funciona".
 */
export function Tutorial({ aberto, aoFechar }: { aberto: boolean; aoFechar: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [naoMostrar, setNaoMostrar] = useState(jaVisto());

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (aberto && !d.open) d.showModal();
    if (!aberto && d.open) d.close();
  }, [aberto]);

  function fechar() {
    try {
      if (naoMostrar) localStorage.setItem(CHAVE, '1');
      else localStorage.removeItem(CHAVE);
    } catch { /* navegação privada: só não lembra */ }
    aoFechar();
  }

  return (
    <dialog ref={ref} className="tutorial" onClose={fechar} aria-labelledby="tutorial-titulo">
      <p className="kicker">Antes de começar</p>
      <h2 id="tutorial-titulo">Como funciona o cadastro</h2>

      <ol className="tutorial-passos">
        <li>
          <strong>Não precisa preencher tudo de uma vez.</strong> Para salvar um
          rascunho basta informar o <em>CNPJ</em>, o <em>e-mail institucional</em> e
          aceitar o termo LGPD. O restante pode ser completado depois.
        </li>
        <li>
          <strong>Clique em "Salvar rascunho"</strong> no fim da página sempre que
          quiser guardar o que já preencheu. Os documentos anexados também ficam salvos.
        </li>
        <li>
          <strong>Anote o protocolo.</strong> Ao salvar, aparece um código como
          <code> ATER-20261119-A1B2C3D4</code>. Ele <em>não</em> é enviado por e-mail:
          copie e guarde.
        </li>
        <li>
          <strong>Para continuar depois</strong>, abra esta página, use o quadro
          "Continuar um cadastro" e informe o protocolo e o mesmo e-mail institucional.
          Os dados voltam preenchidos.
        </li>
        <li>
          <strong>Quando estiver tudo completo, clique em "Enviar cadastro".</strong> Os
          campos com * e os documentos obrigatórios são exigidos nesse momento. O
          cadastro segue para análise da equipe e só então aparece no painel público.
          O envio vale como requerimento de adesão à Rede (Resolução SEAB nº 47/2026, Anexo IV).
        </li>
        <li>
          <strong>Precisa corrigir algo já enviado?</strong> Carregue com o mesmo
          protocolo e e-mail, ajuste e envie de novo. Para completar documentos, anexe só os que
          faltam: os já enviados continuam valendo.
        </li>
      </ol>

      <p className="dica">
        Perdeu o protocolo? Escreva para a coordenação da Rede em{' '}
        <a href="mailto:redeaterpr@seab.pr.gov.br">redeaterpr@seab.pr.gov.br</a>.
        Por segurança, só quem tem o protocolo e o e-mail consegue alterar o cadastro.
      </p>

      <div className="tutorial-rodape">
        <label>
          <input type="checkbox" checked={naoMostrar} onChange={(e) => setNaoMostrar(e.target.checked)} />
          <span>Não mostrar novamente</span>
        </label>
        <button type="button" onClick={fechar} autoFocus>Entendi, começar</button>
      </div>
    </dialog>
  );
}

export function tutorialJaVisto() {
  return jaVisto();
}
