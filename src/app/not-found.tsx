import Link from "next/link";
import { Compass } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { RoomieFlowLogo } from "@/components/layout/logo";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-surface-muted px-6 text-center">
      <RoomieFlowLogo variant="dark" size="lg" className="mb-8" />
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-soft-50 text-royal-700 ring-1 ring-sky-soft-200">
        <Compass className="h-7 w-7" />
      </div>
      <p className="text-xs font-bold uppercase tracking-widest text-royal-700">404 Error</p>
      <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-navy-900">
        Page not found
      </h1>
      <p className="mt-2 max-w-md text-sm text-ink-500">
        The page you&apos;re looking for doesn&apos;t exist or may have moved to a different route.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link href="/dashboard" className={buttonVariants({ variant: "primary" })}>
          Open Workspace
        </Link>
        <Link href="/" className={buttonVariants({ variant: "outline" })}>
          Back to Home
        </Link>
      </div>
    </div>
  );
}
