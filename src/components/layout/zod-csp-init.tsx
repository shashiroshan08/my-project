"use client";

import { z } from "zod";

// Disable Zod v4's `new Function` JIT probe so strict nonce-based CSP (`script-src` without
// `'unsafe-eval'`) works across all client forms with zero policy violations.
z.config({ jitless: true });

export function ZodCspInit() {
  return null;
}
