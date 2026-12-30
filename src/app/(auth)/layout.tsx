import { cookies } from "next/headers";
import { AppTheme, ThemeQuickToggle } from "@/components/layout/app-theme";
import { initialWebTheme, THEME_CHOICE_COOKIE, THEME_RESOLVED_COOKIE } from "@/lib/web-theme";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { RoomieFlowLogo } from "@/components/layout/logo";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const appearance = initialWebTheme(cookieStore.get(THEME_CHOICE_COOKIE)?.value, cookieStore.get(THEME_RESOLVED_COOKIE)?.value);
  return (
    <AppTheme initialChoice={appearance.choice} initialTheme={appearance.theme}>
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
            weekly household task crystal clear across your flatmates.
          </p>
        </div>

        <div className="flex items-center gap-2.5 text-xs text-sky-soft-200/80">
          <ShieldCheck className="h-4 w-4 text-sky-soft-300" />
          Protected room isolation &amp; encrypted sessions
        </div>
      </div>

      <div className="relative flex flex-col items-center justify-center bg-page px-4 py-16 sm:px-8">
        <div className="absolute right-4 top-4"><ThemeQuickToggle /></div>
        <Link href="/" className="mb-8 lg:hidden">
          <RoomieFlowLogo variant="dark" size="md" />
        </Link>
        <div className="w-full max-w-md">{children}</div>
      </div>
    </div>
    </AppTheme>
  );
}
