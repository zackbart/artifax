import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { type BrandLink, listBrands, saidBy } from "./api.ts";
import { CHECK_EVERY_MS, didNotLoad } from "./loading.ts";
import { Button } from "./ui/button.tsx";

interface BrandPanelProps {
  readonly brand: BrandLink | null;
  readonly isDoc: boolean;
  readonly onChange: (brandId: string | null) => Promise<void>;
}

export function BrandPanel({ brand, isDoc, onChange }: BrandPanelProps) {
  const brands = useQuery({
    queryKey: ["brands"],
    queryFn: ({ signal }) => listBrands(signal),
    refetchInterval: ({ state }) => (state.status === "error" ? CHECK_EVERY_MS : false),
  });
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string>();

  const choose = async (wanted: string | null) => {
    if (saving || wanted === (brand?.id ?? null)) return;
    setSaving(true);
    setFailed(undefined);
    try {
      await onChange(wanted);
    } catch (error) {
      setFailed(saidBy(error) ?? "That didn't work. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside className="panel" aria-label="Brand kit">
      <div className="start">
        <p>Use a brand kit's colors and fonts here.</p>
        <p className="note">Changes to the brand kit show up right away.</p>
        {failed !== undefined && <p role="alert">{failed}</p>}
        {didNotLoad(brands) ? (
          <>
            <p role="alert">Brand kits didn't load.</p>
            <Button look="quiet" onClick={() => void brands.refetch()}>
              Try again
            </Button>
          </>
        ) : brands.data !== undefined ? (
          brands.data.length === 0 && brand === null ? (
            <p className="note">No brand kits yet. Ask your agent to make one from a brand's colors and fonts.</p>
          ) : (
            <ul className="brand-choices">
              <li>
                <Button look="quiet" pressed={brand === null} disabled={saving} onClick={() => void choose(null)}>
                  <span className="brand-name">None</span>
                  <span className="brand-hint">{isDoc ? "Plain artifax look" : "Page's own look"}</span>
                </Button>
              </li>
              {brands.data.map((kit) => (
                <li key={kit.id}>
                  <Button
                    look="quiet"
                    pressed={brand?.id === kit.id}
                    disabled={saving}
                    onClick={() => void choose(kit.id)}
                  >
                    <span className="brand-name">{kit.title}</span>
                    {kit.colors.length > 0 && (
                      <span className="brand-swatches" aria-hidden="true">
                        {kit.colors.map((color, index) => (
                          <span key={index} className="brand-swatch" style={{ background: color }} />
                        ))}
                      </span>
                    )}
                  </Button>
                </li>
              ))}
            </ul>
          )
        ) : null}
        {brand !== null && (
          <a className="brand-open" href={`/a/${brand.id}`}>
            Open brand kit
          </a>
        )}
      </div>
    </aside>
  );
}
