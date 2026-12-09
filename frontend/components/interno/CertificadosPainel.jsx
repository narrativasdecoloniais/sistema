"use client";

import { useCallback, useState } from "react";
import ModeloCertificadoForm, { camposDoLayout, formDoLayout, formDoModelo } from "./ModeloCertificadoForm";
import CertificadosEmitidosAba from "./CertificadosEmitidosAba";
import EquipeEventoAba from "./EquipeEventoAba";
import ConvidadosAtividadesAba from "./ConvidadosAtividadesAba";
import { useToast } from "./ToastProvider";
import { certificadosAdmin, paginaCertificado } from "@/lib/certificados";
import styles from "./AvaliacaoSubmissoesPainel.module.scss";
import estilos from "./CertificadosPainel.module.scss";

const iguais = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Tela de Certificados da edição (seção CERTIFICADOS): um modelo por tipo
// (aba Modelos) e a emissão/liberação/revogação (aba Emitidos) — ver
// backend/src/services/certificados.service.js.
export default function CertificadosPainel({ edicaoId, dadosIniciais }) {
  const { notificar } = useToast();
  const [dados, setDados] = useState(dadosIniciais);
  const [abaAtiva, setAbaAtiva] = useState("modelos");
  const [tipoAtivo, setTipoAtivo] = useState(dadosIniciais?.tipos[0]?.tipo);
  // Rascunho de cada tipo — trocar de tipo não perde o que foi editado.
  const [rascunhos, setRascunhos] = useState(() =>
    dadosIniciais
      ? Object.fromEntries(Object.entries(dadosIniciais.modelos).map(([tipo, modelo]) => [tipo, formDoModelo(modelo)]))
      : {}
  );

  // Layout padrão da edição por orientação: rascunho (com o texto de exemplo
  // só para a prévia) e orientação aberta na aba Layout padrão.
  const [orientacaoAtiva, setOrientacaoAtiva] = useState("PAISAGEM");
  const [rascunhosLayout, setRascunhosLayout] = useState(() =>
    dadosIniciais
      ? Object.fromEntries(
          Object.keys(dadosIniciais.layouts).map((o) => [
            o,
            formDoLayout(dadosIniciais.layouts[o], dadosIniciais.exemplosLayout[o].texto),
          ])
        )
      : {}
  );

  const recarregar = useCallback(async () => {
    try {
      setDados(await certificadosAdmin.listar(edicaoId));
    } catch (erro) {
      notificar(erro.message, "erro");
    }
  }, [edicaoId, notificar]);

  if (!dados) {
    return (
      <div className={styles.vazio}>
        <p>Não foi possível carregar os certificados.</p>
        <p className={styles.vazioApoio}>Recarregue a página para tentar de novo.</p>
      </div>
    );
  }

  function aoSalvarModelo(tipo, modelo) {
    setDados((atual) => ({ ...atual, modelos: { ...atual.modelos, [tipo]: modelo } }));
    setRascunhos((atual) => ({ ...atual, [tipo]: formDoModelo(modelo) }));
    recarregar();
  }

  function aoSalvarLayout(orientacao, layout) {
    setDados((atual) => ({ ...atual, layouts: { ...atual.layouts, [orientacao]: layout } }));
    setRascunhosLayout((atual) => ({
      ...atual,
      [orientacao]: formDoLayout(layout, dados.exemplosLayout[orientacao].texto),
    }));
    // Modelos ainda sem registro passam a seguir o layout padrão.
    setRascunhos((atual) =>
      Object.fromEntries(
        Object.entries(atual).map(([tipo, rascunho]) => [
          tipo,
          !dados.modelos[tipo]?.salvo && paginaCertificado(tipo).retrato === (orientacao === "RETRATO")
            ? { ...rascunho, usarLayoutPadrao: true }
            : rascunho,
        ])
      )
    );
    recarregar();
  }

  const layoutAlterado = (orientacao) =>
    !iguais(
      camposDoLayout(rascunhosLayout[orientacao]),
      camposDoLayout(formDoLayout(dados.layouts[orientacao], ""))
    );
  const layoutPadraoDe = (tipo) => dados.layouts[paginaCertificado(tipo).retrato ? "RETRATO" : "PAISAGEM"];
  // O formulário como sai no PDF: com o padrão ligado, o layout dele ("Copiar
  // layout" copia o que a pessoa vê, não os campos guardados).
  const rascunhoEfetivo = (tipo) => {
    const rascunho = rascunhoDe(tipo);
    const layout = layoutPadraoDe(tipo);
    return rascunho.usarLayoutPadrao && layout.salvo ? { ...rascunho, ...camposDoLayout(layout) } : rascunho;
  };

  // Categorias criadas depois do carregamento ainda não têm rascunho.
  const rascunhoDe = (tipo) => rascunhos[tipo] ?? formDoModelo(dados.modelos[tipo]);
  const alterado = (tipo) => !iguais(rascunhoDe(tipo), formDoModelo(dados.modelos[tipo]));
  // Categoria excluída enquanto era a aberta: volta ao primeiro tipo.
  const tipoVisivel = dados.modelos[tipoAtivo] ? tipoAtivo : dados.tipos[0]?.tipo;

  return (
    <div className={styles.pagina}>
      <div className={styles.cabecalho}>
        <div>
          <h1 className={styles.titulo}>Certificados</h1>
          <p className={styles.descricao}>
            Configure o modelo de cada tipo de certificado, gere os certificados de quem tem direito e libere o
            download na área do participante. Cada certificado tem um QR code que leva à validação pública. A carta
            de aceite dos trabalhos aprovados fica em Submissões › Carta de aceite.
          </p>
        </div>
      </div>

      <div className={styles.abas} role="tablist" aria-label="Seções dos certificados">
        {[
          { chave: "modelos", rotulo: "Modelos" },
          { chave: "layout", rotulo: "Layout padrão" },
          { chave: "emitidos", rotulo: `Emitidos (${dados.certificados.length})` },
          { chave: "equipe", rotulo: `Equipe do evento (${dados.equipe.length})` },
          { chave: "convidados", rotulo: `Convidados das atividades (${dados.convidados.length})` },
        ].map((aba) => (
          <button
            key={aba.chave}
            type="button"
            role="tab"
            aria-selected={abaAtiva === aba.chave}
            tabIndex={abaAtiva === aba.chave ? 0 : -1}
            className={`${styles.aba} ${abaAtiva === aba.chave ? styles.abaAtiva : ""}`}
            onClick={() => setAbaAtiva(aba.chave)}
          >
            {aba.rotulo}
          </button>
        ))}
      </div>

      {abaAtiva === "modelos" ? (
        <>
          <div className={estilos.gruposTipos}>
            {[
              { rotulo: null, tipos: dados.tipos.filter((t) => !t.categoria) },
              { rotulo: "Certificados extras da equipe", tipos: dados.tipos.filter((t) => t.categoria) },
            ]
              .filter((grupo) => grupo.tipos.length > 0)
              .map((grupo) => (
                <div key={grupo.rotulo || "fixos"}>
                  {grupo.rotulo && <p className={estilos.rotuloGrupoTipos}>{grupo.rotulo}</p>}
                  <div className={estilos.seletorTipos} role="group" aria-label={grupo.rotulo || "Tipo de certificado"}>
                    {grupo.tipos.map(({ tipo, rotulo }) => (
                      <button
                        key={tipo}
                        type="button"
                        aria-pressed={tipoVisivel === tipo}
                        className={`${estilos.opcaoTipo} ${tipoVisivel === tipo ? estilos.opcaoTipoAtiva : ""}`}
                        onClick={() => setTipoAtivo(tipo)}
                      >
                        {rotulo}
                        {alterado(tipo) && (
                          <span className={estilos.indicadorAlterado} aria-label="(alterações não salvas)">
                            •
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
          </div>

          <ModeloCertificadoForm
            key={tipoVisivel}
            edicaoId={edicaoId}
            tipo={tipoVisivel}
            form={rascunhoDe(tipoVisivel)}
            alterarForm={(novo) => setRascunhos((atual) => ({ ...atual, [tipoVisivel]: novo }))}
            modeloSalvo={dados.modelos[tipoVisivel]}
            alterado={alterado(tipoVisivel)}
            layoutPadrao={layoutPadraoDe(tipoVisivel)}
            marcadores={dados.marcadores[tipoVisivel]}
            exemplo={dados.exemplos[tipoVisivel]}
            simulacoes={dados.simulacoes?.[tipoVisivel]}
            atividadesExemploVerso={dados.atividadesExemploVerso}
            criterioPresenca={dados.criterioPresenca}
            outrosTipos={dados.tipos
              .filter(({ tipo }) => tipo !== tipoVisivel)
              .map(({ tipo, rotulo }) => ({ tipo, rotulo, form: rascunhoEfetivo(tipo) }))}
            aoSalvar={(modelo) => aoSalvarModelo(tipoVisivel, modelo)}
          />
        </>
      ) : abaAtiva === "layout" ? (
        <>
          <p className={styles.textoApoio}>
            Um fundo, uma área de texto, uma tipografia e um QR code para a edição inteira. Cada modelo escolhe, na aba
            Modelos, se usa este layout padrão ou o próprio — trocar o fundo aqui atualiza todos os que o usam.
          </p>
          <div className={estilos.seletorTipos} role="group" aria-label="Orientação da página">
            {[
              { orientacao: "PAISAGEM", rotulo: "A4 paisagem (certificados)" },
              { orientacao: "RETRATO", rotulo: "A4 retrato (carta de aceite e declaração de monitoria)" },
            ].map(({ orientacao, rotulo }) => (
              <button
                key={orientacao}
                type="button"
                aria-pressed={orientacaoAtiva === orientacao}
                className={`${estilos.opcaoTipo} ${orientacaoAtiva === orientacao ? estilos.opcaoTipoAtiva : ""}`}
                onClick={() => setOrientacaoAtiva(orientacao)}
              >
                {rotulo}
                {layoutAlterado(orientacao) && (
                  <span className={estilos.indicadorAlterado} aria-label="(alterações não salvas)">
                    •
                  </span>
                )}
              </button>
            ))}
          </div>
          <ModeloCertificadoForm
            key={orientacaoAtiva}
            edicaoId={edicaoId}
            tipo={orientacaoAtiva === "RETRATO" ? "CARTA_ACEITE" : "PARTICIPACAO_EVENTO"}
            modoLayout
            form={rascunhosLayout[orientacaoAtiva]}
            alterarForm={(novo) => setRascunhosLayout((atual) => ({ ...atual, [orientacaoAtiva]: novo }))}
            modeloSalvo={dados.layouts[orientacaoAtiva]}
            alterado={layoutAlterado(orientacaoAtiva)}
            marcadores={dados.marcadores[orientacaoAtiva === "RETRATO" ? "CARTA_ACEITE" : "PARTICIPACAO_EVENTO"]}
            exemplo={dados.exemplosLayout[orientacaoAtiva].valores}
            aoSalvar={(layout) => aoSalvarLayout(orientacaoAtiva, layout)}
          />
        </>
      ) : abaAtiva === "emitidos" ? (
        <CertificadosEmitidosAba edicaoId={edicaoId} dados={dados} recarregar={recarregar} />
      ) : abaAtiva === "equipe" ? (
        <EquipeEventoAba
          edicaoId={edicaoId}
          equipe={dados.equipe}
          categorias={dados.categorias}
          recarregar={recarregar}
          aoAbrirModelo={(slot) => {
            setTipoAtivo(slot);
            setAbaAtiva("modelos");
          }}
        />
      ) : (
        <ConvidadosAtividadesAba edicaoId={edicaoId} convidados={dados.convidados} recarregar={recarregar} />
      )}
    </div>
  );
}
