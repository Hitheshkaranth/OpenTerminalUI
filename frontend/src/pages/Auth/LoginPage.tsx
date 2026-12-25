import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../../contexts/AuthContext";
import { useT } from "../../i18n";

export function LoginPage() {
  const t = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { login, isLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.includes("@")) {
      setError("Enter a valid email");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    try {
      await login(email, password);
      const redirectParam = new URLSearchParams(location.search).get("redirect");
      const target = redirectParam || (location.state as { from?: string } | undefined)?.from || "/equity/stocks";
      navigate(target, { replace: true });
    } catch {
      setError("Invalid credentials");
    }
  };

  return (
    <div className="mx-auto mt-16 max-w-md rounded border border-terminal-border bg-terminal-panel p-5">
      <h1 className="mb-4 text-lg font-semibold text-terminal-accent">{t("Login")}</h1>
      <form className="space-y-3" onSubmit={onSubmit}>
        <input className="w-full rounded border border-terminal-border bg-terminal-bg px-3 py-2 text-sm" placeholder={t("Email")} value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className="w-full rounded border border-terminal-border bg-terminal-bg px-3 py-2 text-sm" placeholder={t("Password")} type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error ? <div className="text-xs text-terminal-neg">{t(error)}</div> : null}
        <button disabled={isLoading} className="w-full rounded border border-terminal-accent px-3 py-2 text-sm text-terminal-accent disabled:opacity-60">
          {isLoading ? t("Signing in...") : t("Sign in")}
        </button>
      </form>
      <div className="mt-3 text-xs text-terminal-muted">
        {t("No account?")} <Link className="text-terminal-accent underline" to="/register">{t("Register")}</Link>
      </div>
    </div>
  );
}
