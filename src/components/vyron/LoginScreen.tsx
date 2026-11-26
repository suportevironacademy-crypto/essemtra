import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Mail,
  LockKeyhole,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  ChartNoAxesColumnIncreasing,
  UserRound,
  LoaderCircle,
  ArrowLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { getAccount } from "@/lib/account.functions";
import { accountHome } from "@/lib/auth-model";
import { useAccount } from "./AuthProvider";
import logo from "@/assets/login-logo.png.asset.json";
import marca from "@/assets/login-marca.png.asset.json";
import officeAsset from "@/assets/login-fundo.png.asset.json";
const office = officeAsset.url;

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
    <main className="vyron-auth">
      <img
        className="vyron-auth-background"
        src={office}
        alt="Escritório de estudos com iluminação vermelha e vista para a cidade"
        width={1536}
        height={1024}
      />
      <div className="vyron-auth-shade" />
      <section className="vyron-auth-brand" aria-label="ESSENTRA — Escola de Reconstrução Emocional">
        <img
          src={marca.url}
          alt="ESSENTRA. Escola de Reconstrução Emocional por Murilo Uckerman. Aqui você aprende, se reconstrói e volta a cuidar de quem realmente importa."
          width={1122}
          height={1402}
          className="vyron-auth-brand-art"
        />
      </section>
      <section className="vyron-auth-panel" aria-label={title}>
        <img
          src={logo.url}
          alt="ESSENTRA — Escola de Reconstrução Emocional"
          width={410}
          height={240}
          className="vyron-auth-form-logo"
        />
        <h2>{title}</h2>
        <p className="vyron-auth-intro">
          {mode === "login"
            ? "Entre com seu e-mail e senha. Sua área será aberta automaticamente."
            : mode === "signup"
              ? "Sua jornada de reconstrução começa aqui."
              : mode === "forgot"
                ? "Receba um link de recuperação no seu e-mail."
                : "Escolha uma nova senha para sua conta."}
        </p>
        <form onSubmit={submit} className="vyron-auth-form">
          {mode === "signup" && (
            <label className="vyron-auth-field">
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
            <label className="vyron-auth-field">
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
            <label className="vyron-auth-field">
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
            <div className="vyron-auth-options">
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
            <p role="alert" className="vyron-auth-error">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="vyron-auth-notice">
              {notice}
            </p>
          )}
          <Button
            type="submit"
            disabled={busy || (mode === "reset" && !recovery)}
            className="vyron-auth-submit"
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
            <div className="vyron-auth-divider">
              <span />
              ou
              <span />
            </div>
            <Button
              variant="outline"
              className="vyron-auth-secondary"
              onClick={() => change("signup")}
            >
              Criar conta de aluno
            </Button>
          </>
        ) : (
          <Button variant="ghost" className="vyron-auth-back" onClick={() => change("login")}>
            <ArrowLeft />
            Voltar para o login
          </Button>
        )}
        <div className="vyron-auth-trust">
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
              criptografados
            </span>
          </div>
          <div>
            <ChartNoAxesColumnIncreasing />
            <span>
              Plataforma estável
              <br />e de alta performance
            </span>
          </div>
        </div>
      </section>
    </main>
  );
}
