import type { ReactElement } from "react";
import { Navigate, useLocation } from "react-router-dom";

import { useT } from "../i18n";
import { useAuth, type AuthRole } from "../contexts/AuthContext";

export function ProtectedRoute({ children, requiredRole }: { children: ReactElement; requiredRole?: AuthRole }) {
  const t = useT();
  const { isAuthenticated, hasRole, isInitializing } = useAuth();
  const location = useLocation();

  if (isInitializing) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center p-4">
        <div className="rounded-sm border border-terminal-border bg-terminal-panel px-4 py-3 text-xs text-terminal-muted">
          {t("Restoring workspace...")}
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (requiredRole && !hasRole(requiredRole)) {
    return <Navigate to="/" replace />;
  }

  return children;
}
