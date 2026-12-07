"use client";

import { useState } from "react";
import Botao from "@/components/forms/Botao";
import CampoRichText from "@/components/forms/CampoRichText";
import Modal from "../Modal";
import CampoTexto from "../CampoTexto";
import CampoArea from "../CampoArea";
import CampoSelecao from "../CampoSelecao";
import { useToast } from "../ToastProvider";
import { apiClient } from "@/lib/apiClient";
import { LICENCAS_ANAIS, richTextOuNulo } from "@/lib/anais";
import { gerarSlug } from "@/lib/slug";
import { paraNumeroRomano } from "@/lib/romanos";
import { extrairErros, volumeAnaisAnteriorSchema } from "@/lib/validacao";
import styles from "../EdicaoForm.module.scss";

function formInicial(volume) {
  return {
    numeroEdicao: volume?.numeroEdicao ? String(volume.numeroEdicao) : "",
    slug: volume?.slug || "",
    titulo: volume?.titulo || "",
    subtitulo: volume?.subtitulo || "",
    anoEvento: volume?.anoEvento ? String(volume.anoEvento) : "",
    anoPublicacao: volume?.anoPublicacao ? String(volume.anoPublicacao) : "",
    localPublicacao: volume?.localPublicacao || "",
    editora: volume?.editora || "",
    organizadores: (volume?.organizadores || []).join("\n"),
    isbn: volume?.isbn || "",
    licenca: volume?.licenca || "CC_BY_NC_ND",
    apresentacao: volume?.apresentacao || "",
  };
}

// Mesmo padrão do slug das edições (EdicaoForm): "iii-narrativas".
function slugDoNumero(numero) {
  const valor = Number(numero);
  return Number.isInteger(valor) && valor > 0 ? `${gerarSlug(paraNumeroRomano(valor))}-narrativas` : "";
}

