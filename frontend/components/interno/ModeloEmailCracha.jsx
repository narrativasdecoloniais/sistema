"use client";

import { useEffect, useState } from "react";
import Botao from "@/components/forms/Botao";
import CampoRichText from "@/components/forms/CampoRichText";
import ConteudoRichText from "@/components/ConteudoRichText";
import Modal from "./Modal";
import ModalConfirmacao from "./ModalConfirmacao";
import CampoTexto from "./CampoTexto";
import { useToast } from "./ToastProvider";
import { credenciamentoAdmin } from "@/lib/credenciamento";
import { modeloEmailCrachaSchema, extrairErros } from "@/lib/validacao";
import { MARCADORES_EMAIL_CRACHA, preencherEmailCracha, valoresExemploCracha } from "@/lib/emailCracha";
// Mesmo visual dos outros modelos de e-mail do admin.
import styles from "./AvaliacaoSubmissoesPainel.module.scss";
import estilosResultado from "./ResultadoSubmissoesPainel.module.scss";

// Texto do e-mail do crachá virtual (backend: emailCracha.service.js). O QR
// code, a agenda e o aviso de rotação do crachá entram sempre depois do texto,
// fora do modelo — não são marcadores.
export default function ModeloEmailCracha({ edicaoId }) {
  const { notificar } = useToast();
  const [carregado, setCarregado] = useState(null); // { modelo, edicao }
  const [erroCarga, setErroCarga] = useState(false);
  const [assunto, setAssunto] = useState("");
  const [corpo, setCorpo] = useState("");
  const [erros, setErros] = useState({});
  const [salvando, setSalvando] = useState(false);
  const [enviandoTeste, setEnviandoTeste] = useState(false);
  const [previsualizando, setPrevisualizando] = useState(false);
  const [confirmandoPadrao, setConfirmandoPadrao] = useState(false);
  const [restaurando, setRestaurando] = useState(false);

  function aplicar(modelo) {
    setCarregado((atual) => ({ ...atual, modelo }));
    setAssunto(modelo.assunto);
    setCorpo(modelo.corpo);
    setErros({});
  }

  useEffect(() => {
    let cancelado = false;
    credenciamentoAdmin
      .buscarModeloEmailCracha(edicaoId)
      .then((resposta) => {
        if (cancelado) return;
        setCarregado({ modelo: resposta.modelo, edicao: resposta.edicao });
        setAssunto(resposta.modelo.assunto);
        setCorpo(resposta.modelo.corpo);
      })
      .catch(() => {
        if (!cancelado) setErroCarga(true);
      });
    return () => {
      cancelado = true;
    };
  }, [edicaoId]);

  if (erroCarga) {
    return (
      <div className={styles.vazio}>
        <p>Não foi possível carregar o texto do e-mail.</p>
        <p className={styles.vazioApoio}>Recarregue a página para tentar de novo.</p>
      </div>
    );
  }

  if (!carregado) {
    return (
      <div className={styles.vazio} aria-live="polite">
        <p>Carregando...</p>
      </div>
    );
  }

  const { modelo, edicao } = carregado;
  const alterado = assunto !== modelo.assunto || corpo !== modelo.corpo;

  async function copiar(marcador) {
    try {
      await navigator.clipboard.writeText(`{{${marcador}}}`);
      notificar(`Marcador {{${marcador}}} copiado.`);
    } catch {
      notificar("Não foi possível copiar — digite o marcador no texto.", "erro");
    }
  }

  async function salvar() {
    const resultado = modeloEmailCrachaSchema.safeParse({ assunto, corpo });
    if (!resultado.success) {
      setErros(extrairErros(resultado));
      return;
    }
    setErros({});
    setSalvando(true);
    try {
      const resposta = await credenciamentoAdmin.salvarModeloEmailCracha(edicaoId, resultado.data);
      aplicar(resposta.modelo);
      notificar(resposta.mensagem);
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setSalvando(false);
    }
  }

  async function restaurarPadrao() {
    setRestaurando(true);
    try {
      const resposta = await credenciamentoAdmin.restaurarModeloEmailCracha(edicaoId);
      aplicar(resposta.modelo);
      notificar(resposta.mensagem);
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setRestaurando(false);
      setConfirmandoPadrao(false);
    }
  }

  async function enviarTeste() {
    setEnviandoTeste(true);
    try {
      const resposta = await credenciamentoAdmin.enviarTesteEmailCracha(edicaoId);
      notificar(resposta.mensagem);
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setEnviandoTeste(false);
    }
  }

  const exemplo = valoresExemploCracha(edicao?.nome);

  return (
    <>
      <section className={estilosResultado.bloco} aria-labelledby="titulo-marcadores-cracha">
        <h2 id="titulo-marcadores-cracha" className={styles.rotuloBloco}>
          Marcadores
        </h2>
        <p className={styles.textoApoio}>
          Use no assunto ou no texto; cada um é trocado pelo dado do participante no envio. Clique para copiar.
        </p>
        <ul className={estilosResultado.marcadores}>
          {MARCADORES_EMAIL_CRACHA.map(({ chave, descricao }) => (
            <li key={chave}>
              <button type="button" className={estilosResultado.marcador} onClick={() => copiar(chave)}>
                <code>{`{{${chave}}}`}</code>
                <span>{descricao}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className={estilosResultado.cartaoModelo} aria-labelledby="titulo-modelo-cracha">
        <div className={estilosResultado.cabecalhoModelo}>
          <h2 id="titulo-modelo-cracha" className={estilosResultado.tituloModelo}>
            E-mail do crachá
          </h2>
          <span className={styles.textoSuave}>{modelo.personalizado ? "Texto personalizado" : "Texto padrão"}</span>
        </div>
        <p className={styles.textoApoio}>
          Depois do seu texto, o e-mail traz sempre o QR code do crachá, a agenda da pessoa no evento, o botão
          &quot;Abrir meu crachá&quot; e o aviso de que gerar um novo crachá invalida o QR enviado.
        </p>

        <CampoTexto
          id="modelo-cracha-assunto"
          rotulo="Assunto"
          value={assunto}
          onChange={(evento) => setAssunto(evento.target.value)}
          erro={erros.assunto}
        />
        <CampoRichText
          id="modelo-cracha-corpo"
          rotulo="Texto do e-mail"
          value={corpo}
          onChange={setCorpo}
          erro={erros.corpo}
        />

        <div className={estilosResultado.acoesModelo}>
          {modelo.personalizado && (
            <Botao type="button" variante="secundario" onClick={() => setConfirmandoPadrao(true)}>
              Voltar ao texto padrão
            </Botao>
          )}
          <Botao type="button" variante="secundario" onClick={() => setPrevisualizando(true)}>
            Pré-visualizar
          </Botao>
          <Botao
            type="button"
            variante="secundario"
            onClick={enviarTeste}
            carregando={enviandoTeste}
            disabled={alterado}
            title={alterado ? "Salve antes de enviar o teste" : undefined}
          >
            Enviar teste para mim
          </Botao>
          <Botao type="button" onClick={salvar} carregando={salvando} disabled={!alterado}>
            Salvar texto
          </Botao>
        </div>
      </section>

      {previsualizando && (
        <Modal titulo="Pré-visualização" onFechar={() => setPrevisualizando(false)}>
          <div className={styles.detalhe}>
            <p className={styles.textoApoio}>Com dados de exemplo.</p>
            <p className={styles.nome}>{preencherEmailCracha(assunto, exemplo, { html: false })}</p>
            <ConteudoRichText
              className={styles.corpo}
              html={preencherEmailCracha(corpo, exemplo, { html: true })}
              tipo="texto"
            />
            <p className={styles.textoSuave}>
              + QR code do crachá, agenda no evento, botão &quot;Abrir meu crachá&quot; e aviso sobre gerar um novo
              crachá
            </p>
          </div>
        </Modal>
      )}

      {confirmandoPadrao && (
        <ModalConfirmacao
          titulo="Voltar ao texto padrão"
          mensagem="O texto personalizado do e-mail do crachá é descartado e o envio volta a usar o texto padrão."
          rotuloConfirmar="Voltar ao padrão"
          perigo
          confirmando={restaurando}
          onConfirmar={restaurarPadrao}
          onCancelar={() => setConfirmandoPadrao(false)}
        />
      )}
    </>
  );
}
