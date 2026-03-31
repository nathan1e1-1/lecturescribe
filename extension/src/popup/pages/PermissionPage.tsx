export const PermissionPage = () => (
  <div className="space-y-5">
    <section className="rounded-[28px] border border-ink/10 bg-paper p-5 shadow-card">
      <p className="text-xs uppercase tracking-[0.3em] text-ink/45">Microphone Access</p>
      <h1 className="mt-2 font-display text-4xl text-ink">Waiting for permission to start recording.</h1>
      <p className="mt-3 text-sm leading-6 text-ink/65">
        Accept the browser microphone prompt first. The recorder screen will appear after LectureScribe
        confirms the session has actually started.
      </p>
    </section>
  </div>
);

