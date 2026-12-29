import { cn, getInitials } from "@/lib/utils";

interface AvatarProps {
  name: string;
  size?: "xs" | "sm" | "md" | "lg";
  colorClass?: string;
  className?: string;
}

const sizes = {
  xs: "h-6 w-6 text-[10px]",
  sm: "h-8 w-8 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-12 w-12 text-base",
};

export function Avatar({
  name,
  size = "sm",
  colorClass = "bg-royal-700 text-white",
  className,
}: AvatarProps) {
  return (
    <span
      title={name}
      aria-label={name}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-bold ring-2 ring-white select-none",
        sizes[size],
        colorClass,
        className
      )}
    >
      {getInitials(name)}
    </span>
  );
}
