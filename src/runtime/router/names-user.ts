/** Whether an address names a user, as in `user:password@host`. The scheme may be left out. */
export function namesUser(address: string): boolean {
  const [authority = ""] = address.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").split(/[/?#]/);
  if (authority.includes("@")) return true;
  // A browser also reads a user out of forms such as `https:user@host`.
  const url = URL.canParse(address) ? new URL(address) : undefined;
  return Boolean(url?.username || url?.password);
}
