export const personName = (email: string) => email.split("@", 1)[0] ?? email;
