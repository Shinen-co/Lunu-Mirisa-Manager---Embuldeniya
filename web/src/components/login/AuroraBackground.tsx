export default function AuroraBackground() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 overflow-hidden bg-[#fbf7f0]"
    >
      <div className="aurora-rays" />
      <div className="aurora-blob aurora-red" />
      <div className="aurora-blob aurora-green" />
      <div className="aurora-blob aurora-amber" />
    </div>
  )
}