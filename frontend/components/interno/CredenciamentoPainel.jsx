"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calendar, ScanLine, Settings2 } from "lucide-react";
import CredenciarAba from "./CredenciarAba";
import CredenciadosAba from "./CredenciadosAba";
import CredenciamentoAtividadesAba from "./CredenciamentoAtividadesAba";
import CredenciamentoQrCodesAba from "./CredenciamentoQrCodesAba";
import CredenciamentoListasAba from "./CredenciamentoListasAba";
import CrachaEmailAba from "./CrachaEmailAba";
import { useToast } from "./ToastProvider";
import { credenciamentoAdmin } from "@/lib/credenciamento";
import styles from "./AvaliacaoSubmissoesPainel.module.scss";
import estilos from "./CredenciamentoPainel.module.scss";

const ABAS = [
  { chave: "credenciar", rotulo: "Credenciar" },
  { chave: "credenciados", rotulo: "Credenciados" },
  { chave: "atividades", rotulo: "Atividades" },
  { chave: "qr", rotulo: "QR codes" },
  { chave: "emailCracha", rotulo: "Crachá por e-mail" },
  { chave: "listas", rotulo: "Listas impressas" },
];

// Tela de credenciamento da equipe (seção CREDENCIAMENTO), separada por
// tarefa: Credenciar (operação no dia — leitor de crachás e busca), Credenciados
// (tabela), Atividades (presença), QR codes (preparação: cartazes para
// autocredenciamento), Crachá por e-mail (preparação: manda a cada inscrito o
// QR do próprio crachá, para a véspera do evento) e Listas impressas (PDF de
// contingência sem internet). Regras em credenciamento.service.js.
//
// No celular esta tela é o que a equipe abre no dia, então ela entra pela
// pergunta do leitor — credenciar no evento ou presença em atividade — e as
// abas de gestão ficam atrás de "Ir para a gestão": seis abas de tabela e PDF
// não são o que se procura com uma fila na frente. No desktop nada muda.
export default function CredenciamentoPainel({ edicaoId, dadosIniciais }) {
  const router = useRouter();
  const { notificar } = useToast();
  const [abaAtiva, setAbaAtiva] = useState("credenciar");
  const [gestaoAberta, setGestaoAberta] = useState(false);
  const [inscricoes, setInscricoes] = useState(dadosIniciais?.inscricoes || []);

  if (!dadosIniciais) {
    return (
      <div className={styles.vazio}>
        <p>Não foi possível carregar o credenciamento.</p>
        <p className={styles.vazioApoio}>Recarregue a página para tentar de novo.</p>
      </div>
    );
  }

  // O leitor de crachás roda em outra tela (muitas vezes noutro aparelho):
  // ao voltar para as abas do evento, a lista é buscada de novo.
  function abrirAba(chave) {
    setAbaAtiva(chave);
    if (chave === "credenciar" || chave === "credenciados") {
      credenciamentoAdmin
        .listar(edicaoId)
        .then((dados) => setInscricoes(dados.inscricoes))
        .catch(() => {});
    }
  }

  function substituir(inscricao) {
    setInscricoes((atual) =>
      atual.some((item) => item.id === inscricao.id)
        ? atual.map((item) => (item.id === inscricao.id ? inscricao : item))
        : [...atual, inscricao]
    );
  }

  async function credenciarEmLote(usuarioIds) {
    try {
      const resposta = await credenciamentoAdmin.credenciarEmLote(edicaoId, usuarioIds);
      resposta.inscricoes.forEach(substituir);
      notificar(resposta.mensagem);
      router.refresh();
      return true;
    } catch (erro) {
      notificar(erro.message, "erro");
      return false;
    }
  }

  async function credenciar(usuarioId) {
    try {
      const resposta = await credenciamentoAdmin.credenciar(edicaoId, usuarioId);
      substituir(resposta.inscricao);
      notificar(resposta.mensagem);
      router.refresh();
      return true;
    } catch (erro) {
      notificar(erro.message, "erro");
      return false;
    }
  }

  async function desfazer(usuarioId) {
    try {
      const resposta = await credenciamentoAdmin.desfazer(edicaoId, usuarioId);
      substituir(resposta.inscricao);
      notificar(resposta.mensagem);
      router.refresh();
    } catch (erro) {
      notificar(erro.message, "erro");
    }
  }

  return (
    <div className={styles.pagina}>
      <div className={styles.cabecalho}>
        <div>
          <h1 className={styles.titulo}>Credenciamento</h1>
          <p className={styles.descricao}>Leia o crachá virtual dos participantes ou credencie pela busca.</p>
        </div>
        <Link href={`/equipe/edicoes/${edicaoId}/credenciamento`} className={`${estilos.linkPrimario} ${estilos.soDesktop}`}>
          <ScanLine size={18} strokeWidth={1.5} aria-hidden="true" />
          Abrir leitor de crachás
        </Link>
      </div>

      <div className={estilos.atalhosLeitor}>
        <Link href={`/equipe/edicoes/${edicaoId}/credenciamento?modo=evento`} className={estilos.atalho}>
          <ScanLine size={24} strokeWidth={1.5} aria-hidden="true" />
          <span className={estilos.atalhoTexto}>
            <strong>Credenciar no evento</strong>
            <span>A entrada de quem chega.</span>
          </span>
        </Link>
        <Link href={`/equipe/edicoes/${edicaoId}/credenciamento?modo=atividade`} className={estilos.atalho}>
          <Calendar size={24} strokeWidth={1.5} aria-hidden="true" />
          <span className={estilos.atalhoTexto}>
            <strong>Presença em atividade</strong>
            <span>A porta de uma oficina ou mesa.</span>
          </span>
        </Link>
        {!gestaoAberta && (
          <button type="button" className={estilos.linkGestao} onClick={() => setGestaoAberta(true)}>
            <Settings2 size={16} strokeWidth={1.5} aria-hidden="true" />
            Ir para a gestão
          </button>
        )}
      </div>

      <div className={`${estilos.gestao} ${gestaoAberta ? estilos.gestaoAberta : ""}`}>
      <div className={styles.abas} role="tablist" aria-label="Seções do credenciamento">
        {ABAS.map((aba) => (
          <button
            key={aba.chave}
            type="button"
            role="tab"
            aria-selected={abaAtiva === aba.chave}
            tabIndex={abaAtiva === aba.chave ? 0 : -1}
            className={`${styles.aba} ${abaAtiva === aba.chave ? styles.abaAtiva : ""}`}
            onClick={() => abrirAba(aba.chave)}
          >
            {aba.rotulo}
          </button>
        ))}
      </div>

      {abaAtiva === "credenciar" && <CredenciarAba inscricoes={inscricoes} aoCredenciar={credenciar} />}
      {abaAtiva === "credenciados" && (
        <CredenciadosAba
          inscricoes={inscricoes}
          aoCredenciar={credenciar}
          aoCredenciarEmLote={credenciarEmLote}
          aoDesfazer={desfazer}
        />
      )}
      {abaAtiva === "atividades" && (
        <CredenciamentoAtividadesAba
          edicaoId={edicaoId}
          edicao={dadosIniciais.edicao}
          atividadesIniciais={dadosIniciais.atividades}
        />
      )}
      {abaAtiva === "qr" && (
        <CredenciamentoQrCodesAba
          edicaoId={edicaoId}
          edicao={dadosIniciais.edicao}
          temAtividades={dadosIniciais.atividades.length > 0}
        />
      )}
      {abaAtiva === "emailCracha" && <CrachaEmailAba edicaoId={edicaoId} />}
      {abaAtiva === "listas" && (
        <CredenciamentoListasAba edicaoId={edicaoId} temAtividades={dadosIniciais.atividades.length > 0} />
      )}
      </div>
    </div>
  );
}
