export function loginErrorKey(error: unknown): string {
  const failure = error as { response?: { status?: number }; code?: string } | null;
  const status = failure?.response?.status;
  if (status === 423) return "ACCOUNT LOCKED - TOO MANY FAILED ATTEMPTS. TRY AGAIN IN 15 MINUTES";
  if (status === 429) return "TOO MANY ATTEMPTS - SLOW DOWN AND RETRY SHORTLY";
  if (status !== undefined && status >= 500 && status < 600) {
    return "LOGIN SERVICE UNAVAILABLE - TRY AGAIN SHORTLY";
  }
  if (status === undefined && ["ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT"].includes(failure?.code ?? "")) {
    return "CANNOT REACH LOGIN SERVICE - CHECK YOUR CONNECTION";
  }
  return "AUTHENTICATION FAILED";
}
