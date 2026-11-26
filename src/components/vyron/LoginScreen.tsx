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

// ---------------------------------------------------------------------------
// ESSENTRA login — identidade própria (brief item 2): palco preto absoluto,
// assinatura vermelha, wordmark serifado. Sem dependência de assets externos
// (os PNGs hospedados no Lovable davam 404 fora do editor).
// ---------------------------------------------------------------------------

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
      <div className="es-brand-name">ESSENTRA</div>
      {tagline && <div className="es-brand-tagline">{tagline}</div>}
    </div>
  );
}

type Mode = "login" | "signup" | "forgot" | "reset";

export function LoginScreen({ initialMode = "login" }: { initialMode?: Mode }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [visible, setVisible] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [recovery, setRecovery] = useState(false);
  const { account } = useAccount();
  const navigate = useNavigate();
  useEffect(() => {
    if (initialMode === "reset")
      setRecovery(new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery");
  }, [initialMode]);
  useEffect(() => {
    if (account && mode === "login")
      void navigate({ to: accountHome(account.roles), replace: true });
  }, [account, mode, navigate]);
  function change(next: Mode) {
    setMode(next);
    setNotice("");
    setError("");
    setPassword("");
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    setBusy(true);
    try {
      if (mode === "forgot") {
        const result = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (result.error) throw result.error;
        setNotice(
          "Se este e-mail estiver cadastrado, você receberá um link para redefinir sua senha.",
        );
      } else if (mode === "reset") {
        if (!recovery) throw new Error("Abra o link de recuperação enviado ao seu e-mail.");
        const result = await supabase.auth.updateUser({ password });
        if (result.error) throw result.error;
        await supabase.auth.signOut();
        setRecovery(false);
        change("login");
        setNotice("Senha atualizada. Entre com sua nova senha.");
      } else if (mode === "signup") {
        const result = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin, data: { display_name: name.trim() } },
        });
        if (result.error) throw result.error;
        if (!result.data.session)
          setNotice("Confira seu e-mail e confirme o cadastro para acessar sua conta.");
        else {
          change("login");
          setNotice("Conta criada com sucesso.");
        }
      } else {
        localStorage.setItem("vyron-remember", String(remember));
        sessionStorage.setItem("vyron-session-tab", "active");
        const result = await supabase.auth.signInWithPassword({ email, password });
        if (result.error) throw result.error;
        try {
          await getAccount();
        } catch (accountError) {
          await supabase.auth.signOut();
          throw accountError;
        }
        setNotice("Login realizado. Abrindo sua área...");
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
      {/* Fundo: palco preto com halo vermelho cinematográfico (CSS puro) */}
      <div className="es-auth-stage" aria-hidden="true" />

      {/* Coluna da marca */}
      <section className="es-auth-brand" aria-label="ESSENTRA — Escola de Reconstrução Emocional">
        <EssentraWordmark size="lg" />
        <blockquote className="es-auth-quote">
          <span className="es-auth-quote-mark" aria-hidden>
            “
          </span>
          Aqui você aprende, se reconstrói e volta a cuidar de quem realmente importa:{" "}
          <strong>VOCÊ</strong>.
        </blockquote>
        <p className="es-auth-byline">Escola de Reconstrução Emocional · por Murilo Uckerman</p>
      </section>

      {/* Painel do formulário */}
      <section className="es-auth-panel" aria-label={title}>
        <div className="es-auth-panel-brand">
          <EssentraWordmark tagline={null} />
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
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          {mode !== "reset" && (
            <label className="es-auth-field">
              <Mail />
              <input
                aria-label="E-mail"
                type="email"
                placeholder="E-mail"
                autoComplete="email"
                required
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          )}
          {mode !== "forgot" && (
            <label className="es-auth-field">
              <LockKeyhole />
              <input
                aria-label={mode === "reset" ? "Nova senha" : "Senha"}
                type={visible ? "text" : "password"}
                placeholder={mode === "reset" ? "Nova senha" : "Senha"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
                minLength={mode === "login" ? 1 : 8}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
                title={visible ? "Ocultar senha" : "Mostrar senha"}
                onClick={() => setVisible((v) => !v)}
              >
                {visible ? <Eye /> : <EyeOff />}
              </Button>
            </label>
          )}
          {mode === "login" && (
            <div className="es-auth-options">
              <label>
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                />
                Lembrar de mim
              </label>
              <Button type="button" variant="link" onClick={() => change("forgot")}>
                Esqueci minha senha?
              </Button>
            </div>
          )}
          {error && (
            <p role="alert" className="es-auth-error">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="es-auth-notice">
              {notice}
            </p>
          )}
          <Button
            type="submit"
            disabled={busy || (mode === "reset" && !recovery)}
            className="es-auth-submit"
          >
            {busy ? (
              <LoaderCircle className="animate-spin" />
            ) : (
              <>
                {mode === "login"
                  ? "Entrar"
                  : mode === "signup"
                    ? "Criar conta"
                    : mode === "forgot"
                      ? "Enviar link"
                      : "Salvar nova senha"}
                <ArrowRight />
              </>
            )}
          </Button>
        </form>
        {mode === "login" ? (
          <>
            <div className="es-auth-divider">
              <span />
              ou
              <span />
            </div>
            <Button
              variant="outline"
              className="es-auth-secondary"
              onClick={() => change("signup")}
            >
              Criar conta de aluna
            </Button>
          </>
        ) : (
          <Button variant="ghost" className="es-auth-back" onClick={() => change("login")}>
            <ArrowLeft />
            Voltar para o login
          </Button>
        )}
        <div className="es-auth-trust">
          <div>
            <ShieldCheck />
            <span>
              Ambiente seguro
              <br />e protegido
            </span>
          </div>
          <div>
            <LockKeyhole />
            <span>
              Seus dados
              <br />
              privados
            </span>
          </div>
        </div>
      </section>
    </main>
  );
}
