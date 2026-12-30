/** The one way components make elements. Text goes in as text, never as markup. */
type Child = Node | string | null | false;
type Props = {
  readonly class?: string;
  readonly label?: string;
  readonly act?: () => void;
  readonly attrs?: Readonly<Record<string, string>>;
};

export const h = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: readonly Child[]
): HTMLElementTagNameMap[K] => {
  const made = document.createElement(tag);
  if (props.class !== undefined) made.className = props.class;
  if (props.label !== undefined) made.setAttribute("aria-label", props.label);
  if (made instanceof HTMLButtonElement) made.type = "button";
  for (const [name, value] of Object.entries(props.attrs ?? {})) made.setAttribute(name, value);
  if (props.act !== undefined) made.addEventListener("click", props.act);
  for (const child of children) if (child !== null && child !== false) made.append(child);
  return made;
};