// Cadastro/edição de um volume dos Anais anterior ao sistema. O PDF é
// enviado à parte, na lista (AnaisPeriodicoAba).
export default function VolumeAnaisAnteriorForm({ volume, aoFechar, aoSalvar }) {
  const { notificar } = useToast();
  const [form, setForm] = useState(() => formInicial(volume));
  const [erros, setErros] = useState({});
  const [salvando, setSalvando] = useState(false);
  const [slugTocado, setSlugTocado] = useState(Boolean(volume?.slug));
  const idFormulario = "form-volume-anais";

  function alterar(campo, valor) {
    setForm((atual) => {
      const novo = { ...atual, [campo]: valor };
      if (campo === "numeroEdicao" && !slugTocado) novo.slug = slugDoNumero(valor);
      return novo;
    });
    if (campo === "slug") setSlugTocado(true);
    if (erros[campo]) setErros((atual) => ({ ...atual, [campo]: undefined }));
  }

  async function salvar(evento) {
    evento.preventDefault();
    const dados = {
      ...form,
      slug: form.slug.trim().toLowerCase(),
      organizadores: form.organizadores
        .split("\n")
        .map((nome) => nome.trim())
        .filter(Boolean),
      apresentacao: richTextOuNulo(form.apresentacao),
    };
    const resultado = volumeAnaisAnteriorSchema.safeParse(dados);
    if (!resultado.success) {
      setErros(extrairErros(resultado));
      notificar("Revise os campos destacados.", "erro");
      return;
    }
    setErros({});
    setSalvando(true);
    try {
      const corpo = {
        ...dados,
        anoEvento: dados.anoEvento || null,
        anoPublicacao: dados.anoPublicacao || null,
      };
      const resposta = volume
        ? await apiClient.put(`/anais-periodico/volumes/${volume.id}`, corpo)
        : await apiClient.post("/anais-periodico/volumes", corpo);
      notificar(resposta.mensagem);
      await aoSalvar();
    } catch (erro) {
      notificar(erro.message, "erro");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Modal
      titulo={volume ? "Editar volume" : "Adicionar volume anterior"}
      onFechar={aoFechar}
      largo
      telaCheiaNoCelular
      rodape={
        <>
          <Botao type="button" variante="secundario" onClick={aoFechar}>
            Cancelar
          </Botao>
          <Botao type="submit" form={idFormulario} carregando={salvando}>
            Salvar volume
          </Botao>
        </>
      }
    >
      <form id={idFormulario} className={styles.camposSecao} onSubmit={salvar} noValidate>
        <div className={styles.linha}>
          <CampoTexto
            id="volume-numero"
            rotulo="Número da edição"
            inputMode="numeric"
            value={form.numeroEdicao}
            placeholder="3"
            onChange={(e) => alterar("numeroEdicao", e.target.value.replace(/\D/g, ""))}
            erro={erros.numeroEdicao}
          />
          <CampoTexto
            id="volume-slug"
            rotulo="Endereço (/anais/…)"
            value={form.slug}
            placeholder="iii-narrativas"
            maxLength={80}
            onChange={(e) => alterar("slug", e.target.value)}
            erro={erros.slug}
          />
        </div>
        <CampoTexto
          id="volume-titulo"
          rotulo="Título"
          value={form.titulo}
          maxLength={300}
          onChange={(e) => alterar("titulo", e.target.value)}
          erro={erros.titulo}
        />
        <CampoTexto
          id="volume-subtitulo"
          rotulo="Subtítulo (opcional)"
          value={form.subtitulo}
          maxLength={300}
          onChange={(e) => alterar("subtitulo", e.target.value)}
          erro={erros.subtitulo}
        />
        <div className={styles.linha}>
          <CampoTexto
            id="volume-ano-evento"
            rotulo="Ano do evento"
            inputMode="numeric"
            value={form.anoEvento}
            maxLength={4}
            onChange={(e) => alterar("anoEvento", e.target.value.replace(/\D/g, ""))}
            erro={erros.anoEvento}
          />
          <CampoTexto
            id="volume-ano-publicacao"
            rotulo="Ano de publicação"
            inputMode="numeric"
            value={form.anoPublicacao}
            maxLength={4}
            onChange={(e) => alterar("anoPublicacao", e.target.value.replace(/\D/g, ""))}
            erro={erros.anoPublicacao}
          />
        </div>
        <div className={styles.linha}>
          <CampoTexto
            id="volume-editora"
            rotulo="Editora (opcional)"
            value={form.editora}
            maxLength={200}
            onChange={(e) => alterar("editora", e.target.value)}
            erro={erros.editora}
          />
          <CampoTexto
            id="volume-local"
            rotulo="Local de publicação (opcional)"
            value={form.localPublicacao}
            maxLength={120}
            onChange={(e) => alterar("localPublicacao", e.target.value)}
            erro={erros.localPublicacao}
          />
        </div>
        <CampoArea
          id="volume-organizadores"
          rotulo="Organização (um nome por linha)"
          linhas={3}
          value={form.organizadores}
          onChange={(e) => alterar("organizadores", e.target.value)}
          erro={Object.entries(erros).find(([chave]) => chave.startsWith("organizadores"))?.[1]}
        />
        <div className={styles.linha}>
          <CampoTexto
            id="volume-isbn"
            rotulo="ISBN (opcional)"
            value={form.isbn}
            maxLength={30}
            onChange={(e) => alterar("isbn", e.target.value)}
            erro={erros.isbn}
          />
          <CampoSelecao
            id="volume-licenca"
            rotulo="Licença"
            value={form.licenca}
            onChange={(e) => alterar("licenca", e.target.value)}
            erro={erros.licenca}
          >
            {Object.entries(LICENCAS_ANAIS).map(([valor, licenca]) => (
              <option key={valor} value={valor}>
                {licenca.sigla}
              </option>
            ))}
          </CampoSelecao>
        </div>
        <CampoRichText
          id="volume-apresentacao"
          rotulo="Apresentação (opcional)"
          value={form.apresentacao}
          onChange={(valor) => alterar("apresentacao", valor)}
          erro={erros.apresentacao}
          ferramentas={["titulos", "negrito", "italico", "lista", "listaNumerada", "link"]}
          permitirTabela
        />
      </form>
    </Modal>
  );
}
