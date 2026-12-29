import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { RoomieFlowLogo } from "@/components/layout/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="bg-navy-grid hidden flex-col justify-between p-12 text-white lg:flex">
        <Link href="/">
          <RoomieFlowLogo variant="light" size="lg" />
        </Link>

        <div className="max-w-md">
          <p className="text-xs font-bold uppercase tracking-widest text-sky-soft-300">
            Shared Living OS · India
          </p>
          <h1 className="mt-3 text-4xl font-extrabold leading-tight tracking-tight">
            Split fairly, track effortlessly, live peacefully.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-sky-soft-100/75">
            From ₹52,000 flat rent to ₹95 water cans — keep every rupee, recurring bill, and
            weekly chore crystal clear across your flatmates.
          </p>
        </div>

        <div className="flex items-center gap-2.5 text-xs text-sky-soft-200/80">
          <ShieldCheck className="h-4 w-4 text-sky-soft-300" />
          Protected room isolation &amp; encrypted sessions coming in Phase 1
        </div>
      </div>

      <div className="flex flex-col items-center justify-center bg-surface-muted px-4 py-10 sm:px-8">
        <Link href="/" className="mb-8 lg:hidden">
          <RoomieFlowLogo variant="dark" size="md" />
        </Link>
        <div className="w-full max-w-md">{children}</div>
      </div>
    </div>
  );
}
