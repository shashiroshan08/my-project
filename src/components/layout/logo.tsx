import { cn } from "@/lib/utils";

interface LogoProps {
  variant?: "dark" | "light";
  showWordmark?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const sizeMap = {
  sm: { icon: "h-8 w-8", text: "text-base" },
  md: { icon: "h-9 w-9", text: "text-lg" },
  lg: { icon: "h-11 w-11", text: "text-2xl" },
};

/**
 * RoomieFlow geometric brand mark: roofline + interconnected flow wave.
 */
export function RoomieFlowLogo({
  variant = "light",
  showWordmark = true,
  size = "md",
  className,
}: LogoProps) {
  const dimensions = sizeMap[size];

  return (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className={cn(dimensions.icon, "shrink-0")}
      >
        <rect
          width="64"
          height="64"
          rx="16"
          fill={variant === "dark" ? "#0B1530" : "#112046"}
        />
        <rect
          x="2"
          y="2"
          width="60"
          height="60"
          rx="14"
          stroke={variant === "dark" ? "#1D4ED8" : "#60A5FA"}
          strokeOpacity="0.5"
          strokeWidth="2"
        />
        <path
          d="M14 31L32 16L50 31"
          stroke="#FFFFFF"
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M21 29V45C21 46.6569 22.3431 48 24 48H40C41.6569 48 43 46.6569 43 45V29"
          stroke="#93C5FD"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M21 38C25.5 34 30.5 34 34 37.5C37.5 41 40.5 41 43 38"
          stroke="#3B82F6"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle cx="32" cy="27" r="3" fill="#60A5FA" />
      </svg>

      {showWordmark && (
        <span
          className={cn(
            dimensions.text,
            "font-extrabold tracking-tight leading-none",
            variant === "dark" ? "text-navy-900" : "text-white"
          )}
        >
          Roomie
          <span className={variant === "dark" ? "text-royal-700" : "text-sky-soft-300"}>
            Flow
          </span>
        </span>
      )}
    </span>
  );
}
