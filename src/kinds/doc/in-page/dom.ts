type Child = Node | string;

export const element = <Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  props: Partial<HTMLElementTagNameMap[Tag]> & { readonly role?: string } = {},
  ...children: ReadonlyArray<Child>
): HTMLElementTagNameMap[Tag] => {
  const made = document.createElement(tag);
  Object.assign(made, props);
  made.append(...children);
  return made;
};

export const icon = (path: string) => {
  const holder = element("span", { className: "icon" });
  holder.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="${path}"/></svg>`;
  return holder;
};

export const button = (label: string, face: Child, onClick: () => void) => {
  const made = element("button", { type: "button", ariaLabel: label, title: label }, face);
  made.addEventListener("mousedown", (event) => event.preventDefault());
  made.addEventListener("click", onClick);
  return made;
};
