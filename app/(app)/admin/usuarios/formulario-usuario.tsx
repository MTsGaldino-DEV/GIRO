"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { criarUsuario, type Acao } from "./acoes";
import { MensagemErro } from "@/components/aviso";
import type { Supervisor } from "@/lib/tipos";

function Botao() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn--primary w-full" disabled={pending} aria-busy={pending}>
      {pending ? "Criando…" : "Criar acesso"}
    </button>
  );
}

export function FormularioUsuario({ supervisores }: { supervisores: Supervisor[] }) {
  const [estado, acao] = useActionState<Acao | null, FormData>(criarUsuario, null);
  const [papel, setPapel] = useState<"supervisor" | "admin">("supervisor");

  return (
    // Tablet: duas colunas (o cartão ocupa a largura toda). Desktop largo: uma, ao lado da lista.
    <form action={acao} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
      <div>
        <label className="label" htmlFor="nome-usuario">Nome</label>
        <input id="nome-usuario" name="nome" className="field" required minLength={3} />
      </div>

      <div>
        <label className="label" htmlFor="email-usuario">E-mail</label>
        <input
          id="email-usuario"
          name="email"
          type="email"
          className="field"
          required
          autoCapitalize="off"
          placeholder="nome@engelmig.com.br"
        />
      </div>

      <div>
        <label className="label" htmlFor="senha-usuario">Senha temporária</label>
        <input
          id="senha-usuario"
          name="senha"
          type="text"
          className="field"
          required
          minLength={8}
          placeholder="Mínimo de 8 caracteres"
        />
      </div>

      <div>
        <label className="label" htmlFor="papel-usuario">Papel</label>
        <select
          id="papel-usuario"
          name="papel"
          className="field"
          value={papel}
          onChange={(e) => setPapel(e.target.value as typeof papel)}
        >
          <option value="supervisor">Operação</option>
          <option value="admin">Admin</option>
        </select>
      </div>

      {papel === "supervisor" && (
        <div>
          <label className="label" htmlFor="supervisor-usuario">Supervisor vinculado (opcional)</label>
          <select id="supervisor-usuario" name="supervisor_id" className="field">
            <option value="">Todas as equipes</option>
            {supervisores.map((s) => (
              <option key={s.id} value={s.id}>{s.nome}</option>
            ))}
          </select>
          <p className="text-caption text-ink-faint mt-1">
            Deixe em branco para quem acompanha todas as equipes. Sem registro em Supervisores ainda?
            Cadastre em <a href="/qsms/supervisores">Supervisores</a> primeiro.
          </p>
        </div>
      )}

      <div className="sm:col-span-2 xl:col-span-1 grid gap-3">
        <Botao />

        {estado?.ok && <p role="status" className="text-label text-ink-muted m-0">{estado.mensagem}</p>}
        {estado && !estado.ok && <MensagemErro>{estado.erro}</MensagemErro>}
      </div>
    </form>
  );
}
