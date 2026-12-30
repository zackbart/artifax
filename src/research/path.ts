export const isNamedBy = (wanted: string, path: string) =>
  path === wanted || (wanted.endsWith("/") && path.startsWith(wanted));
