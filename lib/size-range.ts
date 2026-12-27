/**
 * Footwear Size Range Parser
 * Examples:
 *  - "8*10"  -> ["8", "9", "10"]
 *  - "6*10"  -> ["6", "7", "8", "9", "10"]
 *  - "11*13" -> ["11", "12", "13"]
 *  - "8"     -> ["8"]
 */
export function parseFootwearSizeRange(raw: string): { sizes: string[]; error: string | null } {
  const input = (raw || "").trim();
  if (!input) return { sizes: [], error: null };

  const rangeMatch = input.match(/^(\d+)\s*[*xX-]+\s*(\d+)$/);
  if (rangeMatch) {
    const start = Number(rangeMatch[1]);
    const end = Number(rangeMatch[2]);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < 0) {
      return { sizes: [], error: "Enter valid numeric sizes (e.g. 8*10)." };
    }
    if (end < start) {
      return { sizes: [], error: `Invalid size range "${input}": end size must be >= start size.` };
    }
    if (end - start > 20) {
      return { sizes: [], error: "Size range cannot exceed 21 sizes at once." };
    }
    const sizes: string[] = [];
    for (let s = start; s <= end; s += 1) {
      sizes.push(String(s));
    }
    return { sizes, error: null };
  }

  if (input.includes(",")) {
    const parts = Array.from(
      new Set(
        input
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean),
      ),
    );
    return { sizes: parts, error: parts.length ? null : "Enter valid sizes." };
  }

  if (/^[A-Za-z0-9]{1,10}$/.test(input)) {
    return { sizes: [input], error: null };
  }

  return { sizes: [], error: `Invalid size "${input}". Use e.g. 8*10, 6*10, or 8.` };
}
