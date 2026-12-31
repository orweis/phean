"use client";

import { ImageUp, X } from "lucide-react";
import { useRef, useState, type CSSProperties } from "react";

import { setOpeningsBrandAction } from "@/app/w/[slug]/actions";
import { brandVariables, LOGO_PX } from "@/lib/brand";
import { OPENINGS_LIMITS } from "@/lib/openings";
import type { BrandSettings } from "@/server/domain/openings-brand";

import { ActionForm } from "../ui/action-form";
import { Button } from "../ui/button";
import { Field, Input } from "../ui/field";
import { SubmitButton } from "../ui/submit-button";
import { BrandMark } from "./brand-frame";

const HEX = /^#[0-9a-f]{6}$/i;

/** Draws any image the browser can read onto a canvas no larger than a logo needs, as a PNG: whatever else the file held stays behind. */
async function asLogo(file: File): Promise<string> {
  const address = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const [width, height] = [image.naturalWidth || LOGO_PX.width, image.naturalHeight || LOGO_PX.height];
    // An SVG has no size of its own to lose, so it is drawn as large as a logo may be.
    const fit = Math.min(LOGO_PX.width / width, LOGO_PX.height / height, file.type === "image/svg+xml" ? Infinity : 1);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * fit));
    canvas.height = Math.max(1, Math.round(height * fit));
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(address);
  }
}

/** The look of every public scheduling page in the workspace, with what a visitor will see beside it. */
export function BrandForm({ slug, brand }: { slug: string; brand: BrandSettings }) {
  const [name, setName] = useState(brand.name);
  const [url, setUrl] = useState(brand.url);
  const [color, setColor] = useState(brand.color);
  const [logo, setLogo] = useState(brand.logo);
  const [problem, setProblem] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const shown = HEX.test(color) ? color : "";

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <ActionForm action={setOpeningsBrandAction} workspace={slug} notice="Saved. Your pages show it now." analytics={{ event: "openings_brand_save", params: { has_logo: Boolean(logo), has_color: Boolean(shown) } }} className="space-y-4">
        <Field label="Name" htmlFor="brand-name" hint="Shown when there is no logo, and read out in its place.">
          <Input id="brand-name" name="name" value={name} onChange={(event) => setName(event.target.value)} maxLength={OPENINGS_LIMITS.brandName} placeholder="Acme" />
        </Field>
        <Field label="Website" htmlFor="brand-url" hint="Your logo links here.">
          <Input id="brand-url" name="url" value={url} onChange={(event) => setUrl(event.target.value)} maxLength={OPENINGS_LIMITS.brandUrl} inputMode="url" placeholder="acme.com" />
        </Field>
        <Field label="Color" htmlFor="brand-color" hint="For buttons and open days. Phean adjusts it where text would be hard to read.">
          <span className="flex items-center gap-2">
            <input
              type="color"
              aria-label="Pick a color"
              value={shown || "#4f46a5"}
              onChange={(event) => setColor(event.target.value)}
              className="size-9 shrink-0 cursor-pointer rounded-md border border-edge bg-panel p-1"
            />
            <Input id="brand-color" name="color" value={color} onChange={(event) => setColor(event.target.value)} pattern="#[0-9a-fA-F]{6}" maxLength={7} placeholder="#1b3df2" title="# and six hex digits" className="max-w-32 font-mono" />
          </span>
        </Field>
        <div>
          <p className="text-xs font-semibold text-ink-2">Logo</p>
          {/* Sent only when it changed; empty takes it off. */}
          {logo !== brand.logo && <input type="hidden" name="logo" value={logo?.replace(/^data:image\/png;base64,/, "") ?? ""} />}
          <input
            ref={file}
            type="file"
            aria-label="Logo file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="sr-only"
            tabIndex={-1}
            onChange={async (event) => {
              const [picked] = event.target.files ?? [];
              event.target.value = "";
              if (!picked) return;
              const made = await asLogo(picked).catch(() => null);
              const fits = made !== null && made.length <= OPENINGS_LIMITS.logo;
              setProblem(fits ? "" : made ? "That image is too detailed for a logo. Try a simpler one." : "Phean can't read that image. Try a PNG, JPEG, WebP or SVG.");
              if (fits) setLogo(made);
            }}
          />
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={() => file.current?.click()}>
              <ImageUp aria-hidden />
              {logo ? "Replace logo" : "Choose logo"}
            </Button>
            {logo && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setLogo(null)}>
                <X aria-hidden />
                Remove
              </Button>
            )}
          </div>
          <p role="alert" className="mt-1.5 text-xs text-late-ink empty:hidden">
            {problem}
          </p>
        </div>
        <SubmitButton size="sm" variant="primary">
          Save
        </SubmitButton>
      </ActionForm>
      <figure aria-label="Preview" className="self-start rounded-lg bg-paper p-5" style={shown ? (brandVariables(shown) as CSSProperties) : undefined} data-brand-preview>
        <BrandMark name={name.trim()} url="" logo={logo} />
        <div className="space-y-3 rounded-lg bg-panel p-4 shadow-card">
          <p className="text-md font-semibold text-ink">Intro call</p>
          <div aria-hidden className="flex gap-1.5">
            {[11, 12, 13].map((day) => (
              <span key={day} className={day === 12 ? "flex size-10 items-center justify-center rounded-full bg-accent text-sm font-semibold text-on-accent" : "flex size-10 items-center justify-center rounded-full bg-accent-tint text-sm font-semibold text-accent-ink"}>
                {day}
              </span>
            ))}
          </div>
          <span aria-hidden className="inline-flex h-9 items-center rounded-full bg-accent px-4 text-sm font-semibold text-on-accent">
            Book it
          </span>
        </div>
        <figcaption className="mt-3 text-center text-xs text-muted">What visitors see</figcaption>
      </figure>
    </div>
  );
}
