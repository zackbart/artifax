import type { Words } from "../artifacts/model.ts";
import type { Anchor } from "../comments/model.ts";

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Watched {
  readonly id: string;
  readonly anchor: Anchor;
}

export interface Place {
  readonly id: string;
  readonly rect: Rect | null;
  readonly hidden: boolean;
  readonly changed: boolean;
  readonly elsewhere?: boolean;
}

export type DocState = "saved" | "saving" | "failed";

export type ToPage =
  | { readonly artifax: "watch"; readonly watched: ReadonlyArray<Watched> }
  | { readonly artifax: "pick"; readonly on: boolean }
  | { readonly artifax: "write"; readonly on: boolean }
  | { readonly artifax: "attempt"; readonly text: string }
  | { readonly artifax: "letGo"; readonly keep: boolean }
  | { readonly artifax: "hello" }
  | { readonly artifax: "present"; readonly on: boolean }
  | { readonly artifax: "print" }
  | { readonly artifax: "editDoc"; readonly isNew: boolean }
  | { readonly artifax: "docSaved"; readonly answer: "saved" | "changed" | "failed"; readonly by?: string }
  | { readonly artifax: "docRenamed"; readonly isSaved: boolean }
  | { readonly artifax: "docChanged"; readonly by: string; readonly title: string; readonly address: string }
  | {
      readonly artifax: "docBrand";
      readonly href: string | null;
      readonly fonts: string | null;
      readonly address: string;
      readonly version: string;
    }
  | { readonly artifax: "pictureAdded"; readonly path: string | null; readonly address: string }
  | { readonly artifax: "reveal"; readonly id: string };

export type FromPage =
  | { readonly artifax: "ready"; readonly page: string; readonly view: string; readonly parts: ReadonlyArray<string> }
  | { readonly artifax: "at"; readonly view: string }
  | { readonly artifax: "leave" }
  | { readonly artifax: "here" }
  | { readonly artifax: "places"; readonly places: ReadonlyArray<Place>; readonly inFrames?: boolean }
  | { readonly artifax: "hover"; readonly rect: Rect | null }
  | { readonly artifax: "picked"; readonly anchor: Anchor; readonly view: string | undefined }
  | { readonly artifax: "chosen"; readonly words: Words; readonly shown: string }
  | { readonly artifax: "cancelled" }
  | { readonly artifax: "saveDoc"; readonly was: string; readonly now: string }
  | { readonly artifax: "renameDoc"; readonly title: string }
  | { readonly artifax: "addPicture"; readonly name: string; readonly bytes: ArrayBuffer }
  | { readonly artifax: "docState"; readonly state: DocState };
