interface TimerDisplayProps {
  seconds: number;
}

const formatSeconds = (seconds: number) => {
  const mins = Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0");
  const secs = Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0");
  return `${mins}:${secs}`;
};

export const TimerDisplay = ({ seconds }: TimerDisplayProps) => (
  <div className="rounded-2xl border border-ink/10 bg-paper px-4 py-3 text-center shadow-card">
    <p className="text-xs uppercase tracking-[0.3em] text-ink/50">Elapsed</p>
    <p className="font-display text-4xl text-ink">{formatSeconds(seconds)}</p>
  </div>
);

