interface RecordButtonProps {
  disabled?: boolean;
  onClick: () => void;
  label: string;
}

export const RecordButton = ({ disabled, onClick, label }: RecordButtonProps) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className="flex h-36 w-36 items-center justify-center rounded-full border border-rust/20 bg-rust text-xl font-semibold text-paper shadow-card transition hover:-translate-y-0.5 hover:bg-rust/90 disabled:cursor-not-allowed disabled:bg-rust/50"
  >
    {label}
  </button>
);

