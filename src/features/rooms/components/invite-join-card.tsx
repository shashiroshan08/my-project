"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, CheckCircle2, Home, Loader2, MapPin, Users } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { joinRoomByInviteAction } from "@/features/rooms/actions";
import type { InvitePreviewDTO } from "@/lib/dal/rooms";

interface InviteJoinCardProps {
  code: string;
  preview: InvitePreviewDTO;
  isSignedIn: boolean;
}

const REASON_MESSAGES: Record<string, string> = {
  NOT_FOUND: "This invite link is invalid or does not exist.",
  EXPIRED: "This invite link has expired. Ask a room Admin for a fresh invite.",
  REVOKED: "This invite link has been revoked by a room Admin.",
  EXHAUSTED: "This invite link has reached its maximum number of uses.",
  ARCHIVED: "This room has been archived and is no longer accepting members.",
};

export function InviteJoinCard({ code, preview, isSignedIn }: InviteJoinCardProps) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (!preview.valid) {
    return (
      <Card className="shadow-[var(--shadow-elevated)]">
        <CardContent className="p-6 text-center sm:p-8">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-50 text-danger-600">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h2 className="text-xl font-extrabold text-navy-900">Invite unavailable</h2>
          <p className="mt-2 text-sm text-ink-500">
            {REASON_MESSAGES[preview.reason ?? "NOT_FOUND"]}
          </p>
          <div className="mt-6">
            <Link
              href={isSignedIn ? "/rooms" : "/login"}
              className={buttonVariants({ variant: "primary", className: "w-full" })}
            >
              {isSignedIn ? "Go to My Rooms" : "Sign In"}
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  const handleJoin = () => {
    setError(null);
    startTransition(async () => {
      const result = await joinRoomByInviteAction(code);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      router.push(`/rooms/${result.data?.roomId ?? preview.roomId}`);
      router.refresh();
    });
  };

  return (
    <Card className="shadow-[var(--shadow-elevated)]">
      <CardContent className="p-6 sm:p-8">
        <div className="flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-sky-soft-50 text-royal-700 ring-1 ring-sky-soft-200">
            <Home className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-royal-700">
              RoomieFlow Invite
            </p>
            <h2 className="text-xl font-extrabold text-navy-900">{preview.roomName}</h2>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          {preview.roomType && <Badge variant="default">{preview.roomType}</Badge>}
          {preview.city && (
            <Badge variant="muted">
              <MapPin className="h-3 w-3" />
              {preview.city}
            </Badge>
          )}
          <Badge variant="navy">
            <Users className="h-3 w-3" />
            {preview.memberCount ?? 1}{" "}
            {(preview.memberCount ?? 1) === 1 ? "member" : "members"}
          </Badge>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-ink-500">
          Member details, UPI IDs, and house rules stay private until you join this flat.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-xl border border-danger-100 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-600"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div className="mt-6 space-y-2.5">
          {preview.alreadyMember ? (
            <Link
              href={`/rooms/${preview.roomId}`}
              className={buttonVariants({ variant: "primary", className: "h-11 w-full" })}
            >
              <CheckCircle2 className="h-4 w-4" />
              You&apos;re Already a Member — Open Room
            </Link>
          ) : isSignedIn ? (
            <Button onClick={handleJoin} disabled={isPending} className="h-11 w-full">
              {isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Joining flat...
                </>
              ) : (
                <>
                  Accept Invite &amp; Join Flat
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
          ) : (
            <>
              <Link
                href={`/login?next=${encodeURIComponent(`/invite/${code}`)}`}
                className={buttonVariants({ variant: "primary", className: "h-11 w-full" })}
              >
                Sign In to Join Flat
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href={`/signup?next=${encodeURIComponent(`/invite/${code}`)}`}
                className={buttonVariants({ variant: "outline", className: "h-10 w-full" })}
              >
                New here? Create an Account
              </Link>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
