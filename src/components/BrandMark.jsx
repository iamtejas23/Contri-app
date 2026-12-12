export const BrandMark = ({ className = 'h-8 w-8' }) => (
  <span
    aria-hidden="true"
    className={`inline-flex flex-shrink-0 items-center justify-center rounded-xl bg-panel ${className}`}
  >
    <img alt="" className="h-full w-full rounded-[inherit] object-cover" height="1024" src="/contri-symbol.png" width="1024" />
  </span>
)
