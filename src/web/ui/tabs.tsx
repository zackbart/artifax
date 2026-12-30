import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import type { ReactNode } from "react";

export interface TabOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
}

export function Tabs<Value extends string>(props: {
  readonly label: string;
  readonly options: ReadonlyArray<TabOption<Value>>;
  readonly value: Value;
  readonly onChange: (value: Value) => void;
  readonly children: ReactNode;
}) {
  return (
    <BaseTabs.Root value={props.value} onValueChange={(value: Value) => props.onChange(value)}>
      <BaseTabs.List className="tabs" aria-label={props.label}>
        {props.options.map((option) => (
          <BaseTabs.Tab key={option.value} value={option.value}>
            {option.label}
          </BaseTabs.Tab>
        ))}
      </BaseTabs.List>
      <BaseTabs.Panel value={props.value}>{props.children}</BaseTabs.Panel>
    </BaseTabs.Root>
  );
}
