import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Mail,
  LockKeyhole,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  UserRound,
  LoaderCircle,
  ArrowLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { getAccount } from "@/lib/account.functions";
import { accountHome } from "@/lib/auth-model";
import { useAccount } from "./AuthProvider";

/** Símbolo da marca: pétala/lotus minimalista desenhada em SVG. */
export function EssentraMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true" fill="none">
      <path
        d="M24 6c3.6 5.4 5.4 10.2 5.4 14.4 0 3.4-1 6.5-2.9 9.2L24 33l-2.5-3.4c-1.9-2.7-2.9-5.8-2.9-9.2C18.6 16.2 20.4 11.4 24 6Z"
        fill="currentColor"
        opacity="0.95"
      />
      <path
        d="M10 20c5.5 1 9.8 3.4 12.7 7.2 1.7 2.3 2.8 5 3.2 8l.5 4.2-4.2-.9c-3-.7-5.6-2.2-7.7-4.5C11.4 30.7 10.2 26 10 20Z"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M38 20c-5.5 1-9.8 3.4-12.7 7.2-1.7 2.3-2.8 5-3.2 8l-.5 4.2 4.2-.9c3-.7 5.6-2.2 7.7-4.5 2.3-3.3 3.5-8 3.5-14Z"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Wordmark ESSENTRA — wordmark serifado com símbolo e tagline opcional. */
export function EssentraWordmark({
  tagline = "Escola de Reconstrução Emocional",
  size = "md",
}: {
  tagline?: string | null;
  size?: "md" | "lg";
}) {
  return (
    <div className={`es-brand ${size === "lg" ? "es-brand-lg" : ""}`}>
      <EssentraMark className={size === "lg" ? "h-16 w-16" : "h-10 w-10"} />
      <span className="es-brand-name">{size === "lg" ? "h-12 w-12" : "h-8 w-8"}</span>
      <span className="es-wordmark-name">ESSENTRA</span>
      {tagline && <span className="es-wordmark-tagline">{tagline}</span>}
    </div>
  );
}

type Mode = "login" | "signup" | "forgot" | "reset";

export function LoginScreen({ initialMode = "login" }: { initialMode?: Mode }) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);

  const { account } = useAccount();

  useEffect(() => {
    if (account) void navigate({ to: "/inicio", replace: true });
  }, [account, navigate]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    const form = event.currentTarget as HTMLFormElement;
    const email = (form.elements.namedItem("email") as HTMLInputElement).value;
    const password = (form.elements.namedItem("senha") as HTMLInputElement).value;
    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        setNotice("Conta criada com sucesso. Verifique seu e-mail.");
      } else if (mode === "forgot") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        setNotice("Link de recuperação enviado para seu e-mail.");
      } else if (mode === "reset") {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        setNotice("Senha redefinida com sucesso.");
        setMode("login");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        try {
          await getAccount();
        } catch {
          await supabase.auth.signOut();
          throw new Error("Não foi possível carregar sua conta.");
        }
        setNotice("Login realizado. Abrindo sua área…");
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      setError(
        message.includes("Invalid login")
          ? "E-mail ou senha incorretos."
          : message.includes("Email not confirmed")
            ? "Confirme seu e-mail antes de entrar."
            : message.includes("rate limit")
              ? "Aguarde um momento antes de tentar novamente."
              : message.includes("already registered")
                ? "Este e-mail já está cadastrado."
                : message || "Não foi possível continuar. Tente novamente.",
      );
    } finally {
      setBusy(false);
    }
  }

  function change(next: Mode) {
    setMode(next);
    setError(null);
    setNotice(null);
  }

  const title =
    mode === "signup"
      ? "Crie sua conta"
      : mode === "forgot"
        ? "Esqueceu sua senha?"
        : mode === "reset"
          ? "Nova senha"
          : "Acesse sua conta";

  return (
    <main className="es-auth">
      <div className="es-auth-stage" aria-hidden="true" />
      <section className="es-auth-brand" aria-label="ESSENTRA — Escola de Reconstrução Emocional">
        <EssentraWordmark size="lg" tagline="Escola de Reconstrução Emocional" />
        <blockquote className="es-auth-quote">
          <span className="es-auth-quote-mark" aria-hidden>
            “
          </span>
          Aqui você aprende, se reconstrói e volta a cuidar de quem realmente importa:{" "}
          <strong>VOCÊ</strong>.
        </blockquote>
        <p className="es-auth-byline">ESSENTRA · por Murilo Uckerman</p>
      </section>
      <section className="es-auth-panel" aria-label={title}>
        <div className="es-auth-panel-brand">
          <EssentraWordmark tagline={null} size="md" />
        </div>
        <h2>{title}</h2>
        <p className="es-auth-intro">
          {mode === "login"
            ? "Entre com seu e-mail e senha para continuar sua jornada."
            : mode === "signup"
              ? "Sua jornada de reconstrução começa aqui."
              : mode === "forgot"
                ? "Receba um link de recuperação no seu e-mail."
                : "Escolha uma nova senha para sua conta."}
        </p>
        <form onSubmit={submit} className="es-auth-form">
          {mode === "signup" && (
            <label className="es-auth-field">
              <UserRound />
              <input
                aria-label="Nome completo"
                placeholder="Nome completo"
                autoComplete="name"
                name="nome"
                required
                className="es-auth-input"
              />
            </label>
          )}
          <label className="es-auth-field">
            <Mail />
            <input
              aria-label="E-mail"
              placeholder="Seu e-mail"
              autoComplete="email"
              name="email"
              type="email"
              required
              className="es-auth-input"
            />
          </label>
          <label className="es-auth-field password">
            <LockKeyhole />
            <input
              aria-label="Senha"
              placeholder="Sua senha"
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              name="senha"
              type={showPassword ? "text" : "password"}
              required
              className="es-auth-input"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
              className="es-auth-toggle"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </label>
          {mode === "login" && (
            <div className="es-auth-options">
              <label className="es-auth-remember">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="es-auth-checkbox"
                />
                <span>Lembrar de mim</span>
              </label>
              <button type="button" onClick={() => change("forgot")} className="es-auth-link">
                Esqueci minha senha
              </button>
            </div>
          )}
          <Button type="submit" className="es-auth-submit" disabled={busy}>
            {busy ? <LoaderCircle className="h-4 w-4" /> : null}
            {mode === "login" ? "Entrar" : mode === "signup" ? "Criar conta" : mode === "forgot" ? "Enviar link" : "Redefinir senha"}
          </Button>
          {mode === "login" && (
            <div className="es-auth-footer">
              <p>Não tem conta?</p>
              <button type="button" onClick={() => change("signup")} className="es-auth-link">
                Criar conta de aluna
              </button>
            </div>
          )}
          {mode !== "login" && (
            <button type="button" onClick={() => change("login")} className="es-auth-back">
              <ArrowLeft className="h-4 w-4" />
              Voltar para o login
            </button>
          )}
        </form>
        {error && <p className="es-auth-error">{error}</p>}
        {notice && <p className="es-auth-notice">{notice}</p>}
        <div className="es-auth-trust">
          <div>
            <ShieldCheck />
            <span>
              Ambiente seguro<br />e protegido
            </span>
          </div>
          <div>
            <LockKeyhole />
            <span>
              Seus dados<br />criptografados
            </span>
          </div>
        </div>
      </section>
    </main>
  );
}
