interface StatusBannerProps {
  tone: "info" | "warning" | "error";
  message: string;
}

const toneClass: Record<StatusBannerProps["tone"], string> = {
  info: "border-pine/20 bg-pine/10 text-pine",
  warning: "border-gold/30 bg-gold/15 text-ink",
  error: "border-rust/20 bg-rust/10 text-rust",
};

export const StatusBanner = ({ tone, message }: StatusBannerProps) => (
  <div className={`rounded-2xl border px-4 py-3 text-sm ${toneClass[tone]}`}>{message}</div>
);

