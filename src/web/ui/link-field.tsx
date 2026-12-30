import { Input } from "@base-ui/react/input";

export function LinkField({ label, link }: { readonly label: string; readonly link: string }) {
  return (
    <Input className="link-field" aria-label={label} readOnly value={link} onFocus={(event) => event.target.select()} />
  );
}
