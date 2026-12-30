const LIBRARIES = ["https://cdnjs.cloudflare.com/", "https://cdn.jsdelivr.net/npm/", "https://unpkg.com/"];

export const OUTSIDE = {
  script: [
    ...LIBRARIES,
    "https://cdn.jsdelivr.net/pyodide/",
    "https://cdn.tailwindcss.com/",
    "https://code.jquery.com/",
    "https://cdn.plot.ly/",
  ],
  style: [...LIBRARIES, "https://fonts.googleapis.com/"],
  font: [...LIBRARIES, "https://fonts.gstatic.com/"],
  media: [],
} satisfies Record<string, Array<string>>;

export const mayLoad = (kind: keyof typeof OUTSIDE, address: string) =>
  OUTSIDE[kind].some((prefix) => address.startsWith(prefix));
