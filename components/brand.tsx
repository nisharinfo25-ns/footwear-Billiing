import { Footprints } from "lucide-react";
import { cn } from "@/lib/cn";

export function BrandMark({
  name,
  logoUrl,
  compact = false,
  dark = false,
}: {
  name?: string | null;
  logoUrl?: string | null;
  compact?: boolean;
  dark?: boolean;
}) {
  return (
    <div className={cn("flex items-center gap-3", compact && "gap-2.5")}>
      <div
        className={cn(
          "flex shrink-0 items-center justify-center overflow-hidden rounded-md border",
          compact ? "h-9 w-9" : "h-11 w-11",
          dark ? "border-gold-500/30 bg-gold-500/10 text-gold-300" : "border-gold-300 bg-gold-50 text-gold-700",
        )}
      >
        {logoUrl ? (
          <img src={logoUrl} alt={name ?? "Company logo"} className="h-full w-full object-contain" />
        ) : (
          <Footprints className={compact ? "h-4.5 w-4.5" : "h-5 w-5"} />
        )}
      </div>
      <div className="min-w-0">
        <div
          className={cn(
            "truncate font-bold leading-tight",
            compact ? "text-[13px]" : "text-[15px]",
            dark ? "text-white" : "text-ink-900",
          )}
        >
          {name || "Footwear Billing Software"}
        </div>
        <div className={cn("text-[10px] font-semibold uppercase tracking-[0.14em]", dark ? "text-gold-400" : "text-gold-700")}>
          Wholesale Billing Suite
        </div>
      </div>
    </div>
  );
}
